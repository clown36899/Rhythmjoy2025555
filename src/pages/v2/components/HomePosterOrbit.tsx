import React, { useLayoutEffect, useRef } from 'react';
import type { Event } from '../utils/eventListUtils';

type Props = {
    events: Event[];
    active: number;
    select: (index: number) => void;
    open: (event: Event) => void;
    image: (event: Event, index: number) => string;
    date: (event: Event) => string;
    description: (index: number) => string;
    failed: (url: string) => void;
};

// Only layout lives here. The banner owns ordering, the active index, gestures and playback.
export function HomePosterOrbit({ events, active, select, open, image, date, description, failed }: Props) {
    const stage = useRef<HTMLDivElement>(null);
    const phase = useRef(active);
    const count = events.length;

    useLayoutEffect(() => {
        const el = stage.current;
        if (!el || !count) return;
        const cards = Array.from(el.querySelectorAll<HTMLButtonElement>('button'));
        const slots = Math.min(count, 9);
        const relative = (value: number) => value - Math.round(value / count) * count;
        const start = phase.current;
        const distance = relative(active - start);
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const duration = 540 + Math.abs(distance) * 125;
        let frame = 0;
        let width = el.clientWidth;
        let height = el.clientHeight;

        const position = () => {
            if (!width || !height) return;
            const front = Math.min(height * (slots <= 3 ? 0.68 : 0.62), width * 0.45);
            const rear = front * 0.47;
            const radius = (width - front * 0.79) / 2 - 5;
            const top = rear / 2 + 4;
            const bottom = height - front / 2 - 4;
            cards.forEach((card, i) => {
                const step = relative(i - phase.current);
                // Cross-fade at the far side, keeping all ads in the rotation.
                const opacity = count <= slots ? 1 : Math.max(0, Math.min(1, 5 - Math.abs(step)));
                card.hidden = !opacity;
                if (!opacity) return;
                const angle = step * 2 * Math.PI / slots;
                const depth = (1 + Math.cos(angle)) / 2;
                const side = Math.sin(angle);
                // Space the back row above the adjacent cards on shallow mobile stages.
                const x = width / 2 + radius * side * (0.905 + 0.175 * depth);
                const y = count === 1 ? height / 2 : top + (bottom - top) * depth ** 1.48;
                const h = count === 1 ? Math.min(height - 6, width * 0.8) : rear + (front - rear) * depth ** 2.4;
                const img = card.querySelector('img');
                const ratio = img?.naturalHeight ? Math.min(1.2, img.naturalWidth / img.naturalHeight) : 0.78;
                const w = Math.min(h * ratio, 2 * Math.min(x, width - x) - 6);
                Object.assign(card.style, {
                    opacity, width: w + 'px', height: h + 'px', zIndex: Math.round(depth * 100) + 1,
                    transform: 'translate3d(' + (x - w / 2) + 'px,' + (y - h / 2) + 'px,0) perspective(650px) rotateY(' + (-side * 18) + 'deg) rotateZ(' + (side * 3) + 'deg)',
                    filter: 'brightness(' + (0.81 + 0.19 * depth) + ')',
                });
            });
        };
        const resize = () => {
            width = el.clientWidth;
            height = el.clientHeight;
            position();
        };
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
        observer?.observe(el);
        el.addEventListener('load', position, true);
        el.addEventListener('error', position, true);
        const begin = performance.now();
        const tick = (now: number) => {
            const t = !distance || reduced ? 1 : Math.min(1, Math.max(0, (now - begin) / duration));
            phase.current = t === 1 ? active : start + distance * t * t * (3 - 2 * t);
            position();
            if (t < 1) frame = requestAnimationFrame(tick);
        };
        tick(begin);
        return () => {
            cancelAnimationFrame(frame);
            observer?.disconnect();
            el.removeEventListener('load', position, true);
            el.removeEventListener('error', position, true);
        };
    }, [count, active]);

    const current = events[active];
    const navigateCards = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (count < 2 || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const next = (active + (event.key === 'ArrowRight' ? 1 : -1) + count) % count;
        select(next);
        stage.current?.querySelectorAll('button')[next]?.focus({ preventScroll: true });
    };
    return <>
        <div className="bill-orbit" ref={stage} role="group" aria-label="홍보 포스터" onKeyDown={navigateCards}>
            {events.map((event, i) => {
                const src = image(event, i);
                return <button type="button" key={event.id} draggable={false}
                    aria-current={i === active} tabIndex={i === active ? 0 : -1}
                    aria-label={event.title + (i === active ? ' 상세 보기' : ' 앞으로 가져오기')}
                    onClick={() => i === active ? open(event) : select(i)}>
                    {src ? <img alt={event.title} draggable={false} decoding="async"
                        src={src} onError={() => failed(src)} /> :
                        <span className="bill-text"><b>{event.title}</b><small>{date(event)} · {event.location}</small>
                            <small>{description(i)}</small></span>}
                </button>;
            })}
        </div>
        {current && <button className="bill-poster-title" type="button" onClick={() => open(current)}>
            <b>{date(current)}</b><span>{current.title}</span><i className="ri-arrow-right-up-line" />
        </button>}
    </>;
}
