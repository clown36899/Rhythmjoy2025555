import { getCalendarSocialDisplayText, getCalendarSocialSourceInfo, isCalendarRegularSocialGuide } from '../../calendar/utils/calendarEventKind';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { detailDialogProps } from '../../../utils/detailDialogProps';
import { useNavigate } from 'react-router-dom';
import { cafe24 } from '../../../lib/cafe24Client';
import { fetchCafe24EventById, isCafe24EventsBackendEnabled, updateCafe24EventById } from '../../../lib/cafe24EventsApi';
import type { Event as BaseEvent } from '../../../lib/cafe24Client';
import { useDefaultThumbnail } from '../../../hooks/useDefaultThumbnail';
import { getEventThumbnail } from '../../../utils/getEventThumbnail';
import { formatDateForInput } from '../../../utils/fileUtils';
import { normalizeEventId } from '../../../utils/eventMutationSync';
import { parseMultipleContacts, copyToClipboard } from '../../../utils/contactLink';
import { logEvent, logPageView } from '../../../lib/analytics';
import "../../../styles/domains/events.css";
import "../../../styles/components/EventDetailModal.css";
import { useAuth } from '../../../contexts/AuthContext';
import { useModalActions } from '../../../contexts/ModalContext';
const VenueSelectModal = React.lazy(() => import('./VenueSelectModal'));
import ImageCropModal from '../../../components/ImageCropModal';
import EventKakaoMap from '../../../components/EventKakaoMap';
import { createResizedImages } from '../../../utils/imageResize';
import DatePicker, { registerLocale } from "react-datepicker";
import { ko } from "date-fns/locale/ko";
import "react-datepicker/dist/react-datepicker.css";
import { useLoading } from '../../../contexts/LoadingContext';
import { retryOperation } from '../../../utils/asyncUtils';
import { useViewTracking } from '../../../hooks/useViewTracking';
import LocalLoading from '../../../components/LocalLoading';
import EventEditBottomSheet from './EventEditBottomSheet';
import { useHistoricalGenres } from '../hooks/useHistoricalGenres';
import { addClientLog } from '../../../utils/clientLogBuffer';
import { getActivityTypeForCategory } from '../../events/eventsInfoCategory';
import { inferDanceScopeForEvent } from '../../../utils/danceTaxonomy';
import { getCalendarDateKey, getCalendarEventDateKeys } from '../../../utils/calendarEventVisibility';
import {
  eventBenefitFields,
  getEventBenefitKindLabel,
} from '../../../utils/eventBenefitKind';

registerLocale("ko", ko);

// --- Main Modal Component ---


interface Event extends Omit<BaseEvent, 'date' | 'start_date' | 'end_date' | 'event_dates' | 'location' | 'location_link' | 'category'> {
  storage_path?: string | null;
  genre?: string | null;
  date?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  event_dates?: string[] | null;
  views?: number;
  // Venue fields
  venue_id?: string | null;
  venue_name?: string | null;
  address?: string | null;
  location_name?: string | null;
  location?: string | null;
  location_link?: string | null;
  category?: string | null;
  main_ad_image_kind?: 'photo' | 'poster' | 'auto' | string | null;
}

import { getGenreColorClass } from '../../../constants/genreColors';


interface EventDetailModalProps {
  event: Event | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (event: Event, arg?: React.MouseEvent | string) => void;
  onDelete: (event: Event, e?: React.MouseEvent) => void | Promise<void>;
  isAdminMode?: boolean;
  currentUserId?: string; // Add currentUserId prop
  isFavorite?: boolean;
  onToggleFavorite?: (e: React.MouseEvent) => void;
  onOpenVenueDetail?: (venueId: string) => void;
  allGenres?: { class: string[]; event: string[] } | string[]; // Backwards compatibility if needed, but we'll cast to structured
  isDeleting?: boolean;
  deleteProgress?: number;
}

const EVENT_DETAIL_DEBUG = import.meta.env.VITE_EVENT_DETAIL_DEBUG === 'true';

function getMutationTargetId(eventId: string | number) {
  const originalId = String(eventId).replace('social-', '');
  return Number(originalId) >= 10000000 ? String(Number(originalId) - 10000000) : originalId;
}

const isLocalDebugHost = () => typeof window !== 'undefined'
  && /^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/.test(window.location.hostname);

const eventDetailDeleteDiagnostic = (...args: unknown[]) => {
  if (!isLocalDebugHost()) return;
  console.info(...args);
  addClientLog('event', ...args);
};

function summarizeEventForLog(event: Event | null | undefined) {
  if (!event) return { hasEvent: false };
  return {
    id: event.id,
    title: event.title,
    date: event.start_date || event.date,
    category: event.category,
    activity_type: event.activity_type,
    hasImage: Boolean(event.image || event.image_thumbnail || event.image_medium || event.image_full),
    hasVenue: Boolean(event.venue_id || event.venue_name || event.location),
  };
}

function summarizeUpdatesForLog(updates: Record<string, unknown>) {
  return {
    keys: Object.keys(updates),
    hasImageUpdate: ['image', 'image_micro', 'image_thumbnail', 'image_medium', 'image_full', 'storage_path']
      .some((key) => key in updates),
  };
}

function normalizeMainAdImageKind(value: unknown) {
  const normalized = String(value || '').trim().toLowerCase();
  return normalized === 'photo' || normalized === 'poster' ? normalized : null;
}

function normalizeEventDetailKindPart(value?: string | null) {
  return String(value || '').trim().toLowerCase();
}

function isEventDetailClassLikeCategory(category?: string | null) {
  const normalized = normalizeEventDetailKindPart(category);
  return (
    normalized === 'class' ||
    normalized === 'regular' ||
    normalized === 'club' ||
    normalized === 'club_lesson' ||
    normalized === 'club_regular'
  );
}

function isEventDetailSocialLikeEvent(event: Partial<Event> | null | undefined) {
  if (!event) return false;
  const category = normalizeEventDetailKindPart(event.category);
  const activityType = normalizeEventDetailKindPart((event as Event & { activity_type?: string | null }).activity_type);
  const genre = normalizeEventDetailKindPart(event.genre);

  if (isEventDetailClassLikeCategory(category)) return false;
  if (category === 'social') return true;
  if (activityType === 'class') return false;
  if (activityType === 'social') return true;

  return (
    String(event.id || '').startsWith('social-') ||
    genre.includes('소셜') ||
    genre.includes('social') ||
    Boolean((event as Event & { group_id?: string | number | null }).group_id)
  );
}

function groupIdForEventCategory(category: string | null | undefined, currentGroupId: unknown) {
  return normalizeEventDetailKindPart(category) === 'social' ? (currentGroupId as any) ?? null : null;
}

function activityTypeForEventDetailCategory(category: string | null | undefined, currentActivityType: unknown) {
  const categoryActivityType = getActivityTypeForCategory(category);
  if (categoryActivityType !== 'social' && normalizeEventDetailKindPart(currentActivityType as string | null) === 'recruit') {
    return 'recruit';
  }
  return categoryActivityType;
}

function getMainAdImageKindLabel(value: unknown) {
  const normalized = normalizeMainAdImageKind(value);
  if (normalized === 'photo') return '사진';
  if (normalized === 'poster') return '포스터';
  return '자동';
}

function isSocialMainAdEvent(event: Event | null | undefined) {
  return isEventDetailSocialLikeEvent(event);
}

function hasMainAdImage(event: Event | null | undefined) {
  return Boolean(
    event?.image ||
    event?.image_thumbnail ||
    event?.image_medium ||
    event?.image_full
  );
}

export default function EventDetailModal({
  event,
  isOpen,
  onClose,
  onEdit: _onEdit,
  onDelete: _onDelete,
  isAdminMode = false,
  currentUserId,
  isFavorite = false,
  onToggleFavorite,
  onOpenVenueDetail,
  allGenres = { class: [], event: [] },
  isDeleting = false,
}: EventDetailModalProps) {
  // Safe cast or normalization
  const structuredGenres = Array.isArray(allGenres)
    ? { class: [], event: [] } // Fallback or logic to distribute if we really needed, but generally we expect structured now
    : allGenres;

  const { user, signInWithKakao, isAdmin: isActualAdmin } = useAuth();
  const { openModal } = useModalActions();
  const navigate = useNavigate();
  const { showLoading, hideLoading } = useLoading();

  const [showLoginPrompt, setShowLoginPrompt] = useState(false);
  const [isDesktopDetail, setIsDesktopDetail] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktopDetail(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  // View tracking Hook
  const eventId = event?.id ? String(event.id).replace('social-', '') : '';
  const itemType = event?.id && String(event.id).startsWith('social-') ? 'schedule' : 'event';
  const { incrementView } = useViewTracking(eventId, itemType as 'event' | 'schedule');

  // Ref to prevent re-fetching detail for the same event
  const hasFetchedDetailRef = useRef<string | number | null>(null);

  // console.log('[EventDetailModal] 모달 열림 - event:', event?.title, 'isActualAdmin:', isActualAdmin, 'board_users:', (event as any)?.board_users);



  const [showFullscreenImage, setShowFullscreenImage] = useState(false);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [isLocalDeleting, setIsLocalDeleting] = useState(false);
  const effectiveIsDeleting = isDeleting || isLocalDeleting;

  // Draft State for Local Edits
  const [draftEvent, setDraftEvent] = useState<Event | null>(event);
  // Source of truth for change detection (tracks full details fetched from DB)
  const [originalEvent, setOriginalEvent] = useState<Event | null>(event);
  const [isFetchingDetail, setIsFetchingDetail] = useState(false);

  useEffect(() => {
    setDraftEvent(event);
    setOriginalEvent(event); // Reset baseline to prop
  }, [event]);

  const { defaultThumbnailClass, defaultThumbnailEvent } = useDefaultThumbnail();

  // Smooth Transition State
  const [isHighResLoaded, setIsHighResLoaded] = useState(false);
  const [failedPosterUrls, setFailedPosterUrls] = useState<Record<string, true>>({});

  // Derive sources from Draft if available
  const displayEvent = draftEvent || event;

  const thumbnailSrc = useMemo(() => {
    if (!displayEvent) return null;

    const optimizedThumb =
      displayEvent.image_micro ||
      displayEvent.image_thumbnail ||
      displayEvent.image_medium;

    if (optimizedThumb) return optimizedThumb;

    return getEventThumbnail(
      {
        ...displayEvent,
        image: undefined,
        image_full: undefined,
      },
      defaultThumbnailClass,
      defaultThumbnailEvent
    );
  }, [displayEvent, defaultThumbnailClass, defaultThumbnailEvent]);

  // Prioritize Medium for faster loading, Fallback to others. This prevents loading 5MB images in a 400px modal.
  const highResSrc = useMemo(() => {
    if (!displayEvent) return null;

    // 1. Smart Derivation (If path implies medium exists, derive it from full/original)
    const sourceImage = displayEvent.image;
    if (sourceImage && typeof sourceImage === 'string') {
      if (sourceImage.includes('/event-posters/full/')) {
        return sourceImage.replace('/event-posters/full/', '/event-posters/medium/');
      }
    }

    // 2. Explicit Medium (Most Optimized)
    if (displayEvent.image_medium) return displayEvent.image_medium;

    // 3. Fallbacks - use thumbnail or original, but avoid image_full (too large)
    return displayEvent.image_thumbnail || displayEvent.image;
  }, [displayEvent]);


  // Effect to preload high-res image after the modal has had a chance to paint.
  useEffect(() => {
    setIsHighResLoaded(false);

    if (highResSrc && highResSrc !== thumbnailSrc) {
      let cancelled = false;
      const preloadTimer = window.setTimeout(() => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          if (!cancelled) setIsHighResLoaded(true);
        };
        img.onerror = () => {
          if (!cancelled) {
            setIsHighResLoaded(false);
            setFailedPosterUrls((previous) => (
              previous[highResSrc]
                ? previous
                : { ...previous, [highResSrc]: true }
            ));
          }
        };
        img.src = highResSrc;
      }, 120);

      return () => {
        cancelled = true;
        window.clearTimeout(preloadTimer);
      };
    } else if (!highResSrc && thumbnailSrc) {
      // 고화질 없고 썸네일만 있는 경우 로딩 완료 처리 (사실상 변화 없음)
      setIsHighResLoaded(true);
    } else if (highResSrc && highResSrc === thumbnailSrc) {
      setIsHighResLoaded(true);
    }
  }, [highResSrc, thumbnailSrc]);

  useEffect(() => {
    setFailedPosterUrls({});
  }, [displayEvent?.id]);
  // Enable mobile back gesture to close modal
  // useModalHistory(isOpen, onClose);

  // Analytics: Log virtual page view for better reporting (Pages and Screens)
  useEffect(() => {
    if (isOpen && event) {
      // 1. 이벤트성 로그 (기존)
      logEvent('Event', 'View Detail', `${event.title} (ID: ${event.id})`);

      // 2. 가상 페이지뷰 로그 (신규 - 페이지 보고서 용)
      // 실제 URL은 변하지 않지만, GA4에는 페이지가 바뀐 것처럼 전송
      logPageView(`/event/${event.id}`, event.title);

      // 3. 조회수 증가: 모달/이미지 렌더와 네트워크 경쟁하지 않도록 지연 실행
      const viewTimer = window.setTimeout(() => {
        incrementView();
      }, 700);

      return () => window.clearTimeout(viewTimer);
    }
    // event?.id 사용: event 객체 참조가 바뀌어도 ID가 같으면 재호출 방지
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, event?.id]);

  // Check if event has started (for hiding edit/delete buttons)
  const isPastEvent = useMemo(() => {
    if (!displayEvent) return false;
    const today = formatDateForInput(new Date()); // YYYY-MM-DD (Local)
    const startDate = displayEvent.start_date || displayEvent.date;
    return startDate ? startDate < today : false;
  }, [displayEvent]);


  const handleLogin = () => {
    signInWithKakao();
  };

  // Reset selection mode and draft state when modal closes
  useEffect(() => {
    if (!isOpen) {
      setIsSelectionMode(false);
      setDraftEvent(event);
      setImageFile(null);
      setTempImageSrc(null);
      setOriginalImageUrl(null); // 원본 이미지 URL 리셋
    }
  }, [isOpen, event]);



  // Image Edit State


  // Image Edit State
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const [tempImageSrc, setTempImageSrc] = useState<string | null>(null);



  // 원본 이미지 정보 보관 (DB 저장 전까지 유지)
  const [originalImageUrl, setOriginalImageUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Helper to read file as Data URL
  const fileToDataURL = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target?.result as string);
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  };

  const handleImageClick = async () => {
    if (!isSelectionMode) return;

    // 1. Open Modal Immediately
    setIsCropModalOpen(true);
    // 2. Start Loading State (Passed to modal)
    setIsFetchingDetail(true);

    // Yield to UI to ensure modal opens

    // Yield to UI to ensure modal opens
    await new Promise(resolve => setTimeout(resolve, 0));

    try {
      if (imageFile) {
        setTempImageSrc(await fileToDataURL(imageFile));
      } else if (draftEvent?.image) {
        // 원본 이미지 URL 저장 (첫 편집 시에만)
        if (!originalImageUrl) {
          setOriginalImageUrl(draftEvent.image);
        }
        setTempImageSrc(draftEvent.image);
      } else {
        setTempImageSrc(null);
      }
    } catch (e) {
      console.error('Failed to prepare image for edit:', e);
      setTempImageSrc(null);
    } finally {
      setIsFetchingDetail(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];

      // Ensure modal is open immediately
      setIsCropModalOpen(true);
      setIsFetchingDetail(true);

      await new Promise(resolve => setTimeout(resolve, 0));

      try {
        const dataUrl = await fileToDataURL(file);
        setTempImageSrc(dataUrl);
        // setIsCropModalOpen(true); // Already opened above
      } catch (error) {
        console.error("Failed to load image:", error);
        alert("이미지를 불러오는데 실패했습니다.");
      } finally {
        setIsFetchingDetail(false);
      }
      e.target.value = ''; // Reset input
    }
  };

  // 이미지 즉시 업로드+DB 저장 함수
  const uploadImageAndSave = async (file: File) => {
    if (!draftEvent) return;
    try {
      setIsSaving(true);
      const timestamp = Date.now();
      const randomString = Math.random().toString(36).substring(2, 7);
      const eventFolder = `${timestamp}_${randomString}`;
      const basePath = `event-posters/${eventFolder}`;

      const resizedImages = await createResizedImages(file);

      const uploadTasks = [
        retryOperation(() => cafe24.storage.from('images').upload(`${basePath}/full.webp`, resizedImages.full, { contentType: 'image/webp', upsert: true })).then(({ error }) => { if (error) throw error; }),
        resizedImages.medium ? retryOperation(() => cafe24.storage.from('images').upload(`${basePath}/medium.webp`, resizedImages.medium!, { contentType: 'image/webp', upsert: true })).then(({ error }) => { if (error) throw error; }) : Promise.resolve(),
        resizedImages.thumbnail ? retryOperation(() => cafe24.storage.from('images').upload(`${basePath}/thumbnail.webp`, resizedImages.thumbnail!, { contentType: 'image/webp', upsert: true })).then(({ error }) => { if (error) throw error; }) : Promise.resolve(),
        resizedImages.micro ? retryOperation(() => cafe24.storage.from('images').upload(`${basePath}/micro.webp`, resizedImages.micro!, { contentType: 'image/webp', upsert: true })).then(({ error }) => { if (error) throw error; }) : Promise.resolve()
      ];

      await Promise.all(uploadTasks);
      if (EVENT_DETAIL_DEBUG) console.debug('[uploadImageAndSave] All versions uploaded');

      const publicUrl = cafe24.storage.from('images').getPublicUrl(`${basePath}/full.webp`).data.publicUrl;
      const mediumUrl = cafe24.storage.from('images').getPublicUrl(`${basePath}/medium.webp`).data.publicUrl;
      const thumbnailUrl = cafe24.storage.from('images').getPublicUrl(`${basePath}/thumbnail.webp`).data.publicUrl;
      const microUrl = cafe24.storage.from('images').getPublicUrl(`${basePath}/micro.webp`).data.publicUrl;

      const updates: any = {
        image: publicUrl,
        image_full: publicUrl,
        image_medium: mediumUrl,
        image_thumbnail: thumbnailUrl,
        image_micro: microUrl,
        storage_path: basePath,
        updated_at: new Date().toISOString()
      };

      // DB 즉시 저장
      await saveChangesToDB(updates);

      // 로컬 상태도 업데이트 (저장된 실제 URL로)
      setDraftEvent(prev => prev ? ({ ...prev, ...updates }) : null);
      setImageFile(null);
      setTempImageSrc(null);
      setOriginalImageUrl(null);
      if (EVENT_DETAIL_DEBUG) console.debug('[uploadImageAndSave] Image saved to DB immediately');
    } catch (err) {
      console.error('[uploadImageAndSave] Failed:', err);
      alert('이미지 저장 중 오류가 발생했습니다.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCropComplete = (croppedFile: File, previewUrl: string) => {
    if (!draftEvent) return;

    setImageFile(croppedFile);
    // 미리보기 즉시 반영
    setDraftEvent({
      ...draftEvent,
      image: previewUrl,
      image_medium: undefined,
      image_full: undefined,
      image_thumbnail: undefined
    } as any);

    // 즉시 업로드+DB 저장
    uploadImageAndSave(croppedFile);
  };

  const handleImageUpdate = async (file: File) => {
    if (!draftEvent) return;

    const dataUrl = await fileToDataURL(file);
    setImageFile(file);
    setDraftEvent({
      ...draftEvent,
      image: dataUrl,
      image_medium: undefined,
      image_full: undefined,
      image_thumbnail: undefined
    } as any);
    setTempImageSrc(dataUrl);
  };

  // Bottom Sheet Edit State
  // Bottom Sheet Edit State
  const [activeEditField, setActiveEditField] = useState<string | null>(null);
  const [showVenueSelect, setShowVenueSelect] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // 전역 로딩은 저장/업로드처럼 화면을 막아야 하는 작업에만 사용한다.
  // 삭제는 버튼 로딩과 모달 닫힘으로 처리해야 stale loading overlay가 남지 않는다.
  useEffect(() => {
    if (isSaving) {
      showLoading('event-detail-save', "저장 중입니다...");
    } else {
      hideLoading('event-detail-save');
    }
  }, [isSaving, showLoading, hideLoading]);

  // Cleanup on unmount
  useEffect(() => {
    return () => hideLoading('event-detail-save');
  }, [hideLoading]);
  const [authorNickname, setAuthorNickname] = useState<string | null>(null);
  const eventViewerUserId = currentUserId || user?.id || null;
  const canViewEventPrivateFields = Boolean(
    isAdminMode ||
    isActualAdmin ||
    (
      eventViewerUserId &&
      event?.user_id &&
      String(event.user_id) === String(eventViewerUserId)
    )
  );

  // Extract authorNickname from board_users if already present
  useEffect(() => {
    const nickname = (event as any)?.board_users?.nickname;
    setAuthorNickname(nickname || null);
  }, [event?.id, (event as any)?.board_users?.nickname]);

  useEffect(() => {
    if (EVENT_DETAIL_DEBUG && isOpen) {
      console.debug('[EventDetailModal] Modal opened:', summarizeEventForLog(event));
    }
  }, [isOpen, event]);

  // Moved fetching logic here to access authorNickname
  useEffect(() => {
    // 다른 이벤트로 바뀌면 ref 초기화
    if (hasFetchedDetailRef.current !== null && hasFetchedDetailRef.current !== event?.id) {
      hasFetchedDetailRef.current = null;
    }

    // On-Demand Fetching: 필수 필드 누락 시 또는 권한이 있는데 작성자 닉네임이 없을 때 조회
    const shouldFetch = event?.id &&
      hasFetchedDetailRef.current !== event.id && // 이미 fetch한 이벤트는 재호출 방지
      (
        event.description === undefined ||
        !event.user_id ||
        event.link1 === undefined ||
        // 관리자거나 본인인데 닉네임이 없으면 정보 조회를 위해 fetch
        (canViewEventPrivateFields && !authorNickname && !(event as any).board_users)
      );

    if (shouldFetch) {
      hasFetchedDetailRef.current = event!.id; // 즉시 마킹해서 중복 호출 차단
      const fetchDetail = async () => {
        try {
          setIsFetchingDetail(true);

          let isSocialIntegrated = String(event!.id).startsWith('social-');
          let originalId = isSocialIntegrated ? String(event!.id).replace('social-', '') : event!.id;

          // [FIX] FullCalendar Offset Handling (ID > 10,000,000)
          if (Number(event!.id) > 10000000) {
            isSocialIntegrated = true;
            originalId = String(Number(event!.id) - 10000000);
          }

          if (EVENT_DETAIL_DEBUG) {
            console.debug('[EventDetailModal] Fetching detail:', { originalId, isSocialIntegrated });
          }

          // 통합된 events 테이블 데이터 조회 (장소 정보 조인 포함)
          const { data, error } = isCafe24EventsBackendEnabled
            ? { data: await fetchCafe24EventById(originalId), error: null }
            : await cafe24
              .from('events')
              .select('*, board_users(nickname), venues(*)')
              .eq('id', originalId)
              .maybeSingle();

          if (error) throw error;
          if (EVENT_DETAIL_DEBUG) {
            console.debug('[EventDetailModal] Detail loaded:', summarizeEventForLog(data as Event));
          }
          if (data) {
            const fullEvent = { ...event, ...(data as any) } as Event;
            // social 일정만 기존 UI 호환성을 위해 social- 접두어를 유지한다.
            if (isEventDetailSocialLikeEvent(data as Event)) {
              (fullEvent as any).id = `social-${data.id}`;
            }
            setDraftEvent(fullEvent);
            setOriginalEvent(fullEvent);
            const nickname = (data as any).board_users?.nickname;
            if (nickname) setAuthorNickname(nickname);
          }
        } catch (err) {
          console.error('[EventDetailModal] Fetch error:', err);
        } finally {
          setIsFetchingDetail(false);
        }
      };
      fetchDetail();
    }
  }, [event, canViewEventPrivateFields, authorNickname, isOpen]);

  // Genre Management State
  const allHistoricalGenres = useHistoricalGenres();

  const handleVenueSelect = (venue: any) => {
    if (!draftEvent) return;

    const updates: Partial<Event> = {
      venue_id: venue.id,
      venue_name: venue.name,
      location: venue.name, // [FIX] location 필드 동기화
      address: venue.address || '',
      location_link: venue.kakao_maps_url || venue.naver_maps_url || venue.google_maps_url || null
    };

    setDraftEvent({
      ...draftEvent,
      ...updates,
      location_name: venue.address_city || '' // 로컬 상태에는 유지 (필요할 경우)
    });

    // DB 즉시 저장
    saveChangesToDB(updates);
  };

  const handleManualVenueInput = (venueName: string, venueLink: string, address?: string) => {
    if (!draftEvent) return;

    const updates: Partial<Event> = {
      venue_name: venueName,
      location: venueName, // [FIX] location 필드 동기화
      address: address || '',
      location_link: venueLink, // [FIX] location_link 필드 동기화
      venue_id: null
    };

    setDraftEvent({
      ...draftEvent,
      ...updates
    });

    // DB 즉시 저장
    saveChangesToDB(updates);
  };

  // 🎯 [UPDATE] 데이터베이스 즉시 저장 함수 (모듈화)
  const saveChangesToDB = async (updates: Partial<Event>) => {
    if (!draftEvent) return;

    try {
      setIsSaving(true);

      // 🎯 [PAYLOAD CLEANUP] Remove undefined values
      Object.keys(updates).forEach(key => {
        if (updates[key as keyof Event] === undefined) {
          delete updates[key as keyof Event];
        }
      });

      const targetId = getMutationTargetId(draftEvent.id);

      if (EVENT_DETAIL_DEBUG) {
        console.debug('[saveChangesToDB] Updating event:', { targetId, ...summarizeUpdatesForLog(updates as Record<string, unknown>) });
      }

      const { data, error } = isCafe24EventsBackendEnabled
        ? { data: await updateCafe24EventById(targetId, updates as Partial<BaseEvent>), error: null }
        : await cafe24
          .from('events')
          .update(updates)
          .eq('id', targetId)
          .select()
          .maybeSingle();

      if (error) throw error;

      if (data) {
        // Update local state with latest DB data
        setDraftEvent({ ...draftEvent, ...data });
        setOriginalEvent({ ...originalEvent || draftEvent, ...data });

        // Dispatch update event so list updates immediately
        window.dispatchEvent(new CustomEvent('eventUpdated', {
          detail: {
            id: draftEvent.id,
            event: { ...draftEvent, ...data }
          }
        }));

        // alert('저장되었습니다.'); // 개별 저장 시 알림 생략 (UX 개선)
      }
    } catch (err) {
      console.error('[EventDetailModal] Auto-save failed:', err);
      alert('저장 중 오류가 발생했습니다.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveField = useCallback((value: any, category?: string) => {
    if (!draftEvent || !activeEditField) return;

    const updates: Partial<Event> = {};

    if (activeEditField === 'title') updates.title = value;
    if (activeEditField === 'genre') {
      if (typeof value === 'object' && value !== null) {
        updates.genre = value.genre;
        updates.scope = value.scope;
      } else {
        updates.genre = value;
      }
      if (category) {
        updates.category = category as any;
        updates.activity_type = activityTypeForEventDetailCategory(category, draftEvent.activity_type);
        updates.group_id = groupIdForEventCategory(category, draftEvent.group_id);
      }
    }
    if (activeEditField === 'description') updates.description = value;
    if (activeEditField === 'time') updates.time = value;
    if (activeEditField === 'mainAdImageKind') {
      updates.main_ad_image_kind = normalizeMainAdImageKind(value);
    }
    if (activeEditField === 'benefitKind') {
      Object.assign(updates, eventBenefitFields(value));
    }
    if (activeEditField === 'date') {
      const dates = value.split(',').filter(Boolean).sort();
      if (dates.length > 1) {
        updates.event_dates = dates;
        updates.start_date = dates[0];
        updates.date = dates[0];
        updates.end_date = dates[dates.length - 1];
      } else {
        const singleDate = value || null;
        updates.start_date = singleDate;
        updates.date = singleDate;
        updates.end_date = singleDate;
        updates.event_dates = null;
      }
    }
    if (activeEditField === 'links') {
      updates.link1 = value.link1;
      updates.link_name1 = value.link_name1;
      updates.link2 = value.link2;
      updates.link_name2 = value.link_name2;
      updates.link3 = value.link3;
      updates.link_name3 = value.link_name3;
    }

    // 로컬 상태 즉시 반영 (낙관적 업데이트)
    setDraftEvent(prev => prev ? ({ ...prev, ...updates }) : null);
    setActiveEditField(null);

    // DB 비동기 저장 호출
    saveChangesToDB(updates);

  }, [draftEvent, activeEditField]);


  // 변경사항 감지 함수
  const hasChanges = () => {
    if (!event || !draftEvent) return false;

    // 이미지 변경 확인
    if (imageFile) return true;

    // Helper to normalize values for comparison (treat null/undefined/empty string as same)
    const normalize = (val: any) => {
      if (val === null || val === undefined) return '';
      if (typeof val === 'string') return val.trim();
      return val;
    };

    // 필드 변경 확인
    const fieldsToCheck = [
      'title', 'description', 'location', 'location_link', 'venue_id', 'genre', 'category', 'activity_type', 'group_id',
      'link1', 'link_name1', 'link2', 'link_name2', 'link3', 'link_name3',
      'date', 'start_date', 'end_date', 'event_dates', 'time', 'main_ad_image_kind',
      'benefit_eligible', 'benefit_kind'
    ];

    if (EVENT_DETAIL_DEBUG) console.debug('[hasChanges] Checking for changes...');
    const changedFields: string[] = [];

    const hasChanged = fieldsToCheck.some(field => {
      // Use originalEvent (fetched full data) instead of event (partial prop)
      const originalValue = originalEvent ? originalEvent[field as keyof Event] : event[field as keyof Event];
      const draftValue = draftEvent[field as keyof Event];

      const isChanged = normalize(originalValue) !== normalize(draftValue);
      if (isChanged) {
        changedFields.push(field);
      }
      return isChanged;
    });

    return hasChanged;
  };

  const handleFinalSave = async () => {
    if (!draftEvent) return;


    try {
      setIsSaving(true);

      // Capture timestamp at the start of save for consistent folder naming
      const timestamp = Date.now();

      // UI 렌더링을 위해 양보 (0ms)
      await new Promise(resolve => setTimeout(resolve, 0));

      // Initialize updates with current draft state
      const updates: any = {
        title: draftEvent.title,
        genre: draftEvent.genre,
        category: draftEvent.category,
        activity_type: activityTypeForEventDetailCategory(draftEvent.category, draftEvent.activity_type),
        group_id: groupIdForEventCategory(draftEvent.category, draftEvent.group_id),
        date: draftEvent.date,
        time: draftEvent.time, // [FIX] time 필드 포함
        location: draftEvent.location,
        address: draftEvent.address, // [FIX] address 필드 추가
        location_link: draftEvent.location_link,
        venue_id: draftEvent.venue_id,
        description: draftEvent.description,
        image: draftEvent.image,
        updated_at: new Date().toISOString(),
        link1: draftEvent.link1,
        link_name1: draftEvent.link_name1,
        link2: draftEvent.link2,
        link_name2: draftEvent.link_name2,
        link3: draftEvent.link3,
        link_name3: draftEvent.link_name3,
        scope: draftEvent.scope,
        ...eventBenefitFields(
          draftEvent.benefit_eligible === true ? draftEvent.benefit_kind : null,
        ),
      };




      // Upload image if changed
      if (imageFile) {
        const randomString = Math.random().toString(36).substring(2, 7);
        const eventFolder = `${timestamp}_${randomString}`;
        const basePath = `event-posters/${eventFolder}`;
        const imageStoragePath = basePath;

        // Resize images
        const resizedImages = await createResizedImages(imageFile);

        // [최적화] 병렬 업로드 및 재시도 로직 적용
        if (EVENT_DETAIL_DEBUG) console.debug('[Image Upload] Starting parallel upload with retries:', basePath);

        const uploadTasks = [
          // Full Size
          retryOperation(() => cafe24.storage
            .from('images')
            .upload(`${basePath}/full.webp`, resizedImages.full, {
              contentType: 'image/webp',
              upsert: true
            })
          ).then(({ error }) => { if (error) throw error; }),

          // Medium
          resizedImages.medium ? retryOperation(() => cafe24.storage
            .from('images')
            .upload(`${basePath}/medium.webp`, resizedImages.medium!, {
              contentType: 'image/webp',
              upsert: true
            })
          ).then(({ error }) => { if (error) throw error; }) : Promise.resolve(),

          // Thumbnail
          resizedImages.thumbnail ? retryOperation(() => cafe24.storage
            .from('images')
            .upload(`${basePath}/thumbnail.webp`, resizedImages.thumbnail!, {
              contentType: 'image/webp',
              upsert: true
            })
          ).then(({ error }) => { if (error) throw error; }) : Promise.resolve(),

          // Micro
          resizedImages.micro ? retryOperation(() => cafe24.storage
            .from('images')
            .upload(`${basePath}/micro.webp`, resizedImages.micro!, {
              contentType: 'image/webp',
              upsert: true
            })
          ).then(({ error }) => { if (error) throw error; }) : Promise.resolve()
        ];

        try {
          await Promise.all(uploadTasks);
          if (EVENT_DETAIL_DEBUG) console.debug('[Image Upload] All versions uploaded successfully');
        } catch (uploadError) {
          console.error('[Image Upload] Failed to upload one or more versions:', uploadError);
          throw uploadError;
        }

        const publicUrl = cafe24.storage
          .from('images')
          .getPublicUrl(`${basePath}/full.webp`).data.publicUrl;

        const mediumUrl = cafe24.storage
          .from('images')
          .getPublicUrl(`${basePath}/medium.webp`).data.publicUrl;

        const thumbnailUrl = cafe24.storage
          .from('images')
          .getPublicUrl(`${basePath}/thumbnail.webp`).data.publicUrl;

        const microUrl = cafe24.storage
          .from('images')
          .getPublicUrl(`${basePath}/micro.webp`).data.publicUrl;

        // Update draft fields
        updates.image = publicUrl;
        updates.image_full = publicUrl;
        updates.image_medium = mediumUrl;
        updates.image_thumbnail = thumbnailUrl;
        updates.image_micro = microUrl;
        updates.storage_path = imageStoragePath;
      }

      // Capture old paths for cleanup if image is changed
      const oldStoragePath = originalEvent?.storage_path || event?.storage_path || null;
      const oldImageUrls = [
        originalEvent?.image,
        originalEvent?.image_micro,
        originalEvent?.image_thumbnail,
        originalEvent?.image_medium,
        originalEvent?.image_full
      ].filter(url => !!url);

      // 🎯 [PAYLOAD CLEANUP] Remove undefined values to prevent unexpected DB behavior
      // but keep null values to allow clearing fields in DB
      Object.keys(updates).forEach(key => {
        if (updates[key] === undefined) {
          delete updates[key];
        }
      });

      // 🎯 [DB UPDATE] 통합된 events 테이블만 사용
      let updatedEvent = null;
      let error = null;

      const targetId = getMutationTargetId(draftEvent.id);

      if (EVENT_DETAIL_DEBUG) {
        console.debug('[handleFinalSave] Updating event record:', { targetId, ...summarizeUpdatesForLog(updates as Record<string, unknown>) });
      }

      if (isCafe24EventsBackendEnabled) {
        updatedEvent = await retryOperation(() => updateCafe24EventById(targetId, updates)) as Event | null;
      } else {
        const result = await retryOperation(async () =>
          await cafe24
            .from('events')
            .update(updates)
            .eq('id', targetId)
            .select()
            .maybeSingle()
        ) as any;
        updatedEvent = result.data;
        error = result.error;
      }


      if (error) {
        console.error('[Error] Data update failed after retries:', error);
        throw error;
      }

      // 🎯 [PERMISSION CHECK] If update returned null, it means RLS blocked the update (0 rows affected)
      if (!updatedEvent) {
        console.error('[Error] No rows updated. This usually means RLS permission denied.');
        const permError = new Error('수정 권한이 없습니다. (DB 관리자 명부 확인 필요)');
        (permError as any).code = 'PERMISSION_DENIED';
        throw permError;
      }

      // Verify if updates were actually applied
      if (!isCafe24EventsBackendEnabled && updatedEvent) {
        if (updates.genre !== updatedEvent.genre) {
          console.warn('⚠️ CRITICAL: Genre update was NOT reflected in the DB response!');
        }
        if (updates.category !== updatedEvent.category) {
          // Attempt Force Update for Category
          const { data: retryData, error: retryError } = await cafe24
            .from('events')
            .update({ category: updates.category })
            .eq('id', draftEvent.id)
            .select()
            .maybeSingle();

          if (!retryError && retryData && retryData.category === updates.category) {
            if (EVENT_DETAIL_DEBUG) console.debug('Force update SUCCEEDED. Category is now:', retryData.category);
            // Correct the local event data reference
            const eventUpdatedEvent = new CustomEvent("eventUpdated", {
              detail: {
                id: draftEvent.id,
                event: retryData
              }
            });
            window.dispatchEvent(eventUpdatedEvent);
            setIsSaving(false);

            // Stay in modal, just exit edit mode
            setIsSelectionMode(false);
            setDraftEvent(retryData); // Update draft to new data
            setOriginalEvent(retryData); // Update baseline
            setImageFile(null);
            setTempImageSrc(null);
            setOriginalImageUrl(null);
            return;
          }
        }
      }

      // Dispatch update event so list updates immediately
      if (EVENT_DETAIL_DEBUG) {
        console.debug('[Screen Update] Dispatching eventUpdated:', summarizeEventForLog((updatedEvent || draftEvent) as Event));
      }
      window.dispatchEvent(new CustomEvent('eventUpdated', {
        detail: {
          id: draftEvent.id,
          event: updatedEvent || draftEvent // 업데이트된 전체 이벤트 데이터
        }
      }));
      if (EVENT_DETAIL_DEBUG) {
        console.debug('[Screen Update] Custom event dispatched');
      }

      // 🎯 [CLEANUP] After successful DB update, remove old images if changed
      if (imageFile) {
        const performCleanup = async () => {
          if (EVENT_DETAIL_DEBUG) {
            console.debug("🧹 [EventDetailModal] Starting cleanup of old images...");
          }

          // 1. New style folder-based cleanup
          if (oldStoragePath) {
            try {
              const { data: files } = await cafe24.storage.from("images").list(oldStoragePath);
              if (files && files.length > 0) {
                const filePaths = files.map(f => `${oldStoragePath}/${f.name}`);
                await cafe24.storage.from("images").remove(filePaths);
                if (EVENT_DETAIL_DEBUG) {
                  console.debug(`✅ [CLEANUP] Deleted ${files.length} files from old folder: ${oldStoragePath}`);
                }
              }
            } catch (e) {
              console.warn("⚠️ [CLEANUP] Failed to delete old folder content:", e);
            }
          }

          // 2. Legacy/Individual file cleanup
          const extractPath = (url: string | null | undefined) => {
            if (!url) return null;
            try {
              if (url.includes('/images/')) {
                return decodeURIComponent(url.split('/images/')[1]?.split('?')[0]);
              }
              return null;
            } catch (e) { return null; }
          };

          const individualPaths = oldImageUrls
            .map(url => extractPath(url))
            .filter((p): p is string => !!p);

          if (individualPaths.length > 0) {
            try {
              // 현재 새로 업로드한 경로는 제외하고 삭제
              const filteredPaths = individualPaths.filter(p => !p.startsWith(`event-posters/${timestamp}`));
              if (filteredPaths.length > 0) {
                await cafe24.storage.from("images").remove(filteredPaths);
                if (EVENT_DETAIL_DEBUG) {
                  console.debug(`✅ [CLEANUP] Deleted ${filteredPaths.length} individual legacy files`);
                }
              }
            } catch (e) {
              console.warn("⚠️ [CLEANUP] Failed to delete legacy individual files:", e);
            }
          }
        };

        // Run in background
        performCleanup().catch(err => console.error("❌ [CLEANUP] error:", err));
      }

      setIsSaving(false);

      // Stay in modal, just exit edit mode
      if (EVENT_DETAIL_DEBUG) console.debug('[Screen Update] Exiting edit mode');
      setIsSelectionMode(false);
      // Update local state to reflect saved data immediately
      if (updatedEvent) {
        if (EVENT_DETAIL_DEBUG) console.debug('[Screen Update] Updating local state with DB response');
        setDraftEvent(updatedEvent);
        setOriginalEvent(updatedEvent);
      } else {
        console.warn('[Screen Update] No updatedEvent from DB, keeping current draftEvent');
      }

      setImageFile(null);
      setTempImageSrc(null);
      setOriginalImageUrl(null); // 원본 이미지 URL 리셋
      if (EVENT_DETAIL_DEBUG) console.debug('[Screen Update] Save complete, showing alert');
      alert('저장되었습니다.');

    } catch (error) {
      console.error('Error saving event:', error);
      setIsSaving(false);
      alert('저장 중 오류가 발생했습니다.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen || !event) {
    return null;
  }

  const selectedEvent = draftEvent || event;
  const calendarDate = getCalendarEventDateKeys(selectedEvent)[0]
    || getCalendarDateKey(selectedEvent.start_date || selectedEvent.date);
  const isSocialDetail = isEventDetailSocialLikeEvent(selectedEvent);
  const socialDisplayText = isSocialDetail ? getCalendarSocialDisplayText(selectedEvent) : '';
  const desktopTitle = socialDisplayText.startsWith('DJ ') && selectedEvent.title.startsWith(socialDisplayText + ' | ')
    ? selectedEvent.title.slice(socialDisplayText.length + 3)
    : selectedEvent.title;
  const socialSource = isSocialDetail ? getCalendarSocialSourceInfo(selectedEvent)
    : { originalUrl: null, officialUrl: null, sourceName: '' };
  const isRegularGuide = isSocialDetail && isCalendarRegularSocialGuide(selectedEvent);
  const DescriptionContainer = isSocialDetail && !isSelectionMode ? 'details' : 'div';
  // Evidence markers remain in storage/admin edits; public copy uses a plain label.
  const descriptionText = isSocialDetail && !isSelectionMode
    ? selectedEvent.description?.replace(/\[AI_POSTER_TRANSCRIPTION\]/g, '포스터 안내')
    : selectedEvent.description;
  const shortcutUrl = selectedEvent.link1;
  const shortcutLabel = selectedEvent.link_name1 || '링크1';
  const socialVenueName = selectedEvent.venue_name || selectedEvent.location || selectedEvent.location_name;
  const isSelectedEventOwner = Boolean(
    eventViewerUserId &&
    selectedEvent.user_id &&
    String(selectedEvent.user_id) === String(eventViewerUserId)
  );
  const canEditSelectedEvent = Boolean(isAdminMode || isActualAdmin || isSelectedEventOwner);
  const canViewAdminEventFields = Boolean(isAdminMode || isActualAdmin);

  return (
    <>
      <div
        className={`EventDetailModal EDM-overlay ${isSocialDetail ? 'EDM-socialDetail' : ''} ${isSocialDetail && !thumbnailSrc && !highResSrc && !isSelectionMode ? 'EDM-withoutPoster' : ''}`}
        {...detailDialogProps(selectedEvent.title, onClose)}
        onDragStart={isSocialDetail ? (e) => e.preventDefault() : undefined}
        onClick={(event) => {
          // 포털로 중첩된 검색/목록 모달까지 닫히지 않도록 상세 경계에서 종료한다.
          event.stopPropagation();
          onClose();
        }}
      >
        <div
          className="EDM-container"
          onClick={(e) => e.stopPropagation()}
        >
          {/* 데이터 로딩 인디케이터 (상세 데이터 없을 때) */}
          {isFetchingDetail && (
            <div className="EDM-loadingBar" />
          )}

          {/* 로그인 유도 오버레이 */}
          {showLoginPrompt && (
            <div className="EDM-loginOverlay" {...detailDialogProps('로그인 필요', () => setShowLoginPrompt(false))}>
              <h2 className="EDM-loginTitle">로그인 필요</h2>
              <p className="EDM-loginDesc">
                수정/삭제하려면 로그인이 필요합니다.<br />
                간편하게 로그인하고 계속하세요!
              </p>
              <button
                onClick={handleLogin}
                className="EDM-btn-kakao"
              >
                <i className="ri-kakao-talk-fill"></i>
                카카오로 로그인
              </button>
              <button
                onClick={() => setShowLoginPrompt(false)}
                className="EDM-btn-close"
              >
                취소
              </button>
            </div>
          )}

          {/* 스크롤 가능한 전체 영역 */}
          <div
            className={`EDM-scrollContainer ${isSelectionMode ? 'is-selection-mode' : ''}`}
          >
            <div className="EDM-content">
              {/* 이미지 영역 (스크롤과 함께 사라짐) */}
              {(() => {
                // Progressive Loading: thumbnail priority logic handled by state
                const hasImage = !!(thumbnailSrc || highResSrc);
                const hasCustomImage = Boolean(
                  selectedEvent.image ||
                  selectedEvent.image_micro ||
                  selectedEvent.image_thumbnail ||
                  selectedEvent.image_medium ||
                  selectedEvent.image_full
                );
                const hasCustomThumbnail = Boolean(
                  selectedEvent.image_micro ||
                  selectedEvent.image_thumbnail ||
                  selectedEvent.image_medium
                );
                const renderedCustomPosterUrls = Array.from(new Set([
                  hasCustomThumbnail ? thumbnailSrc : null,
                  highResSrc,
                ].map((value) => String(value || '').trim()).filter(Boolean)));
                const hasUnavailableCustomPoster = (
                  hasCustomImage &&
                  (
                    renderedCustomPosterUrls.length === 0 ||
                    renderedCustomPosterUrls.every((url) => Boolean(failedPosterUrls[url]))
                  )
                );
                const showSocialKakaoMap = (
                  isEventDetailSocialLikeEvent(selectedEvent) &&
                  (!hasCustomImage || hasUnavailableCustomPoster) &&
                  Boolean(selectedEvent.address?.trim())
                );
                const showImageArea = hasImage || showSocialKakaoMap;
                const isDefaultThumbnail = !selectedEvent.image_thumbnail && !highResSrc && !!thumbnailSrc;

                // Transform style (shared)
                const imageStyle = {
                  transform: `translate3d(${(selectedEvent as any).image_position_x || 0}%, ${(selectedEvent as any).image_position_y || 0}%, 0)`
                };

                return (
                  <div
                    className={`EDM-imageArea ${showImageArea ? "has-image" : "has-pattern"}`}
                  >
                    {showSocialKakaoMap ? (
                      <div className="EDM-imageWrapper">
                        <EventKakaoMap
                          address={selectedEvent.address!.trim()}
                          placeName={selectedEvent.venue_name || selectedEvent.location || '소셜 장소'}
                          onMarkerClick={() => {
                            const venueId = selectedEvent.venue_id;
                            if (venueId) {
                              if (onOpenVenueDetail) {
                                onOpenVenueDetail(String(venueId));
                              } else {
                                openModal('venueDetail', { venueId: String(venueId) });
                              }
                              return;
                            }
                            const mapUrl = selectedEvent.location_link || (selectedEvent as any).venue_custom_link;
                            if (mapUrl) window.open(mapUrl, '_blank', 'noopener,noreferrer');
                          }}
                        />
                      </div>
                    ) : showImageArea ? (
                      <>
                        {/* Background Blur Layer (Desktop highlight) */}
                        {(thumbnailSrc || highResSrc) && (
                          <div
                            className="EDM-imageBlurBg"
                            style={{
                              backgroundImage: thumbnailSrc ? `url("${thumbnailSrc}")` : undefined,
                              // HighRes 로드 전후로 투명도 조절
                              opacity: isHighResLoaded ? 0.4 : 0.2,
                              transition: 'opacity 0.4s ease-in-out',
                              zIndex: 1,
                              pointerEvents: 'none'
                            }}
                          />
                        )}

                        <div className="EDM-imageWrapper"
                          role={(isDesktopDetail || isSocialDetail) && !isSelectionMode ? 'button' : undefined}
                          tabIndex={(isDesktopDetail || isSocialDetail) && !isSelectionMode ? 0 : undefined}
                          aria-label={(isDesktopDetail || isSocialDetail) && !isSelectionMode ? '포스터 크게 보기' : undefined}
                          onClick={() => { if ((isDesktopDetail || isSocialDetail) && !isSelectionMode) setShowFullscreenImage(true); }}
                          onKeyDown={(e) => {
                            if ((isDesktopDetail || isSocialDetail) && !isSelectionMode && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault(); setShowFullscreenImage(true);
                            }
                          }}>
                          <React.Fragment key="event-images">
                            {/* 1. Base Layer: Thumbnail */}
                            {thumbnailSrc && (
                              <img
                                src={thumbnailSrc}
                                alt={selectedEvent.title}
                                className="EDM-imageContent"
                                loading="eager"
                                draggable={false}
                                style={{
                                  ...imageStyle,
                                  zIndex: 1,
                                  opacity: 1,
                                }}
                                onError={() => {
                                  setFailedPosterUrls((previous) => (
                                    previous[thumbnailSrc]
                                      ? previous
                                      : { ...previous, [thumbnailSrc]: true }
                                  ));
                                }}
                              />
                            )}

                            {/* 2. Overlay Layer: HighRes (Cross-fade) */}
                            {highResSrc && highResSrc !== thumbnailSrc && isHighResLoaded && (
                              <img
                                src={highResSrc}
                                alt={selectedEvent.title}
                                className="EDM-imageContent"
                                loading="eager"
                                decoding="async"
                                onError={() => {
                                  setFailedPosterUrls((previous) => (
                                    previous[highResSrc]
                                      ? previous
                                      : { ...previous, [highResSrc]: true }
                                  ));
                                }}
                                draggable={false}
                                style={{
                                  ...imageStyle,
                                  zIndex: 2,
                                  opacity: isHighResLoaded ? 1 : 0,
                                  transition: "opacity 0.4s ease-in-out",
                                }}
                              />
                            )}

                            {/* Fallback if only HighRes exists and no thumbnail */}
                            {!thumbnailSrc && highResSrc && (
                              <img draggable={false}
                                src={highResSrc}
                                alt={selectedEvent.title}
                                className="EDM-imageContent"
                                loading="eager"
                                decoding="async"
                              />
                            )}
                          </React.Fragment>
                          {isSocialDetail && !isSelectionMode && (
                            <span className="EDM-imageZoomHint" aria-hidden="true">
                              <i className="ri-zoom-in-line" /> 확대
                            </span>
                          )}
                        </div>

                        {/* Gradient Overlay */}
                        <div className="EDM-imageGradient" />

                        {isDefaultThumbnail && (
                          <div className="EDM-defaultThumb">
                            <span className="EDM-thumbText manual-label-wrapper">
                              {selectedEvent.category === "class" ? (
                                <>
                                  <span className="translated-part">Class</span>
                                  <span className="fixed-part ko" translate="no">강습</span>
                                  <span className="fixed-part en" translate="no">Class</span>
                                </>
                              ) : selectedEvent.category === "club" || selectedEvent.category === "regular" ? "동호회" : selectedEvent.category?.includes("social") ? "소셜" : "행사"}
                            </span>
                          </div>
                        )}

                        {isSelectionMode && (
                          <div
                            className="EDM-imageEditOverlay"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleImageClick();
                            }}
                          >
                            <i className="ri-image-edit-line"></i>
                            <span className="manual-label-wrapper">
                              <span className="translated-part">Edit Image</span>
                              <span className="fixed-part ko" translate="no">이미지 수정</span>
                              <span className="fixed-part en" translate="no">Edit Image</span>
                            </span>
                          </div>
                        )}


                        {/* 즐겨찾기 버튼 (이미지 좌측 하단 - 원본 위치 복구) */}
                        {onToggleFavorite && !isSocialDetail && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavorite(e);
                            }}
                            className={`EDM-favoriteBtn ${isFavorite ? 'is-active' : ''}`}
                            title={isFavorite ? "즐겨찾기 해제" : "즐겨찾기 추가"}
                          >
                            <i
                              className={isFavorite ? "ri-star-fill" : "ri-star-line"}
                            ></i>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <div
                          className={`EDM-categoryArea ${selectedEvent.category === "class" || selectedEvent.category === "regular" ? "is-class" : selectedEvent.category === "club" ? "is-club" : selectedEvent.category?.includes("social") ? "is-social" : "is-event"}`}
                        ></div>
                        <span className="EDM-categoryAreaText manual-label-wrapper">
                          {selectedEvent.category === "class" || selectedEvent.category === "regular" ? (
                            <>
                              <span className="translated-part">Class</span>
                              <span className="fixed-part ko" translate="no">강습</span>
                              <span className="fixed-part en" translate="no">Class</span>
                            </>
                          ) : selectedEvent.category === "club" ? "동호회" : selectedEvent.category?.includes("social") ? "소셜" : "행사"}
                        </span>
                      </>
                    )}

                    {/* 카테고리 배지 - 좌측 하단 (Mobile only behavior handles in CSS) */}
                    <div
                      className={`EDM-categoryBadge manual-label-wrapper ${selectedEvent.category === "class" || selectedEvent.category === "regular" ? "is-class" : selectedEvent.category === "club" ? "is-club" : selectedEvent.category?.includes("social") ? "is-social" : "is-event"}`}
                    >
                      {selectedEvent.category === "class" || selectedEvent.category === "regular" ? (
                        <>
                          <span className="translated-part">Class</span>
                          <span className="fixed-part ko" translate="no">강습</span>
                          <span className="fixed-part en" translate="no">Class</span>
                        </>
                      ) : selectedEvent.category === "club" ? "동호회" : selectedEvent.category?.includes("social") ? "소셜" : "행사"}
                    </div>
                  </div>
                );
              })()}

              {/* Right Column: Header + Info */}
              <div className="EDM-infoColumn">
                {/* 제목 - Sticky Header */}
                <div
                  className="EDM-header"
                >
                  <div className="EDM-titleGroup">
                    <h2 className="EDM-title">
                      {(isDesktopDetail || isSocialDetail) && !isSelectionMode ? desktopTitle : selectedEvent.title}
                    </h2>

                    {isSelectionMode && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveEditField('title');
                        }}
                        className="EDM-editTrigger"
                        title="제목 수정"
                      >
                        <i className="ri-pencil-line"></i>
                      </button>
                    )}
                  </div>

                  {(isDesktopDetail || isSocialDetail) && socialDisplayText.startsWith('DJ ') && !isSelectionMode && (
                    <p className="EDM-djLine">{socialDisplayText}</p>
                  )}
                  {/* 장르 표시 */}
                  {(() => {
                    const isSocial = isEventDetailSocialLikeEvent(selectedEvent);

                    let displayGenre = selectedEvent.genre || (isSocial ? '소셜' : null);
                    if (displayGenre === 'Social') displayGenre = '소셜';

                    if (!displayGenre && !isSelectionMode) return null;

                    return (
                      <div className="EDM-genreGroup">
                        {displayGenre ? (
                          <p className={`EDM-genreText ${getGenreColorClass(displayGenre, 'edm-text')}`}>
                            {displayGenre}
                            {selectedEvent.category === "event" && selectedEvent.scope && (
                              <span className={`EDM-scopeBadge ${selectedEvent.scope}`}>
                                {selectedEvent.scope === 'domestic' ? '국내' : '해외'}
                              </span>
                            )}
                          </p>
                        ) : (
                          <span className="EDM-noInfo">장르 미지정</span>
                        )}
                        {isSocialDetail && !isSelectionMode && (
                          <span className={`EDM-scheduleKind ${isRegularGuide ? 'is-regular' : socialDisplayText === '휴무' ? 'is-closed' : ''}`}>
                            {isRegularGuide ? '정규 요일' : socialDisplayText === '휴무' ? '휴무 안내' : '등록된 일정'}
                          </span>
                        )}
                        {isSelectionMode && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveEditField('genre');
                            }}
                            className="EDM-editTrigger"
                            title="장르 수정"
                          >
                            <i className="ri-pencil-line"></i>
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {isSelectionMode && isSocialMainAdEvent(selectedEvent) && hasMainAdImage(selectedEvent) && (
                    <div className="EDM-mainAdKindGroup">
                      <span className="EDM-mainAdKindLabel">메인광고 판정</span>
                      <strong className="EDM-mainAdKindValue">
                        {getMainAdImageKindLabel((selectedEvent as any).main_ad_image_kind)}
                      </strong>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveEditField('mainAdImageKind');
                        }}
                        className="EDM-editTrigger"
                        title="메인광고 판정 수정"
                      >
                        <i className="ri-pencil-line"></i>
                      </button>
                    </div>
                  )}

                  {isSelectionMode && (
                    <div className="EDM-benefitKindGroup">
                      <span className="EDM-benefitKindLabel">혜택 분류</span>
                      <strong className="EDM-benefitKindValue">
                        {getEventBenefitKindLabel(
                          selectedEvent.benefit_kind,
                          selectedEvent.benefit_eligible,
                        )}
                      </strong>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveEditField('benefitKind');
                        }}
                        className="EDM-editTrigger"
                        title="혜택 분류 수정"
                      >
                        <i className="ri-pencil-line"></i>
                      </button>
                    </div>
                  )}
                </div>

                {/* 세부 정보 */}
                <div className="EDM-infoSection">
                  {(selectedEvent.location || (isSocialDetail && (socialVenueName || selectedEvent.address)) || isSelectionMode) && (
                    <div className="EDM-infoItem EDM-locationRow">
                      <i className="ri-map-pin-line EDM-infoIcon"></i>
                      <div className="EDM-infoContent-flex">
                        {isSocialDetail && <span className="EDM-placeLabel">장소</span>}
                        {(selectedEvent as any).venue_id ? (
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const venueId = (selectedEvent as any).venue_id;
                              if (venueId) {
                                if (onOpenVenueDetail) {
                                  onOpenVenueDetail(String(venueId));
                                } else {
                                  openModal('venueDetail', { venueId: String(venueId) });
                                }
                              }
                            }}
                            className="EDM-venueLink"
                            style={{ position: 'relative', zIndex: 10 }}
                          >
                            <span>{isSocialDetail ? socialVenueName || '장소 상세보기' : selectedEvent.location}</span>
                            <i className="ri-arrow-right-s-line"></i>
                          </button>
                        ) : (
                          <span>{(isSocialDetail ? socialVenueName : selectedEvent.location) || "장소 미정"}</span>
                        )}
                        {!(selectedEvent as any).venue_id && (selectedEvent.location_link || (selectedEvent as any).venue_custom_link) && (
                          <a
                            draggable={false}
                            href={(selectedEvent as any).venue_custom_link || selectedEvent.location_link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="EDM-locationLink"
                            title="지도 보기"
                          >
                            <i className="ri-external-link-line"></i>
                          </a>
                        )}
                        {(isDesktopDetail || isSocialDetail) && selectedEvent.address && <p className="EDM-venueAddress">{selectedEvent.address}</p>}
                        {isSelectionMode && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowVenueSelect(true);
                            }}
                            className="EDM-editTrigger"
                            title="장소 수정"
                          >
                            <i className="ri-pencil-line"></i>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="EDM-infoItem EDM-dateRow">
                    <i className="ri-calendar-line EDM-infoIcon"></i>
                    <div className="EDM-infoContent-flex">
                      <button
                        type="button"
                        className="EDM-dateLink"
                        title="캘린더에서 보기"
                        disabled={!calendarDate}
                        draggable={false}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!calendarDate) return;
                          const params = new URLSearchParams({
                            date: calendarDate,
                            highlight: String(selectedEvent.id),
                            category: 'all',
                            view: 'calendar',
                            dance: inferDanceScopeForEvent(selectedEvent),
                          });
                          onClose();
                          navigate(`/calendar?${params.toString()}`);
                        }}
                      >
                        {(() => {
                          // Helper for safe date parsing
                          const safeDate = (d: string | null | undefined) => {
                            if (!d) return null;
                            const date = new Date(d);
                            return isNaN(date.getTime()) ? null : date;
                          };

                          // 특정 날짜 모드: event_dates 배열이 있으면 개별 날짜 표시
                          if (
                            selectedEvent.event_dates &&
                            selectedEvent.event_dates.length > 0
                          ) {
                            const dates = selectedEvent.event_dates
                              .map(d => safeDate(d))
                              .filter((d): d is Date => d !== null);

                            if (dates.length === 0) return "날짜 정보 없음";

                            const firstDate = dates[0];
                            const year = firstDate.getFullYear();
                            const month = firstDate.toLocaleDateString("ko-KR", {
                              month: "long",
                            });

                            // 같은 년월인지 확인
                            const sameYearMonth = dates.every(
                              (d) =>
                                d.getFullYear() === year &&
                                d.toLocaleDateString("ko-KR", { month: "long" }) ===
                                month,
                            );

                            if (sameYearMonth) {
                              // 같은 년월: "2025년 10월 11일(토요일), 25일(토요일), 31일(금요일)"
                              const days = dates
                                .map((d) => `${d.getDate()}일 (${['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][d.getDay()]})`)
                                .join(", ");
                              return `${year}년 ${month} ${days}`;
                            } else {
                              // 다른 년월: "10/11(토요일), 11/25(화요일), 12/31(수요일)"
                              return dates
                                .map((d) => `${d.getMonth() + 1}/${d.getDate()} (${['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][d.getDay()]})`)
                                .join(", ");
                            }
                          }

                          // 연속 기간 모드
                          const startDate =
                            selectedEvent.start_date || selectedEvent.date;
                          const endDate = selectedEvent.end_date;

                          if (!startDate) return "날짜 미정";

                          const start = safeDate(startDate);
                          if (!start) return "날짜 형식 오류";

                          const startYear = start.getFullYear();
                          const startMonth = start.toLocaleDateString("ko-KR", {
                            month: "long",
                          });
                          const startDay = start.getDate();
                          const startDow = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][start.getDay()];

                          if (endDate && endDate !== startDate) {
                            const end = safeDate(endDate);
                            if (end) {
                              const endYear = end.getFullYear();
                              const endMonth = end.toLocaleDateString("ko-KR", {
                                month: "long",
                              });
                              const endDay = end.getDate();
                              const endDow = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][end.getDay()];

                              if (startYear === endYear && startMonth === endMonth) {
                                return `${startYear}년 ${startMonth} ${startDay}일 (${startDow}) ~ ${endDay}일 (${endDow})`;
                              } else if (startYear === endYear) {
                                return `${startYear}년 ${startMonth} ${startDay}일 (${startDow}) ~ ${endMonth} ${endDay}일 (${endDow})`;
                              } else {
                                return `${startYear}년 ${startMonth} ${startDay}일 (${startDow}) ~ ${endYear}년 ${endMonth} ${endDay}일 (${endDow})`;
                              }
                            }
                          }

                          return `${startYear}년 ${startMonth} ${startDay}일 (${startDow})`;
                        })()}
                        <i className="ri-arrow-right-s-line" aria-hidden="true"></i>
                      </button>
                      {isSelectionMode && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveEditField('date');
                          }}
                          className="EDM-editTrigger"
                          title="날짜 수정"
                        >
                          <i className="ri-pencil-line"></i>
                        </button>
                      )}
                    </div>
                  </div>

                  {isSocialDetail && !isSelectionMode && (
                    <section className="EDM-officialNotice" aria-label="소셜 공식 공지 안내">
                      <div className="EDM-officialNoticeLinks">
                        {socialSource.officialUrl && (
                          <a className="EDM-officialNoticePrimary" href={socialSource.officialUrl}
                            target="_blank" rel="noopener noreferrer" draggable={false}
                            data-analytics-id={selectedEvent.id} data-analytics-type="external_link"
                            data-analytics-title="공식 공지 확인" data-analytics-section="event_detail_source">
                            <i className="ri-external-link-line" aria-hidden="true" />
                            <span><strong>공식 공지 열기</strong><small>{socialSource.sourceName}</small></span>
                            <i className="ri-arrow-right-up-line" aria-hidden="true" />
                          </a>
                        )}
                        {socialSource.originalUrl && (
                          <a className="EDM-officialNoticeOriginal" href={socialSource.originalUrl}
                            target="_blank" rel="noopener noreferrer" draggable={false}>
                            이 일정의 원문 보기 <i className="ri-arrow-right-up-line" aria-hidden="true" />
                          </a>
                        )}
                        {!socialSource.officialUrl && !socialSource.originalUrl && (
                          <span className="EDM-officialNoticeMissing">연결된 공지가 없습니다. 주최 측에 운영 여부를 확인해 주세요.</span>
                        )}
                      </div>
                      <p>{isRegularGuide
                        ? '정규 요일 안내입니다. 방문 전 실제 운영 공지를 확인하세요.'
                        : '소셜 공지를 자동 수집합니다. 최신 변경은 공식 공지에서 확인하세요.'}</p>
                    </section>
                  )}

                  {/* 조회수 표시 */}
                  {selectedEvent.views !== undefined && selectedEvent.views !== null && (
                    <div className="EDM-infoItem views-row">
                      <i className="ri-eye-line EDM-infoIcon"></i>
                      <span className="EDM-viewsText">
                        조회 {selectedEvent.views.toLocaleString()}
                      </span>
                    </div>
                  )}

                  {((!isRegularGuide && selectedEvent.description) || isSelectionMode) && (
                    <DescriptionContainer className="EDM-divider EDM-description" open={DescriptionContainer === 'details' || undefined}>
                      {isSocialDetail && !isSelectionMode && (
                        <summary>공지 내용 <i className="ri-arrow-down-s-line" aria-hidden="true" /></summary>
                      )}
                      <div className="EDM-infoItem">
                        <i className="ri-file-text-line EDM-infoIcon"></i>
                        <div className="EDM-infoItemContent">
                          <div className="EDM-descHeader">
                            <span className="EDM-sectionLabel">{isSocialDetail ? '상세 설명' : '내용'}</span>
                            {isSelectionMode && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveEditField('description');
                                }}
                                className="EDM-editTrigger"
                                title="내용 수정"
                              >
                                <i className="ri-pencil-line"></i>
                              </button>
                            )}
                          </div>
                          <div className="EDM-descWrapper">
                            <p>
                              {descriptionText ? (
                                descriptionText
                                  .split(/(\bhttps?:\/\/[^\s]+)/g)
                                  .map((part: string, idx: number) => {
                                    if (part.match(/^https?:\/\//)) {
                                      return (
                                        <a
                            draggable={false}
                                          key={idx}
                                          href={part}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="EDM-link"
                                          onClick={(e) => e.stopPropagation()}
                                          data-analytics-id={selectedEvent.id}
                                          data-analytics-type="bio_link"
                                          data-analytics-title={part}
                                          data-analytics-section="event_detail_bio"
                                        >
                                          {part}
                                        </a>
                                      );
                                    }
                                    return <span key={idx}>{part}</span>;
                                  })
                              ) : (
                                <span className="EDM-noInfo">내용 없음</span>
                              )}
                            </p>
                          </div>
                        </div>
                      </div>
                    </DescriptionContainer>
                  )}

                  {selectedEvent.contact &&
                    (() => {
                      const contactInfos = parseMultipleContacts(
                        selectedEvent.contact,
                      );

                      return (
                        <div className="EDM-contactSection">
                          <span className="EDM-contactLabel">
                            문의
                          </span>
                          <div className="EDM-contactGroup">
                            {contactInfos.map((contactInfo: any, index: number) => {
                              const handleContactClick = async () => {
                                if (contactInfo.link) {
                                  window.open(contactInfo.link, "_blank");
                                } else {
                                  try {
                                    await copyToClipboard(contactInfo.value);
                                    alert(`복사되었습니다: ${contactInfo.value}`);
                                  } catch (err) {
                                    console.error("복사 실패:", err);
                                    alert("복사에 실패했습니다.");
                                  }
                                }
                              };

                              return (
                                <button
                                  key={index}
                                  onClick={handleContactClick}
                                  className="EDM-contactBtn"
                                  data-analytics-id={selectedEvent.id}
                                  data-analytics-type="contact_click"
                                  data-analytics-title={contactInfo.displayText}
                                  data-analytics-section="event_detail_body"
                                >
                                  <i
                                    className={`${contactInfo.icon} EDM-contactIcon`}
                                  ></i>
                                  <div className="EDM-contactTextGroup">
                                    <div className="EDM-contactValue">
                                      {contactInfo.displayText}
                                    </div>
                                    <div className="EDM-contactHint">
                                      {contactInfo.link
                                        ? "탭하여 열기"
                                        : "탭하여 복사"}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}


                  {canViewAdminEventFields &&
                    (selectedEvent.organizer_name ||
                      selectedEvent.organizer_phone) && (
                      <details className="EDM-adminSection" open={!isDesktopDetail || isSelectionMode}>
                        <summary className="EDM-adminHeader">
                          <i className="ri-admin-line"></i>
                          <span>등록자 정보 (관리자 전용)</span>
                        </summary>
                        {selectedEvent.organizer_name && (
                          <div className="EDM-adminItem">
                            <i className="ri-user-star-line"></i>
                            <span>{selectedEvent.organizer_name}</span>
                          </div>
                        )}
                        {selectedEvent.organizer_phone && (
                          <div className="EDM-adminItem">
                            <i className="ri-phone-line"></i>
                            <span>{selectedEvent.organizer_phone}</span>
                          </div>
                        )}
                      </details>
                    )}

                  {/* Link section removed as per user request */}

                  {canEditSelectedEvent && selectedEvent.created_at && (
                    <div className="EDM-createdAt">
                      <span>
                        등록:{" "}
                        {new Date(selectedEvent.created_at).toLocaleDateString(
                          "ko-KR",
                          {
                            year: "numeric",
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          },
                        )}
                        {authorNickname && ` | 계정: ${authorNickname}`}
                      </span>
                    </div>
                  )}
                </div>
              </div> {/* End of EDM-infoColumn */}
            </div> {/* End of EDM-content */}
          </div> {/* End of EDM-scrollContainer */}

          <div className="EDM-footer">
            <div className="EDM-footerLinks">
              {shortcutUrl && !isSocialDetail && (
                <a
                  draggable={false}
                  href={shortcutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="EDM-footerLink"
                  title={shortcutLabel}
                  data-analytics-id={selectedEvent.id}
                  data-analytics-type="external_link"
                  data-analytics-title={shortcutLabel}
                  data-analytics-section="event_detail_footer"
                >
                  <i className="ri-external-link-line EDM-footerLinkIcon"></i>
                  <span className="EDM-footerLinkText">
                    {shortcutLabel}
                  </span>
                </a>
              )}
              {selectedEvent.link2 && (
                <a
                  draggable={false}
                  href={selectedEvent.link2}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="EDM-footerLink"
                  title={selectedEvent.link_name2 || "바로가기 2"}
                  data-analytics-id={selectedEvent.id}
                  data-analytics-type="external_link"
                  data-analytics-title={selectedEvent.link_name2 || "링크2"}
                  data-analytics-section="event_detail_footer"
                >
                  <i className="ri-external-link-line EDM-footerLinkIcon"></i>
                  <span className="EDM-footerLinkText">
                    {selectedEvent.link_name2 || "링크2"}
                  </span>
                </a>
              )}
              {selectedEvent.link3 && (
                <a
                  draggable={false}
                  href={selectedEvent.link3}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="EDM-footerLink"
                  title={selectedEvent.link_name3 || "바로가기 3"}
                  data-analytics-id={selectedEvent.id}
                  data-analytics-type="external_link"
                  data-analytics-title={selectedEvent.link_name3 || "링크3"}
                  data-analytics-section="event_detail_footer"
                >
                  <i className="ri-external-link-line EDM-footerLinkIcon"></i>
                  <span className="EDM-footerLinkText">
                    {selectedEvent.link_name3 || "링크3"}
                  </span>
                </a>
              )}
              {isSelectionMode && canEditSelectedEvent && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveEditField('links');
                  }}
                  className={`EDM-editTrigger ${!selectedEvent.link1 ? 'is-pill' : ''}`}
                  title="링크 수정"
                >
                  {!selectedEvent.link1 && (
                    <span className="EDM-addLabel">링크 추가</span>
                  )}
                  <i className="ri-pencil-line"></i>
                </button>
              )}
            </div>

            <div className="EDM-actionGroup">
              {isSocialDetail && !isSelectionMode && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openModal('weeklySocial');
                  }}
                  className="EDM-actionBtn EDM-registerBtn"
                  title="소셜 일정 등록"
                  draggable={false}
                >
                  <i className="ri-add-line EDM-actionIcon" />
                  <span className="EDM-actionLabel">등록</span>
                </button>
              )}
              {(isDesktopDetail || isSocialDetail) && onToggleFavorite && !isSelectionMode && (
                <button className={`EDM-actionBtn EDM-desktopFavorite ${isFavorite ? 'is-active' : ''}`} title={isFavorite ? '즐겨찾기 해제' : '즐겨찾기 추가'} onClick={(e) => { e.stopPropagation(); onToggleFavorite(e); }}>
                  <i className={`${isFavorite ? 'ri-star-fill' : 'ri-star-line'} EDM-actionIcon`} />
                  {isSocialDetail && <span className="EDM-actionLabel">관심</span>}
                </button>
              )}
              {!isSelectionMode && (
                <button
                  onClick={async (e) => {
                    e.stopPropagation();
                    const button = e.currentTarget;
                    const url = new URL('/', window.location.origin);
                    url.searchParams.set('event', normalizeEventId(selectedEvent.id) ?? String(selectedEvent.id));
                    const shareUrl = url.toString();
                    const date = selectedEvent.date || selectedEvent.start_date;
                    const text = [
                      selectedEvent.title,
                      selectedEvent.location && `📍 ${selectedEvent.location}`,
                      date && `📅 ${date}`,
                    ].filter(Boolean).join('\n');

                    if (navigator.share) {
                      try {
                        await navigator.share({ title: selectedEvent.title, text, url: shareUrl });
                        return;
                      } catch (error) {
                        if ((error as Error).name === 'AbortError') return;
                      }
                    }

                    try {
                      if (!navigator.clipboard?.writeText) {
                        window.prompt('일정 링크를 복사해 주세요.', shareUrl);
                        return;
                      }
                      await copyToClipboard(shareUrl);
                    } catch {
                      window.prompt('일정 링크를 복사해 주세요.', shareUrl);
                      return;
                    }
                    if (!button.isConnected) return;
                    button.classList.add('copied');
                    button.setAttribute('aria-label', '링크 복사 완료');
                    const icon = button.querySelector('i');
                    icon?.classList.replace('ri-share-line', 'ri-check-line');
                    setTimeout(() => {
                      button.classList.remove('copied');
                      button.removeAttribute('aria-label');
                      icon?.classList.replace('ri-check-line', 'ri-share-line');
                    }, 2000);
                  }}
                  className="EDM-actionBtn is-share"
                  title="공유하기"
                  data-analytics-id={selectedEvent.id}
                  data-analytics-type="share"
                  data-analytics-title={selectedEvent.title}
                  data-analytics-section="event_detail_footer"
                >
                  <i className="ri-share-line EDM-actionIcon"></i>
                  {isSocialDetail && <span className="EDM-actionLabel">공유</span>}
                </button>
              )}

              {/* Delete Button (Only in Selection/Edit Mode) */}
              {isSelectionMode && canEditSelectedEvent && (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                  }}
                  onClick={async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    eventDetailDeleteDiagnostic('[EventDelete:DetailButton] click', {
                      eventId: selectedEvent.id,
                      isDeleting,
                      isLocalDeleting,
                      effectiveIsDeleting,
                      isSelectionMode,
                      isAdminMode,
                      isActualAdmin,
                      isPastEvent,
                      hasDeleteHandler: typeof _onDelete === 'function',
                    });
                    if (EVENT_DETAIL_DEBUG) console.debug('[EventDetailModal] 삭제 버튼 클릭됨', { eventId: selectedEvent.id, effectiveIsDeleting });
                    if (effectiveIsDeleting) {
                      eventDetailDeleteDiagnostic('[EventDelete:DetailButton] ignored because deleting', { eventId: selectedEvent.id });
                      if (EVENT_DETAIL_DEBUG) console.debug('[EventDetailModal] 현재 삭제 진행 중이므로 무시합니다.');
                      return;
                    }

                    if (window.confirm('정말로 이 이벤트를 삭제하시겠습니까?')) {
                      eventDetailDeleteDiagnostic('[EventDelete:DetailButton] confirmed', { eventId: selectedEvent.id });
                      if (EVENT_DETAIL_DEBUG) console.debug('[EventDetailModal] 사용자가 삭제를 컨펌했습니다. _onDelete 호출 시도...');
                      if (typeof _onDelete === 'function') {
                        setIsLocalDeleting(true);
                        try {
                          await Promise.resolve(_onDelete(selectedEvent, e));
                          eventDetailDeleteDiagnostic('[EventDelete:DetailButton] handler resolved', { eventId: selectedEvent.id });
                        } catch (deleteError) {
                          console.error('[EventDetailModal] 삭제 핸들러 실행 실패:', deleteError);
                          eventDetailDeleteDiagnostic('[EventDelete:DetailButton] handler rejected', {
                            eventId: selectedEvent.id,
                            message: deleteError instanceof Error ? deleteError.message : String(deleteError),
                          });
                          alert(`삭제 처리 중 오류가 발생했습니다: ${deleteError instanceof Error ? deleteError.message : '알 수 없는 오류'}`);
                        } finally {
                          hideLoading('event-detail-save');
                          setIsLocalDeleting(false);
                        }
                      } else {
                        console.error('[EventDetailModal] _onDelete가 함수가 아닙니다! (삭제 불가)', { _onDelete });
                        alert('삭제 기능을 호출할 수 없습니다. (핸들러 누락)');
                      }
                    } else {
                      if (EVENT_DETAIL_DEBUG) console.debug('[EventDetailModal] 사용자가 삭제를 취소했습니다.');
                    }
                  }}
                  className={`EDM-actionBtn is-delete ${effectiveIsDeleting ? 'is-loading' : ''}`}
                  title="삭제하기"
                  disabled={effectiveIsDeleting}
                >
                  {effectiveIsDeleting ? <LocalLoading inline size="sm" color="white" /> : <i className="ri-delete-bin-line EDM-actionIcon"></i>}
                  {isSocialDetail && <span className="EDM-actionLabel">삭제</span>}
                </button>
              )}

              {/* Edit/Save Button - Only show if authorized (Admin or Owner) */}
              {canEditSelectedEvent && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!user) {
                      setShowLoginPrompt(true);
                      return;
                    }

                    // Special handling for social events: Delegate edit to parent (external modal)
                    // REMOVED: Now unified with inline edit
                    /*
                    const isSocial = String(selectedEvent.id).startsWith('social-') ||
                      (selectedEvent as any).is_social_integrated ||
                      (selectedEvent as any).group_id ||
                      selectedEvent.category === 'social' ||
                      selectedEvent.category === 'club_lesson' ||
                      selectedEvent.category === 'club_regular';
                    if (isSocial && _onEdit) {
                      _onEdit(selectedEvent);
                      return;
                    }
                    */

                    // [UPDATE] Toggle edit mode
                    if (isSelectionMode) {
                      // 모든 변경은 이미 즉시 저장되었으므로 모드 종료만
                      setIsSelectionMode(false);
                    } else {
                      setIsSelectionMode(true);
                    }
                  }}
                  className={`EDM-actionBtn ${isSelectionMode ? 'is-save is-active' : 'is-edit'}`}
                  title={isSelectionMode ? "수정 완료" : "이벤트 수정"}
                >
                  <i className={`ri-${isSelectionMode ? 'check-line' : 'edit-line'} EDM-actionIcon`}></i>
                  {isSocialDetail && <span className="EDM-actionLabel">{isSelectionMode ? '완료' : '수정'}</span>}
                </button>
              )}

              <button
                onClick={(e) => {
                  if (EVENT_DETAIL_DEBUG) console.debug('[EventDetailModal] Close(X) 버튼 클릭됨');
                  e.preventDefault();
                  e.stopPropagation();
                  onClose();
                }}
                className="EDM-closeBtn"
                title="닫기"
              >
                <i className="ri-close-line EDM-actionIcon"></i>
                {isSocialDetail && <span className="EDM-actionLabel">닫기</span>}
              </button>
            </div>
          </div>
        </div>
      </div>

      {showFullscreenImage &&
        (selectedEvent.image_full || selectedEvent.image_medium ||
          selectedEvent.image ||
          getEventThumbnail(
            selectedEvent,
            defaultThumbnailClass,
            defaultThumbnailEvent,
          )) && (
          createPortal(
            <div
              className="EDM-fullscreenOverlay"
              {...detailDialogProps('포스터 확대', () => setShowFullscreenImage(false))}
              onClick={() => setShowFullscreenImage(false)}
            >
              <button
                onClick={() => setShowFullscreenImage(false)}
                className="EDM-fullscreenCloseBtn"
                aria-label="포스터 닫기"
              >
                <i className="ri-close-line"></i>
              </button>
              <img draggable={false}
                src={
                  selectedEvent.image_full || selectedEvent.image_medium ||
                  selectedEvent.image ||
                  getEventThumbnail(
                    selectedEvent,
                    defaultThumbnailClass,
                    defaultThumbnailEvent,
                  )
                }
                alt={selectedEvent.title}
                loading="lazy"
                className="EDM-fullscreenImage"
                onClick={(e) => e.stopPropagation()}
              />
            </div>,
            document.body
          )
        )}
      {/* Venue Select Modal */}
      <React.Suspense fallback={null}>
        <VenueSelectModal
          isOpen={showVenueSelect}
          onClose={() => setShowVenueSelect(false)}
          onSelect={handleVenueSelect}
          onManualInput={handleManualVenueInput}
        />
      </React.Suspense>

      {/* Bottom Sheets Portal (Optimized Component) */}
      <EventEditBottomSheet
        activeField={activeEditField}
        onClose={() => setActiveEditField(null)}
        initialValue={draftEvent || event}
        onSave={handleSaveField}
        isSaving={isSaving}
        event={draftEvent || event}
        structuredGenres={structuredGenres}
        allHistoricalGenres={allHistoricalGenres}
      />
      <ImageCropModal
        isOpen={isCropModalOpen}
        imageUrl={tempImageSrc}
        onClose={() => setIsCropModalOpen(false)}
        onCropComplete={handleCropComplete}
        onChangeImage={() => fileInputRef.current?.click()}
        originalImageUrl={originalImageUrl}
        onImageUpdate={handleImageUpdate}
        isLoading={isFetchingDetail}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />
    </>
  );
}
