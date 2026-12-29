import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HistoryIndex } from './HistoryIndex';
import type { HistoryNodeData, HistoryRFNode } from '../types';
import { openHistoryNode } from '../utils/openNode';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

const entry = (id: number, data: Partial<HistoryNodeData> = {}): HistoryRFNode => ({
    id: String(id),
    type: 'historyNode',
    position: { x: 0, y: 0 },
    data: { id, title: '자료 ' + id, node_behavior: 'LEAF', ...data },
});

describe('library index', () => {
    it('keeps each page reachable and filters related neighbours from search results', () => {
        vi.stubGlobal('ResizeObserver', class {
            constructor(private callback: ResizeObserverCallback) {}
            observe() {
                this.callback([{ contentRect: { width: 380, height: 160 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
            }
            disconnect() {}
        });
        const onViewDetail = vi.fn();
        const nodes = [entry(1, { title: 'Swing', image_url: '/one.webp', onViewDetail }), entry(2), entry(3)];
        const { rerender, container } = render(<HistoryIndex nodes={nodes} query="" root={null} />);
        expect(container.querySelector('img')?.draggable).toBe(false);
        fireEvent.click(screen.getByRole('button', { name: '자료 목록 다음' }));
        expect(screen.getByText('자료 3')).toBeTruthy();
        rerender(<HistoryIndex nodes={nodes} query="swing" root={null} />);
        expect(screen.queryByText('자료 2')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Swing' }));
        expect(onViewDetail).toHaveBeenCalledWith(nodes[0].data);
        rerender(<HistoryIndex nodes={[]} query="none" root={null} />);
        expect(screen.getByRole('status').textContent).toContain('검색 결과가 없습니다');
    });

    it('opens a linked resource before a container and navigates unlinked portals', () => {
        const onPreviewLinkedResource = vi.fn();
        const onNavigate = vi.fn();
        const { data } = entry(1, { node_behavior: 'PORTAL', onNavigate, onPreviewLinkedResource });
        openHistoryNode({ ...data, linked_document_id: 'article' });
        expect(onPreviewLinkedResource).toHaveBeenCalledWith('article', 'document', data.title, expect.objectContaining({ id: data.id }));
        expect(onNavigate).not.toHaveBeenCalled();
        openHistoryNode(data);
        expect(onNavigate).toHaveBeenCalledWith('1', data.title);
    });
});
