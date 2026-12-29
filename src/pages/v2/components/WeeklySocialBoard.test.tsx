import { fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { getCalendarTodayDateKey } from '../../../utils/calendarEventVisibility';
import type { Event } from '../utils/eventListUtils';
import { WeeklySocialBoard, socialWeek, weeklyRows } from './WeeklySocialBoard';

describe('weekly social board', () => {
    const venue = { category: 'social', venue_name: '해피홀', address: '서울 마포구', title: '정기 소셜' };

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
