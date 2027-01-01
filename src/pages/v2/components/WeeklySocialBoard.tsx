import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { copyToClipboard } from '../../../utils/contactLink';
import { getCalendarTodayDateKey, isEventShownOnCalendarDate } from '../../../utils/calendarEventVisibility';
import { isCalendarClassLikeCategory, getCalendarSocialDisplayText, getCalendarSocialSourceInfo, isCalendarSocialLikeEvent } from '../../calendar/utils/calendarEventKind';
import { getLightweightEventImage } from '../../../utils/getEventThumbnail';
import { toMapSafeVenueName } from '../../../utils/venueNormalization.mjs';
import type { Event } from '../utils/eventListUtils';

const regionCodes = {
    '서울': 'seoul',
    '인천·경기': 'incheon-gyeonggi',
    '부산': 'busan',
    '충청·호남': 'chungcheong-honam',
    '전국': 'all',
} as const;
type Region = keyof typeof regionCodes;
const regions = Object.keys(regionCodes) as Region[];
const firstWeek = -8;
const lastWeek = 12;
const weekdays = ['월', '화', '수', '목', '금', '토', '일'];
const place = (e: Event) => (e.venue_name || e.place_name || e.location || e.address || '장소 미정').trim();

// A verified address outweighs a nickname. Unlocated records remain accessible in 전국.
export function socialArea(e: Event): string {
    for (const value of [e.address, e.venues?.address, place(e), e.location]) {
        if (!value) continue;
        const text = value.trim();
        if (/^(경기|인천|수원|고양시|성남시|부천시|용인시|미추홀대로)/.test(text)) return '인천·경기';
        if (/^(부산|Busan)/i.test(text)) return '부산';
        if (/^(대전|세종|충남|충북|충청|천안|청주|광주|전북|전남|전라|전주|익산|목포|여수)/.test(text)) return '충청·호남';
        if (/^(대구|울산|경남|경북|경상|강원|제주)/.test(text)) return '기타';
        if (/^(서울|강남구|관악구|광진구|동작구|마포구|서대문구|성동구|영등포구|학동로|건대입구)/.test(text)) return '서울';
    }
    const name = place(e);
    if (/스윙\s*243/i.test(name)) return '부산';
    if (/비밥바/.test(name)) return '인천·경기';
    if (/스몰스파라다이스|대전|청주|천안/.test(name)) return '충청·호남';
    if (/신촌|사당|성수 에스팩토리|봉천|선릉|신림|건대|IN THE MOOD Sillim/i.test(name)
        || /^(경성홀|해피홀|스윙타임|사보이볼룸|소셜클럽|인더무드신림)$/.test(toMapSafeVenueName(name))) return '서울';
    return '기타';
}

export function socialWeek(today: string, offset: number) {
    const monday = new Date(today + 'T00:00:00Z');
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7 + offset * 7);
    return weekdays.map((_, i) => new Date(monday.getTime() + i * 86400000).toISOString().slice(0, 10));
}

export function weeklyRows(events: Event[], dates: string[], region: string) {
    const venues = new Map<string, Event[][]>();
    const eventVenues = new Set<string>();
    for (const e of events) {
        if (e.scope === 'overseas') continue;
        const social = isCalendarSocialLikeEvent(e);
        if (!social && (isCalendarClassLikeCategory(e.category)
            || (e.activity_type || e.category) !== 'event')) continue;
        const days = dates.map(date => isEventShownOnCalendarDate(e, date));
        if (!days.some(Boolean) || (region !== '전국' && socialArea(e) !== region)) continue;
        const raw = place(e).replace(/^(신촌|사당)\s+(?=경성홀|사보이)/, '');
        const name = toMapSafeVenueName(raw) || raw;
        if (!social) eventVenues.add(name);
        const cells = venues.get(name) ?? dates.map((): Event[] => []);
        days.forEach((show, i) => { if (show) cells[i].push(e); });
        venues.set(name, cells);
    }
    return Array.from(venues.entries()).sort(([a], [b]) => Number(eventVenues.has(b)) - Number(eventVenues.has(a)));
}

function stateOf(e: Event) {
    if (!isCalendarSocialLikeEvent(e)) return { tone: 'bill-event', text: '행사 · ' + e.title, symbol: '행사' };
    const label = getCalendarSocialDisplayText(e);
    if (label === '휴무') return { tone: 'closed', text: '쉼', symbol: '쉼' };
    if (label === '정규 요일') return { tone: 'guide', text: '정규 요일 · 운영 미확인', symbol: '?' };
    return { tone: 'notice', text: label === '소셜' ? '행사 공지' : label, symbol: '●' };
}

type Selection = { date: string; title: string; items: Event[]; shareUrl?: string };
type Props = { hasFavorites?: boolean; todayOrder?: string[]; events: Event[]; scope: string; onEventClick: (event: Event) => void };

function SocialDetails({ selection, close, open }: {
    selection: Selection; close: () => void; open: Props['onEventClick'];
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const [copied, setCopied] = useState(false);
    const shareDay = async () => {
        const url = selection.shareUrl;
        if (!url) return;
        const title = selection.date + ' ' + selection.title;
        if (navigator.share) {
            try {
                await navigator.share({ title, text: title, url });
                return;
            } catch (error) {
                if ((error as Error).name === 'AbortError') return;
            }
        }
        try {
            if (!navigator.clipboard?.writeText) {
                window.prompt('일정 링크를 복사해 주세요.', url);
                return;
            }
            await copyToClipboard(url);
            setCopied(true);
        } catch {
            window.prompt('일정 링크를 복사해 주세요.', url);
        }
    };
    useLayoutEffect(() => {
        const dialog = ref.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);
    return createPortal(<dialog className="bill-dialog" ref={ref} onCancel={close}
        onClick={e => { if (e.target === e.currentTarget) close(); }} aria-label={selection.title}>
        <div>
            <div className="bill-line"><strong>{selection.date.slice(5).replace('-', '.')} · {selection.title}</strong>
                {selection.shareUrl && <button type="button" aria-live="polite" onClick={shareDay}>
                    {copied ? '복사됨' : '공유'}
                </button>}
                <button type="button" onClick={close} aria-label="닫기"><i className="ri-close-line" /></button></div>
            {!selection.items.length && <p>등록된 일정이 없어요. 휴무는 확인되지 않았어요.</p>}
            {selection.items.map(e => {
                const status = isCalendarSocialLikeEvent(e) ? stateOf(e) : null;
                const { originalUrl, officialUrl } = status ? getCalendarSocialSourceInfo(e) : { originalUrl: null, officialUrl: null };
                return <details className="bill-detail" key={e.id} open={selection.items.length === 1}>
                    <summary>
                        <span>{place(e)}</span>
                        {status && <strong className={status.tone}>{status.text}</strong>}
                        {!status && (e.activity_type || e.category) === 'event' && <strong className="bill-event">행사</strong>}
                        <i className="ri-arrow-down-s-line" aria-hidden="true" />
                        <small>{e.title}</small>
                    </summary>
                    {status?.tone === 'guide' && <p>정규 요일만 등록되어 있어요. 방문 전 공식 공지를 확인하세요.</p>}
                    {status?.tone === 'closed' && <p>해당 소셜 회차의 휴무입니다. 같은 장소의 다른 일정은 별도로 확인하세요.</p>}
                    <div className="bill-links">
                        <button type="button" onClick={() => {
                            // Release the native modal and return focus to the day before opening the detail portal.
                            ref.current?.close();
                            close();
                            open(e);
                        }}>상세 보기</button>
                        {originalUrl && <a draggable={false} target="_blank" rel="noopener noreferrer" href={originalUrl}>원문 ↗</a>}
                        {officialUrl && <a draggable={false} target="_blank" rel="noopener noreferrer" href={officialUrl}>공식 공지 ↗</a>}
                    </div>
                </details>;
            })}
        </div>
    </dialog>, document.body);
}

export function WeeklySocialBoard({ events, scope, onEventClick, hasFavorites, todayOrder = [] }: Props) {
    const today = getCalendarTodayDateKey();
    const location = useLocation();
    const navigate = useNavigate();
    const params = new URLSearchParams(location.search);
    const requestedRegion = params.get('region');
    const region = regions.find(r => regionCodes[r] === requestedRegion || r === requestedRegion) ?? '서울';
    const requestedDate = params.get('date') ?? '';
    // Week boundaries are Monday in Korea. Keep malformed and out-of-range URLs out of socialWeek.
    const offset = useMemo(() => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) return 0;
        const week = Math.floor((Date.parse(requestedDate) - Date.parse(socialWeek(today, 0)[0])) / (7 * 86400000));
        return week >= firstWeek && week <= lastWeek && socialWeek(today, week).includes(requestedDate) ? week : 0;
    }, [today, requestedDate]);
    const [selection, setSelection] = useState<Selection | null>(null);
    const [page, setPage] = useState(0);
    const [limit, setLimit] = useState(8);
    const table = useRef<HTMLDivElement>(null);
    const dates = useMemo(() => socialWeek(today, offset), [today, offset]);
    const selected = dates.includes(requestedDate) ? requestedDate : today;
    const rows = useMemo(() => weeklyRows(events, dates, region), [events, dates, region]);
    useLayoutEffect(() => {
        const node = table.current;
        if (!node || typeof ResizeObserver !== 'function') return;
        const observer = new ResizeObserver(([entry]) => {
            const { height, width } = entry.contentRect;
            const header = parseFloat(getComputedStyle(node).gridTemplateRows) || 34;
            const row = width >= 420 ? 38 : 26;
            setLimit(Math.max(2, Math.min(12, Math.floor((height - header) / row))));
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    const pages = Math.max(1, Math.ceil(rows.length / limit));
    const current = Math.min(page, pages - 1);
    const day = dates.indexOf(selected);
    const showDay = params.get('social') === 'day' && requestedDate === selected &&
        (requestedRegion === region || requestedRegion === regionCodes[region]);
    const updateBoard = (area: Region, date: string, show = false, replace = false) => {
        const next = new URLSearchParams(params);
        next.set('region', regionCodes[area]);
        next.set('date', date);
        if (show) next.set('social', 'day');
        else next.delete('social');
        if (next.toString() !== params.toString()) {
            navigate({ search: next.toString(), hash: location.hash }, {
                replace, state: location.state, preventScrollReset: true,
            });
        }
        if (region !== area || date !== selected) setPage(0);
    };
    const changeWeek = (to: number) => updateBoard(region, socialWeek(today, to)[day]);

    let details = selection;
    if (showDay) {
        const link = new URL('/', window.location.origin);
        link.search = new URLSearchParams({ dance: scope, date: selected, region: regionCodes[region], social: 'day' }).toString();
        details = {
            date: selected,
            title: weekdays[day] + '요일 소셜·행사 · ' + region,
            items: rows.flatMap(([, cells]) => cells[day]),
            shareUrl: link.href,
        };
    }
    const close = () => {
        if (showDay) updateBoard(region, selected, false, true);
        setSelection(null);
    };
    return <div className="bill-board">
        <nav className="bill-regions" aria-label="소셜·행사 지역">
            {regions.map(r => <button key={r} type="button" aria-pressed={region === r}
                onClick={() => updateBoard(r, selected)}>{r}</button>)}
        </nav>
        <div className="bill-line bill-week">
            <button aria-label="이전 주" disabled={offset <= firstWeek} onClick={() => changeWeek(offset - 1)}><i className="ri-arrow-left-s-line" /></button>
            <strong>{selected.slice(5).replace('-', '.')} {weekdays[day]}요일</strong>
            <button aria-label="다음 주" disabled={offset >= lastWeek} onClick={() => changeWeek(offset + 1)}><i className="ri-arrow-right-s-line" /></button>
            <button onClick={() => { updateBoard(region, today); setPage(0);
                const order = new Map(todayOrder.map((id, index) => [id, index]));
                const items = events.filter(e => isEventShownOnCalendarDate(e, today))
                    .sort((a, b) => (order.get(String(a.id)) ?? Infinity) - (order.get(String(b.id)) ?? Infinity));
                setSelection({ date: today, title: '오늘 일정', items });
            }}>오늘</button>
            {hasFavorites && <Link className="bill-favorites" draggable={false} aria-label="내 즐겨찾기"
                to={'/?view=favorites&dance=' + scope}><i className="ri-heart-3-fill" /></Link>}
            <Link draggable={false} to={'/calendar?view=calendar&scrollToToday=true&dance=' + scope}><i className="ri-calendar-line" /> 캘린더</Link>
        </div>
        <div className="bill-line bill-legend">
            {pages > 1 ? <button aria-label="다음 장소 보기" onClick={() => setPage((current + 1) % pages)}>장소 {current + 1}/{pages} ›</button>
                : <strong>주간 소셜·행사</strong>}
            <small><b className="notice">● 공지</b><b className="guide">? 미확인</b><b className="closed">쉼</b>빈칸 미등록</small>
        </div>
        <div ref={table} className="bill-grid">
            <strong>장소</strong>
            {dates.map((date, i) => <button key={date} type="button" className="bill-day" aria-pressed={date === selected}
                onClick={() => updateBoard(region, date, true)}>
                {weekdays[i]}<b>{date.slice(8)}</b></button>)}
            {!rows.length && <div className="bill-empty">이 주에 등록된 {region} 소셜·행사가 없어요.<br />휴무 여부는 확인되지 않았어요.
                {region !== '전국' && <button onClick={() => updateBoard('전국', selected)}>전국 보기</button>}</div>}
            {rows.slice(current * limit, (current + 1) * limit).map(([venue, cells]) => {
                const titles = [...new Set(cells.flat().filter(e => !isCalendarSocialLikeEvent(e)).map(e => e.title))].join(' · ');
                return <React.Fragment key={venue}>
                    <strong title={titles ? venue + ' · ' + titles : venue} className={titles ? 'bill-venue-event' : undefined}>
                        {venue}{titles && <small className="bill-event">{titles}</small>}
                    </strong>
                    {cells.map((items, i) => {
                        const state = items.length === 1 ? stateOf(items[0]) : null;
                        const hasEvent = !state && items.some(item => !isCalendarSocialLikeEvent(item));
                        const text = state?.text || (items.length ? items.length + '건 · ' + items.map(item => stateOf(item).text).join(', ') : '미등록');
                        const thumbnail = (state?.tone === 'notice' || state?.tone === 'bill-event') ? getLightweightEventImage(items[0]) : undefined;
                        const dj = state?.text.startsWith('DJ ') ? state.text.slice(3) : '';
                        return <button type="button" disabled={!items.length} key={dates[i]}
                            className={(state?.tone ?? (hasEvent ? 'bill-event' : '')) + (selected === dates[i] ? ' selected' : '')}
                            aria-label={venue + ' ' + weekdays[i] + '요일 ' + text}
                            title={items.length ? text : undefined}
                            onClick={() => {
                                updateBoard(region, dates[i]);
                                if (items.length === 1) onEventClick(items[0]);
                                else setSelection({ date: dates[i], title: venue, items });
                            }}>
                            {thumbnail && <img key={thumbnail} alt="" draggable={false} decoding="async" src={thumbnail}
                                onError={event => { event.currentTarget.hidden = true; }} />}
                            <span className="bill-mark">{hasEvent && <>행사<br /></>}{state?.symbol ?? (items.length ? items.length + '건' : '')}</span>
                            {dj && dj.length <= 4 && <span className="bill-dj">{dj}</span>}
                        </button>;
                    })}
                </React.Fragment>;
            })}
        </div>
        {details && <SocialDetails selection={details} close={close} open={onEventClick} />}
    </div>;
}
