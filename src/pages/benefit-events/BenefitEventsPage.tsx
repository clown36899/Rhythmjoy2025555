import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { getVisibleDanceScopeOptions, isEventInDanceScope, normalizeVisibleDanceScope } from '../../utils/danceTaxonomy';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Event as AppEvent } from '../../lib/cafe24Client';
import { fetchCafe24Events, updateCafe24EventById } from '../../lib/cafe24EventsApi';
import { useAuth } from '../../contexts/AuthContext';
import { eventBenefitFields } from '../../utils/eventBenefitKind';
import { applyEventMutationToQueryCache } from '../../utils/eventMutationSync';
import { fetchActiveOneDayBenefitEvents } from '../../lib/benefitEventsData';
import { useMarkBenefitEventsSeenOnVisit } from '../../hooks/useBenefitEventsUnreadCount';
import {
  getBenefitEventDisplayDate,
  isBenefitEvent,
  isPastBenefitEvent,
} from '../../utils/benefitEventVisibility';
import { getLocalDateString } from '../v2/utils/eventListUtils';
import './BenefitEventsPage.css';
import '../../styles/components/EventDetailModal.css';

const EventEditBottomSheet = lazy(() => import('../v2/components/EventEditBottomSheet'));

const BENEFIT_EVENT_QUERY_VERSION = 'benefit-events-v3';

function getEventText(event: AppEvent) {
  return [
    event.title,
    event.description,
    event.genre,
    event.category,
    event.activity_type,
    event.location,
    event.venue_name,
    event.link_name1,
    ...(Array.isArray(event.dance_tags) ? event.dance_tags : []),
  ].filter(Boolean).join(' ');
}

function getKindLabel(event: AppEvent) {
  if (event.benefit_kind === 'free_event') return '무료 혜택';
  if (event.benefit_kind === 'discount_event') return '할인';
  if (event.benefit_kind === 'season_pass') return '정기권';
  const activityType = String(event.activity_type || '').toLowerCase();
  const tags = Array.isArray(event.dance_tags) ? event.dance_tags.map(String) : [];
  const text = getEventText(event);

  if (tags.includes('season_pass') || /정기권|시즌권|월정액|멤버십|membership|\bpass\b/i.test(text)) return '정기권';
  if (tags.includes('free_event') || /무료|free/i.test(text)) return '무료 혜택';
  if (tags.includes('discount_event') || /할인|특가|얼리\s*버드|쿠폰|프로모션|discount|promotion/i.test(text)) return '할인';
  if (activityType === 'sale' || tags.includes('sale_event') || /판매\s*이벤트|이벤트\s*판매|\bsale\b/i.test(text)) return '판매이벤트';
  return '혜택';
}

function getPlaceLabel(event: AppEvent) {
  return event.venue_name || event.location || event.address || '장소 미정';
}

// Keep the lightweight list and original-size detail priorities independent.
export function getBenefitEventThumbnail(event: AppEvent | null, failed?: ReadonlySet<string>, detail = false) {
  if (!event) return '';
  const images = detail
    ? [event.image_full, event.image, event.image_medium, event.image_thumbnail, event.image_micro]
    : [event.image_thumbnail, event.image_medium, event.image_micro, event.image, event.image_full];
  return images.map((url) => String(url || '').trim()).find((url) => url && !failed?.has(url)) || '';
}

function formatDateLabel(date: string) {
  if (!date) return '날짜 미정';
  const parsed = new Date(`${date}T00:00:00+09:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat('ko-KR', {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(parsed);
}

export default function BenefitEventsPage() {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const today = getLocalDateString();
  const [searchParams, setSearchParams] = useSearchParams();
  const danceScope = normalizeVisibleDanceScope(searchParams.get('dance'));
  const [selectedEvent, setSelectedEvent] = useState<AppEvent | null>(null);
  const [isEditingBenefit, setIsEditingBenefit] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());

  const opener = useRef<HTMLButtonElement | null>(null);

  const closeDetail = () => {
    if (isSaving) return;
    opener.current?.focus({ preventScroll: true });
    setSelectedEvent(null);
    setIsEditingBenefit(false);
    setSaveError('');
  };

  const saveBenefit = async (value: unknown) => {
    if (!isAdmin || !selectedEvent || isSaving || String(selectedEvent.id).startsWith('oneday-')) return;
    setIsSaving(true);
    setSaveError('');
    try {
      const updated = await updateCafe24EventById(selectedEvent.id, eventBenefitFields(value));
      if (!updated) throw new Error('저장 결과가 없습니다.');
      const detail = { id: updated.id, event: updated };
      applyEventMutationToQueryCache(queryClient, detail, 'updated');
      window.dispatchEvent(new CustomEvent('eventUpdated', { detail }));
      setSelectedEvent(updated.benefit_eligible ? updated : null);
      setIsEditingBenefit(false);
    } catch {
      setIsEditingBenefit(false);
      setSaveError('혜택 분류를 저장하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setIsSaving(false);
    }
  };

  const markImageFailed = (url: string) => {
    setFailedImages((current) => current.has(url) ? current : new Set(current).add(url));
  };

  const { data: events = [], isLoading, error } = useQuery({
    queryKey: ['benefit-events', BENEFIT_EVENT_QUERY_VERSION],
    queryFn: async () => {
      const [eventRows, oneDayResult] = await Promise.all([
        fetchCafe24Events({ limit: 3000 }),
        fetchActiveOneDayBenefitEvents(),
      ]);
      return [...eventRows, ...oneDayResult];
    },
    staleTime: 5 * 60 * 1000,
  });

  const benefitEvents = useMemo(() => {
    return events
      .filter((event) => isBenefitEvent(event) && !isPastBenefitEvent(event, today) && isEventInDanceScope(event, danceScope))
      .sort((a, b) => {
        const left = getBenefitEventDisplayDate(a, today);
        const right = getBenefitEventDisplayDate(b, today);
        return left.localeCompare(right) || String(a.title || '').localeCompare(String(b.title || ''), 'ko');
      });
  }, [events, today, danceScope]);
  useMarkBenefitEventsSeenOnVisit(benefitEvents, !isLoading && !error);
  const selectedEventPoster = getBenefitEventThumbnail(selectedEvent, failedImages, true);
  const selectedBenefitDetails = selectedEvent?.benefit_kind === 'free_event' ? selectedEvent.benefit_details : null;

  return (
    <main className="benefit-events-page">
      <header className="benefit-events-header">
        <a draggable={false} className="benefit-events-back" href={`/?dance=${danceScope}`} aria-label="메인으로 이동">
          <i className="ri-arrow-left-line" aria-hidden="true" />
        </a>
        <h1>무료·할인 이벤트</h1>
        {!isLoading && !error && (
          <section className="benefit-events-summary" aria-label="목록 요약">
            {benefitEvents.length}개 수집
          </section>
        )}
      </header>

      <nav className="benefit-events-genres" aria-label="댄스 장르 선택">
        {getVisibleDanceScopeOptions(true).map((option) => (
          <button
            key={option.key}
            type="button"
            aria-pressed={danceScope === option.key}
            aria-label={option.publicAvailable ? option.label : `${option.label} 준비중`}
            disabled={!option.publicAvailable}
            draggable={false}
            onClick={() => {
              setSelectedEvent(null);
              setSearchParams((current) => {
                const next = new URLSearchParams(current);
                next.set('dance', option.key);
                return next;
              });
            }}
          >
            {option.label}
            {!option.publicAvailable && <small>준비중</small>}
          </button>
        ))}
      </nav>

      {isLoading && <div className="benefit-events-status">불러오는 중...</div>}
      {error && <div className="benefit-events-status is-error">목록을 불러오지 못했습니다.</div>}

      {!isLoading && !error && (
        <ol className="benefit-events-list">
          {benefitEvents.map((event, index) => {
            const benefitDetails = event.benefit_kind === 'free_event' ? event.benefit_details : null;
            const displayDate = getBenefitEventDisplayDate(event, today);
            const thumbnail = getBenefitEventThumbnail(event, failedImages);

            return (
              <li
                key={event.id}
                className={`benefit-event-item ${thumbnail ? 'has-image' : 'has-no-image'}`}
                onClick={(mouseEvent) => {
                  opener.current = mouseEvent.currentTarget.querySelector('button');
                  setSelectedEvent(event);
                }}
              >
                {thumbnail ? (
                  <img
                    src={thumbnail}
                    alt=""
                    loading={index < 4 ? 'eager' : 'lazy'}
                    decoding="async"
                    draggable={false}
                    onError={() => markImageFailed(thumbnail)}
                  />
                ) : null}
                <div className="benefit-event-content">
                  <div className="benefit-event-kicker">
                    <span>{getKindLabel(event)}</span>
                    <time dateTime={displayDate || undefined}>{formatDateLabel(displayDate)}</time>
                  </div>
                  <h2>
                    <button type="button" aria-haspopup="dialog" draggable={false}>
                      {benefitDetails?.title || event.title}
                    </button>
                  </h2>
                  {benefitDetails ? (
                    <small className="benefit-event-offer">{benefitDetails.description}</small>
                  ) : event.description && <small>{event.description}</small>}
                  <footer>
                    <p>
                      <i className="ri-map-pin-line" aria-hidden="true" />
                      {getPlaceLabel(event)}
                    </p>
                    {event.link1 && (
                      <a
                        draggable={false}
                        href={event.link1}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(mouseEvent) => mouseEvent.stopPropagation()}
                      >
                        원본 링크
                        <i className="ri-external-link-line" aria-hidden="true" />
                      </a>
                    )}
                  </footer>
                </div>
              </li>
            );
          })}
          {benefitEvents.length === 0 && (
            <li className="benefit-events-empty">표시할 혜택 이벤트가 없습니다.</li>
          )}
        </ol>
      )}

      {selectedEvent && createPortal(
        <div
          className="benefit-event-modal-backdrop"
          role="presentation"
          onMouseDown={(mouseEvent) => {
            if (mouseEvent.target === mouseEvent.currentTarget) closeDetail();
          }}
        >
          <section
            className="benefit-event-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="benefit-event-modal-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !isEditingBenefit) closeDetail();
            }}
          >
            <button
              type="button"
              className="benefit-event-modal-close"
              autoFocus
              draggable={false}
              onClick={closeDetail}
              disabled={isSaving}
              aria-label="상세창 닫기"
            >
              <i className="ri-close-line" aria-hidden="true" />
            </button>
            {selectedEventPoster && (
              <a
                draggable={false}
                className="benefit-event-modal-poster"
                href={selectedEventPoster}
                target="_blank"
                rel="noreferrer"
                aria-label="포스터 원본 이미지 확대"
              >
                <img
                  src={selectedEventPoster}
                  alt={`${selectedEvent.title} 포스터`}
                  draggable={false}
                  onError={() => markImageFailed(selectedEventPoster)}
                />
                <span>
                  <i className="ri-zoom-in-line" aria-hidden="true" />
                  눌러서 원본 확대
                </span>
              </a>
            )}
            <div className="benefit-event-modal-content">
              <div className="benefit-event-kicker">
                <span>{getKindLabel(selectedEvent)}</span>
              </div>
              <h2 id="benefit-event-modal-title">{selectedBenefitDetails?.title || selectedEvent.title}</h2>
              {isAdmin && (
                <div className="benefit-event-admin-actions">
                  {String(selectedEvent.id).startsWith('oneday-') ? (
                    <Link draggable={false} to={`/oneday-recruits?dance=${danceScope}`}>원데이 모집 수정</Link>
                  ) : (
                    <>
                      <button type="button" draggable={false} onClick={() => setIsEditingBenefit(true)}>
                        혜택 분류 수정
                      </button>
                      <Link draggable={false} to={`/calendar?id=${encodeURIComponent(String(selectedEvent.id))}&dance=${danceScope}`}>
                        일정 수정 화면
                      </Link>
                    </>
                  )}
                </div>
              )}
              {saveError && <p role="alert">{saveError}</p>}
              <dl>
                <div>
                  <dt>일정</dt>
                  <dd>{formatDateLabel(getBenefitEventDisplayDate(selectedEvent, today))}</dd>
                </div>
                <div>
                  <dt>장소</dt>
                  <dd>{getPlaceLabel(selectedEvent)}</dd>
                </div>
              </dl>
              {selectedEvent.link1 && (
                <a draggable={false} href={selectedEvent.link1} target="_blank" rel="noreferrer">
                  원본 링크
                  <i className="ri-external-link-line" aria-hidden="true" />
                </a>
              )}
              <p>{selectedBenefitDetails?.description || selectedEvent.description || '등록된 상세 설명이 없습니다.'}</p>
            </div>
          </section>
        </div>,
        document.body,
      )}
      {isAdmin && selectedEvent && isEditingBenefit && (
        <Suspense fallback={<p role="status">수정 화면 불러오는 중...</p>}>
          <EventEditBottomSheet
            activeField="benefitKind"
            initialValue={selectedEvent}
            event={selectedEvent}
            onClose={() => { if (!isSaving) setIsEditingBenefit(false); }}
            onSave={saveBenefit}
            isSaving={isSaving}
            structuredGenres={{ class: [], event: [] }}
            allHistoricalGenres={[]}
          />
        </Suspense>
      )}
    </main>
  );
}
