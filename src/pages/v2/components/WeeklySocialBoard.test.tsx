import { fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { getCalendarTodayDateKey } from '../../../utils/calendarEventVisibility';
import type { Event } from '../utils/eventListUtils';
import { WeeklySocialBoard, socialWeek, weeklyRows } from './WeeklySocialBoard';

describe('weekly social board', () => {
    const venue = { category: 'social', venue_name: '해피홀', address: '서울 마포구', title: '정기 소셜' };

    it('restores a specific weekly social from a shared home URL and keeps the chosen weekday', () => {
        const dates = socialWeek(getCalendarTodayDateKey(), 2);
        const records = [
            { ...venue, id: 1, date: dates[4] },
            { ...venue, id: 2, date: dates[4], venue_name: '스윙243', address: '부산광역시' },
        ] as Event[];
        const { getByRole, getByLabelText, queryByLabelText } = render(
            <MemoryRouter initialEntries={['/?dance=swing&region=busan&date=' + dates[4]]}>
                <WeeklySocialBoard events={records} scope="swing" onEventClick={vi.fn()} />
            </MemoryRouter>,
        );
        expect(getByRole('button', { name: '부산', pressed: true })).toBeVisible();
        expect(getByRole('button', { pressed: true, name: /금/ })).toHaveTextContent(dates[4].slice(8));
        expect(getByLabelText(/스윙243 금요일/)).toBeEnabled();
        expect(queryByLabelText(/해피홀 금요일/)).toBeNull();
        fireEvent.click(getByLabelText('이전 주'));
        expect(getByRole('button', { pressed: true, name: /금/ }))
            .toHaveTextContent(socialWeek(getCalendarTodayDateKey(), 1)[4].slice(8));
    });

    it('falls back to Seoul today for invalid region and date links, including normalized calendar overflow', () => {
        const today = getCalendarTodayDateKey();
        for (const date of ['not-a-date', today.slice(0, 4) + '-02-31', socialWeek(today, 13)[0], socialWeek(today, -9)[0]]) {
            const { getByRole, queryByRole, unmount } = render(
                <MemoryRouter initialEntries={['/?region=unknown&social=day&date=' + date]}>
                    <WeeklySocialBoard events={[]} scope="swing" onEventClick={vi.fn()} />
                </MemoryRouter>,
            );
            expect(getByRole('button', { name: '서울', pressed: true })).toBeVisible();
            expect(getByRole('button', { name: /[월화수목금토일]\s*\d{2}/, pressed: true })).toHaveTextContent(today.slice(8));
            expect(queryByRole('dialog')).toBeNull();
            unmount();
        }
    });

    it('keeps separate occurrences and gaps across a year boundary, using the venue address first', () => {
        const dates = socialWeek('2027-01-03', 0);
        expect(dates[0]).toBe('2026-12-28');
        expect(dates[6]).toBe('2027-01-03');
        const records = [
            { ...venue, id: 1, event_dates: [dates[0], dates[2]], start_date: dates[0], end_date: dates[2] },
            { ...venue, id: 2, date: dates[0] },
            { ...venue, id: 3, date: dates[0], address: '부산광역시' },
            { ...venue, id: 4, date: dates[1], category: 'class' },
            { ...venue, id: 5, date: dates[1], scope: 'overseas' },
        ] as Event[];
        const [[, cells]] = weeklyRows(records, dates, '서울');
        expect(cells.map(day => day.map(e => e.id))).toEqual([[1, 2], [], [1], [], [], [], []]);
        expect(weeklyRows(records, dates, '부산')[0][1][0]).toEqual([records[2]]);
        expect(weeklyRows(records, dates, '전국')[0][1][0]).toHaveLength(3);
    });

    it('opens the same event on both days next week and keeps a concurrent social in the venue list', () => {
        const dates = socialWeek(getCalendarTodayDateKey(), 1);
        const festival = { ...venue, id: 'festival', venue_name: '빅애플', category: 'event', title: '댄스 대회',
            image_micro: '/dance.webp', start_date: dates[4], end_date: dates[5], event_dates: dates.slice(4, 6) } as Event;
        const social = { ...venue, venue_name: festival.venue_name, id: 6, date: dates[5] } as Event;
        expect(weeklyRows([{ ...social, venue_name: '해피홀' }, festival, social], dates, '서울')[0][1][5]).toEqual([festival, social]);
        const open = vi.fn();
        const { getByLabelText, getByText } = render(<MemoryRouter>
            <WeeklySocialBoard events={[festival]} scope="swing" onEventClick={open} />
        </MemoryRouter>);
        fireEvent.click(getByLabelText('다음 주'));
        expect(getByText('댄스 대회')).toBeVisible();
        for (const day of ['금', '토']) {
            const cell = getByLabelText('빅애플 ' + day + '요일 행사 · 댄스 대회');
            expect(cell).toHaveTextContent('행사');
            expect(cell.querySelector('img')).toHaveAttribute('draggable', 'false');
            fireEvent.click(cell);
        }
        expect(open.mock.calls).toEqual([[festival], [festival]]);
    });

    it('renders every venue in one scroll region and resets it only on week or region changes', () => {
        const date = socialWeek(getCalendarTodayDateKey(), 0)[2];
        const records = Array.from({ length: 18 }, (_, i) =>
            ({ ...venue, id: i + 1, venue_name: '댄스홀 ' + (i + 1), date })) as Event[];
        const open = vi.fn();
        const { getByRole, getByLabelText } = render(<MemoryRouter>
            <WeeklySocialBoard events={records} scope="swing" onEventClick={open} />
        </MemoryRouter>);
        const grid = getByRole('region', { name: '주간 소셜·행사' });
        expect(grid.querySelectorAll('strong[title]')).toHaveLength(18);
        grid.scrollTop = 120;
        fireEvent.click(getByLabelText(/댄스홀 18 수요일/));
        expect(open).toHaveBeenCalledWith(records[17]);
        expect(grid.scrollTop).toBe(120);
        fireEvent.click(getByRole('button', { name: '전국' }));
        expect(grid.scrollTop).toBe(0);
        grid.scrollTop = 80;
        fireEvent.click(getByLabelText('다음 주'));
        expect(grid.scrollTop).toBe(0);
    });

    it('only marks confirmed closures as 쉼, keeping empty dates and regular days distinct', () => {
        const dates = socialWeek(getCalendarTodayDateKey(), 0);
        const records = [
            { ...venue, id: 'regular-social:neo:' + dates[0], date: dates[0] },
            { ...venue, id: 2, date: dates[1], genre: '휴무' },
            { ...venue, id: 3, date: dates[2], image_micro: '/poster-small.webp', dj_name: '후안' },
        ] as Event[];
        const open = vi.fn();
        const { getByLabelText, getByRole } = render(<MemoryRouter>
            <WeeklySocialBoard events={records} scope="swing" hasFavorites onEventClick={open} />
        </MemoryRouter>);
        expect(getByRole('link', { name: '내 즐겨찾기' })).toHaveAttribute('href', '/?view=favorites&dance=swing');
        expect(getByLabelText(/해피홀 월요일/)).toHaveTextContent('?');
        expect(getByLabelText(/해피홀 화요일/)).toHaveTextContent('쉼');
        const notice = getByLabelText(/해피홀 수요일 DJ 후안/);
        expect(notice).toHaveTextContent('후안');
        const poster = notice.querySelector('img')!;
        expect(poster).toHaveAttribute('draggable', 'false');
        fireEvent.error(poster);
        expect(poster).not.toBeVisible();
        expect(notice).toHaveTextContent('●');
        expect(getByLabelText(/해피홀 목요일 미등록/)).toBeDisabled();
        for (const day of ['월', '화', '수', '목']) {
            fireEvent.click(getByLabelText(new RegExp('해피홀 ' + day + '요일')));
        }
        expect(open.mock.calls.map(([event]) => event)).toEqual(records);
    });
});
