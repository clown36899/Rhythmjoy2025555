import { useEffect, useState } from 'react';
import './ReportControls.css';

// Page a list already in memory. Data fetching and server detail cursors stay with the caller.
export function useReportPage(total: number, size: number, label: string, resetKey = '') {
    const [index, setIndex] = useState(0);
    useEffect(() => { setIndex(0); }, [resetKey]);
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.min(index, pages - 1);
    const start = page * size;
    const end = Math.min(start + size, total);
    const controls = pages > 1 && <nav className="report-pages" aria-label={label}>
        <button type="button" disabled={!page} aria-label={label + ' 이전'} onClick={() => setIndex(page - 1)}>‹</button>
        <select aria-label={label + ' 페이지'} value={page} onChange={e => setIndex(Number(e.target.value))}>
            {Array.from({ length: pages }, (_, i) =>
                <option key={i} value={i}>{i + 1} / {pages}</option>)}
        </select>
        <button type="button" disabled={page + 1 >= pages} aria-label={label + ' 다음'} onClick={() => setIndex(page + 1)}>›</button>
    </nav>;
    return { start, end, controls };
}
