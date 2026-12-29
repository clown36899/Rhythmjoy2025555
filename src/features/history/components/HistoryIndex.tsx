import { useLayoutEffect, useRef, useState } from 'react';
import { useReportPage } from '../../../components/useReportPage';
import type { HistoryRFNode } from '../types';
import { isHistoryContainer, nodeThumbnail, openHistoryNode } from '../utils/openNode';

export function HistoryIndex({ nodes, query, root }: {
    nodes: HistoryRFNode[];
    query: string;
    root: string | null;
}) {
    const grid = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState(1);
    // Search also returns neighbours for graph context. List only matching titles.
    const entries = nodes.filter(({ type, data }) => type === 'historyNode' && data.category !== 'arrow' &&
        (!query || data.title?.toLowerCase().includes(query.toLowerCase())));
    const { start, end, controls } = useReportPage(entries.length, size, '자료 목록', JSON.stringify([root, query]));

    useLayoutEffect(() => {
        const element = grid.current!;
        const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => {
            const columns = Math.min(4, Math.max(1, Math.floor((width + 8) / 324)));
            const rows = Math.max(1, Math.floor((height + 8) / 82));
            element.style.gridTemplateColumns = 'repeat(' + columns + ', minmax(0, 1fr))';
            element.style.gridTemplateRows = 'repeat(' + rows + ', minmax(0, 1fr))';
            setSize(columns * rows);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    return (
        <section className="history-index" aria-label="자료 목록">
            <div className="history-index-grid" ref={grid}>
                {entries.slice(start, end).map(({ id, data }) => {
                    const thumbnail = data.image_url || nodeThumbnail(data);
                    const video = data.linked_video_id || data.youtube_url;
                    const icon = video ? 'movie' : data.category === 'person' ? 'user' :
                        isHistoryContainer(data) ? 'folder' : 'article';
                    return <button key={id} type="button" className="history-index-entry" onClick={() => openHistoryNode(data)} title={data.title}>
                        <span className="history-index-thumb">
                            <i aria-hidden="true" className={'ri-' + icon + '-line'} />
                            {thumbnail && <img alt="" draggable={false} src={thumbnail} onError={event => { event.currentTarget.hidden = true; }} />}
                        </span>
                        <span className="history-index-label">
                            {data.year && <small>{data.year}년</small>}
                            <strong>{data.title}</strong>
                        </span>
                        <i aria-hidden="true" className="ri-arrow-right-s-line" />
                    </button>;
                })}
            </div>
            {!entries.length && <p role="status">{query ? '검색 결과가 없습니다.' : '등록된 자료가 없습니다.'}</p>}
            <footer><span aria-live="polite">{entries.length}개 자료</span>{controls}</footer>
        </section>
    );
}
