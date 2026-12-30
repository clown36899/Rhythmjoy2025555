import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StandardPostList from './StandardPostList';

afterEach(() => cleanup());

describe('StandardPostList free-board heading', () => {
    it('shows NEW for an unread private post visible to an administrator and removes it after reading', () => {
        const post = { id: 'private-post', title: '비공개 문의', content: '', category: 'free', is_hidden: true,
            user_id: 'other-member', author_name: '회원', created_at: new Date().toISOString(), views: 0 } as any;
        const props = { posts: [post], onPostClick: vi.fn(), category: 'free', isAdmin: true };
        const { container, rerender } = render(<StandardPostList {...props} unreadPostIds={new Set(['private-post'])} />);
        expect(container.querySelectorAll('[aria-label="아직 읽지 않은 새 글"]')).toHaveLength(2);
        expect(container.querySelectorAll('button.free-board-open')).toHaveLength(2);
        rerender(<StandardPostList {...props} isAdmin={false} currentUserId="visitor" />);
        expect(container.querySelector('button.free-board-open')).toBeNull();
        rerender(<StandardPostList {...props} isAdmin={false} currentUserId="other-member" />);
        expect(container.querySelectorAll('button.free-board-open')).toHaveLength(2);
        rerender(<StandardPostList {...props} unreadPostIds={new Set()} />);
        expect(container.querySelector('[aria-label="아직 읽지 않은 새 글"]')).toBeNull();
    });

    it('keeps the prefix separate from the clickable mobile title', () => {
        const { container } = render(
            <StandardPostList
                posts={[{
                    id: 'post-1',
                    title: '경성홀 입장료변경안내',
                    content: '',
                    author_name: '관리자',
                    author_nickname: '관리자',
                    user_id: 'admin-1',
                    views: 1,
                    is_notice: false,
                    prefix_id: 'prefix-news',
                    prefix: {
                        id: 'prefix-news',
                        name: '뉴스',
                        color: '#22c55e',
                        admin_only: false,
                    },
                    created_at: '2026-08-13T01:21:00.000Z',
                    updated_at: '2026-08-13T01:21:00.000Z',
                    category: 'free',
                    image_thumbnail: null,
                    is_hidden: false,
                    comment_count: 3,
                    likes: 0,
                    favorites: 0,
                    dislikes: 0,
                    display_order: 0,
                } as any]}
                onPostClick={vi.fn()}
                category="free"
                isAdmin={true}
                unreadCommentCounts={{ 'post-1': 2 }}
            />,
        );

        const desktopMain = container.querySelector('.free-board-main');
        expect(desktopMain?.children[0]).toHaveClass('free-board-badge-row');
        expect(desktopMain?.children[0]).toHaveTextContent('뉴스');
        expect(desktopMain?.children[1]).toHaveClass('free-board-title-line');

        const mobileMain = container.querySelector('.free-board-mobile-main');
        expect(mobileMain?.children[0]).toHaveClass('free-board-mobile-badge-row');
        expect(mobileMain?.children[0]).toHaveTextContent('뉴스');
        expect(mobileMain?.children[1]).toHaveClass('free-board-mobile-title-line');
        expect(mobileMain?.children[1]).toHaveTextContent('경성홀 입장료변경안내');
        expect(mobileMain?.querySelector('.free-board-mobile-title-line .free-board-prefix')).toBeNull();
        expect(mobileMain?.querySelector('[aria-label="조회 1"]')).toHaveTextContent('1');
        expect(mobileMain?.querySelector('[aria-label="댓글 3"]')).toHaveTextContent('3+2');
        expect(container.querySelectorAll('[aria-label="새 댓글 2개"]')).toHaveLength(2);
        expect(container.querySelector('.free-board-stats [aria-label="새 댓글 2개"]')).toHaveAttribute('draggable', 'false');
        expect(container.querySelector('.free-board-title-line .free-board-new-badge')).toBeNull();
        expect(container.querySelector('.free-board-prefix-cell')).toBeNull();
        expect(container.querySelector('.free-board-thumb img[draggable="true"]')).toBeNull();
    });

    it('masks a raw anonymous author for non-admin board views', () => {
        const post = {
            id: 'anonymous-post',
            title: '익명 게시글',
            content: '',
            author_name: '실명 작성자',
            author_nickname: '실제 닉네임',
            author_profile_image: 'https://example.com/profile.jpg',
            user_id: 'author-1',
            views: 0,
            created_at: '2026-08-21T00:00:00.000Z',
            category: 'free',
            is_anonymous: true,
            is_hidden: false,
        } as any;

        const { container } = render(
            <StandardPostList
                posts={[post]}
                onPostClick={vi.fn()}
                category="free"
                isAdmin={false}
                currentUserId="other-user"
            />,
        );

        expect(container).toHaveTextContent('익명');
        expect(container).not.toHaveTextContent('실제 닉네임');
        expect(container.querySelector('img[alt="author"]')).toBeNull();
    });

    it('keeps the stored anonymous author visible to administrators', () => {
        const post = {
            id: 'anonymous-post',
            title: '익명 게시글',
            author_name: '실명 작성자',
            author_nickname: '실제 닉네임',
            user_id: 'author-1',
            views: 0,
            created_at: '2026-08-21T00:00:00.000Z',
            category: 'free',
            is_anonymous: true,
            is_hidden: false,
        } as any;

        const { container } = render(
            <StandardPostList
                posts={[post]}
                onPostClick={vi.fn()}
                category="free"
                isAdmin={true}
            />,
        );

        expect(container).toHaveTextContent('실제 닉네임');
    });
});
