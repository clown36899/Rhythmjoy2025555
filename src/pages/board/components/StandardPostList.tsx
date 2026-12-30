// import { useAuth } from '../../../contexts/AuthContext';
// import { getAvatarStyle } from '../../../utils/avatarUtils'; // Removed due to resolution issue
import type { StandardBoardPost } from '../../../types/board';
import { type BoardCategory } from './BoardTabBar';
import type { BoardPrefixId } from '../../../utils/boardPrefixId';
import { canShowBoardPostAuthorProfile, getBoardPostAuthorLabel } from '../../../utils/boardPostPrivacy';
import './BoardPostList.css'; // Keep just in case, though board.css covers most
import '../board.css'; // CRITICAL: Import main board styles for standard-view classes

// Helper function inlined to avoid import issues
const getAvatarStyle = (userId: string | number | undefined, name: string) => {
    // Determine seed for consistency
    const seed = userId ? String(userId) : name;

    const colors = [
        '#FF8A65', '#9575CD', '#4DB6AC', '#64B5F6', '#AED581',
        '#FFD54F', '#A1887F', '#90A4AE', '#f06292', '#ba68c8'
    ];

    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
        hash = seed.charCodeAt(i) + ((hash << 5) - hash);
    }

    const color = colors[Math.abs(hash) % colors.length];
    return { backgroundColor: color, color: 'var(--color-white)' };
};

interface StandardPostListProps {
    posts: StandardBoardPost[];
    onPostClick: (post: StandardBoardPost) => void;
    category: BoardCategory;
    likedPostIds?: Set<number | string>;
    onToggleLike?: (postId: number) => void;
    // Standard posts might not use dislikes heavily but let's keep it generally or omit if not needed.
    // BoardMainContainer has handleToggleDislike.
    dislikedPostIds?: Set<number | string>;
    onToggleDislike?: (postId: number) => void;
    favoritedPostIds?: Set<number | string>; // Added for favorites
    onToggleFavorite?: (postId: number) => void;
    isAdmin: boolean;
    currentUserId?: string | null;
    unreadPostIds?: Set<string>;
    unreadCommentCounts?: Record<string, number>;
    selectedPrefixId?: BoardPrefixId | null;
    onPrefixChange?: (prefixId: BoardPrefixId | null) => void;
}

export default function StandardPostList({
    posts,
    onPostClick,
    category,
    likedPostIds,
    favoritedPostIds,
    onToggleLike,
    onToggleFavorite,
    isAdmin,
    currentUserId,
    unreadPostIds,
    unreadCommentCounts,
}: StandardPostListProps) {

    const truncateText = (text: string, maxLength: number) => {
        if (!text) return '';
        return text.length > maxLength ? text.substring(0, maxLength) + '...' : text;
    };

    const notices = posts.filter(post => post.is_notice);
    const regularPosts = posts.filter(post => !post.is_notice);
    const isFreeBoard = category === 'free';

    const getPrefixLabel = (post: StandardBoardPost) => {
        if (post.is_notice) return '공지';
        return post.prefix?.name || '일반';
    };

    const getPrefixTone = (post: StandardBoardPost) => {
        const label = getPrefixLabel(post);
        if (post.is_notice) return 'slate';
        if (label.includes('건의') || label.includes('신청')) return 'amber';
        if (label.includes('질문')) return 'blue';
        if (label.includes('후기')) return 'violet';
        if (label.includes('정보')) return 'cyan';
        return 'green';
    };

    const isNewPost = (post: StandardBoardPost) => {
        const createdAt = new Date(post.created_at).getTime();
        if (!Number.isFinite(createdAt)) return false;
        const fourteenDays = 14 * 24 * 60 * 60 * 1000;
        return Date.now() - createdAt < fourteenDays;
    };

    const isSuggestionPost = (post: StandardBoardPost) => {
        const label = getPrefixLabel(post);
        return label.includes('건의') || label.includes('신청');
    };

    const renderNewBadge = (post: StandardBoardPost) => (
        isNewPost(post) && unreadPostIds?.has(String(post.id))
            ? <span className="free-board-new-badge" aria-label="아직 읽지 않은 새 글">NEW</span>
            : null
    );

    const canOpenPost = (post: StandardBoardPost) => (
        !post.is_hidden || isAdmin || Boolean(currentUserId && post.user_id === currentUserId)
    );

    const renderNewCommentsBadge = (post: StandardBoardPost) => {
        const count = unreadCommentCounts?.[String(post.id)] || 0;
        return count > 0 && canOpenPost(post)
            ? <span className="free-board-comment-new-badge" draggable={false} aria-label={`새 댓글 ${count}개`}>+{count}</span>
            : null;
    };

    const getAuthorLabel = (post: StandardBoardPost) => getBoardPostAuthorLabel(post, isAdmin);

    const formatDate = (value: string) => new Date(value).toLocaleDateString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });

    const renderFreeTitle = (post: StandardBoardPost) => (
        <h3>
            {canOpenPost(post) ? (
                <button type="button" className="free-board-open">{post.title}</button>
            ) : post.title}
        </h3>
    );

    const renderFreePrefix = (post: StandardBoardPost) => (
        <span className={`free-board-prefix free-board-prefix--${getPrefixTone(post)}`}>
            {getPrefixLabel(post)}
        </span>
    );

    const renderFreeThumbnail = (post: StandardBoardPost) => {
        const src = post.image_thumbnail;
        if (!src) return <span className="free-board-no-thumb" aria-hidden="true" />;

        return (
            <div className="free-board-thumb">
                <img src={src} alt="" loading="lazy" decoding="async" draggable={false} />
            </div>
        );
    };

    const renderFavoriteButton = (post: StandardBoardPost, className = 'free-board-stat-btn') => {
        if (!onToggleFavorite) return null;
        return (
            <button
                className={`${className} ${favoritedPostIds?.has(post.id) ? 'active' : ''}`}
                onClick={(e) => { e.stopPropagation(); onToggleFavorite(post.id); }}
                aria-pressed={Boolean(favoritedPostIds?.has(post.id))}
                aria-label={`즐겨찾기 ${post.favorites || 0}`}
                title="즐겨찾기"
                data-analytics-id="board_list_favorite"
                data-analytics-type="action"
                data-analytics-title="게시물 즐겨찾기"
                data-analytics-section="board_list_free"
            >
                <i className={favoritedPostIds?.has(post.id) ? "ri-star-fill" : "ri-star-line"}></i>
                {post.favorites || 0}
            </button>
        );
    };

    const renderLikeButton = (post: StandardBoardPost, className = 'free-board-stat-btn') => {
        if (!onToggleLike) return null;
        return (
            <button
                className={`${className} ${likedPostIds?.has(post.id) ? 'active' : ''}`}
                onClick={(e) => { e.stopPropagation(); onToggleLike(post.id); }}
                aria-pressed={Boolean(likedPostIds?.has(post.id))}
                aria-label={`좋아요 ${post.likes || 0}`}
                title="좋아요"
                data-analytics-id="board_list_like"
                data-analytics-type="action"
                data-analytics-title="게시물 좋아요"
                data-analytics-section="board_list_free"
            >
                <i className={likedPostIds?.has(post.id) ? "ri-heart-fill" : "ri-heart-line"}></i>
                {post.likes || 0}
            </button>
        );
    };

    const renderFreeDesktopPost = (post: StandardBoardPost) => (
        <article
            key={`desktop-${post.id}`}
            onClick={canOpenPost(post) ? () => onPostClick(post) : undefined}
            className={`free-board-row ${post.is_notice ? 'is-notice' : ''} ${isSuggestionPost(post) ? 'is-suggestion' : ''} ${post.is_hidden ? 'is-hidden is-locked' : ''} ${canOpenPost(post) ? '' : 'is-not-clickable'}`}
        >
            <div className="free-board-row-accent" />
            <div className="free-board-main">
                <div className="free-board-badge-row">
                    {renderFreePrefix(post)}
                </div>
                <div className="free-board-title-line">
                    {renderFreeTitle(post)}
                    {renderNewBadge(post)}
                </div>
                <div className="free-board-meta">
                    {post.is_hidden && (
                        <span className="board-hidden-badge">
                            <i className="ri-lock-line"></i> 비공개
                        </span>
                    )}
                    <span className="free-board-author">{getAuthorLabel(post)}</span>
                    <span className="free-board-date">{formatDate(post.created_at)}</span>
                </div>
            </div>
            <div className="free-board-stats">
                <span><i className="ri-eye-line"></i>{post.views || 0}</span>
                {renderFavoriteButton(post)}
                {renderLikeButton(post)}
                <span><i className="ri-chat-3-line"></i>{post.comment_count || 0}{renderNewCommentsBadge(post)}</span>
            </div>
            <div className="free-board-thumb-cell">
                {(!post.is_hidden || canOpenPost(post)) && renderFreeThumbnail(post)}
            </div>
        </article>
    );

    const renderFreeMobilePost = (post: StandardBoardPost) => (
        <article
            key={`mobile-${post.id}`}
            onClick={canOpenPost(post) ? () => onPostClick(post) : undefined}
            className={`free-board-mobile-row ${post.is_notice ? 'is-notice' : ''} ${isSuggestionPost(post) ? 'is-suggestion' : ''} ${post.is_hidden ? 'is-hidden is-locked' : ''} ${canOpenPost(post) ? '' : 'is-not-clickable'}`}
        >
            <div className="free-board-mobile-main">
                <div className="free-board-mobile-badge-row">
                    {renderFreePrefix(post)}
                </div>
                <div className="free-board-mobile-title-line">
                    {renderFreeTitle(post)}
                    {renderNewBadge(post)}
                </div>
                <div className="free-board-mobile-meta">
                    {post.is_hidden && (
                        <span className="board-hidden-badge">
                            <i className="ri-lock-line"></i> 비공개
                        </span>
                    )}
                    <span className="free-board-author">{getAuthorLabel(post)}</span>
                    <span className="free-board-date">{formatDate(post.created_at)}</span>
                    <span className="free-board-mobile-stat" aria-label={`조회 ${post.views || 0}`}>
                        <i className="ri-eye-line"></i>{post.views || 0}
                    </span>
                    <span className="free-board-mobile-stat" aria-label={`댓글 ${post.comment_count || 0}`}>
                        <i className="ri-chat-3-line"></i>{post.comment_count || 0}
                        {renderNewCommentsBadge(post)}
                    </span>
                </div>
            </div>
            {post.image_thumbnail && (!post.is_hidden || canOpenPost(post)) && renderFreeThumbnail(post)}
        </article>
    );

    const renderPost = (post: StandardBoardPost) => (
        <div
            key={post.id}
            onClick={() => onPostClick(post)}
            className={`board-post-card ${post.is_notice ? 'board-post-card-notice' : 'board-post-card-normal'}`}
            style={{ opacity: (isAdmin && post.is_hidden) ? 0.6 : 1 }}
        >
            <div className="board-post-top-row">
                {post.image_thumbnail && (
                    <div className="board-post-thumbnail">
                        <img src={post.image_thumbnail} alt="thumbnail" loading="lazy" decoding="async" draggable={false} />
                    </div>
                )}

                <div className="board-post-main-content">
                    <div className="board-post-header">
                        {post.is_notice && (
                            <span className="board-notice-badge manual-label-wrapper">
                                <span className="translated-part">Notice</span>
                                <span className="fixed-part ko" translate="no">공지</span>
                                <span className="fixed-part en" translate="no">Notice</span>
                            </span>
                        )}
                        {isAdmin && post.is_hidden && (
                            <span className="board-hidden-badge">
                                <i className="ri-eye-off-line"></i> 숨김
                            </span>
                        )}
                        {post.prefix && !post.is_notice && (
                            <span className="board-post-prefix manual-label-wrapper" style={{ color: post.prefix.color || '#fff' }}>
                                <span className="translated-part">{
                                    post.prefix.name === '잡담' ? 'Discussion' :
                                        post.prefix.name === '질문' ? 'Question' :
                                            post.prefix.name === '정보' ? 'Info' :
                                                post.prefix.name === '후기' ? 'Review' :
                                                    post.prefix.name === '건의/신청' ? 'Suggestion' :
                                                        post.prefix.name === '기타' ? 'Other' :
                                                            post.prefix.name
                                }</span>
                                <span className="fixed-part ko" translate="no">{post.prefix.name}</span>
                                <span className="fixed-part en" translate="no">{
                                    post.prefix.name === '잡담' ? 'Discussion' :
                                        post.prefix.name === '질문' ? 'Question' :
                                            post.prefix.name === '정보' ? 'Info' :
                                                post.prefix.name === '후기' ? 'Review' :
                                                    post.prefix.name === '건의/신청' ? 'Suggestion' :
                                                        post.prefix.name === '기타' ? 'Other' :
                                                            post.prefix.name
                                }</span>
                            </span>
                        )}
                        <h3 className={`board-post-title ${post.is_notice ? 'board-post-title-notice' : 'board-post-title-normal'}`}>
                            {post.title}
                        </h3>
                    </div>

                    {!post.is_notice && (
                        <p className="board-post-content">
                            {truncateText((post.content || '').replace(/<[^>]*>?/gm, ''), 100)}
                        </p>
                    )}
                </div>
            </div>

            <div className="board-post-meta">
                <div className="board-post-meta-left">
                    <div
                        className="board-post-author-avatar-container"
                        style={{
                            width: '16px', height: '16px', borderRadius: '50%', overflow: 'hidden',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', marginRight: '6px',
                            ...getAvatarStyle(post.user_id, getAuthorLabel(post))
                        }}
                    >
                        {post.author_profile_image && canShowBoardPostAuthorProfile(post, isAdmin) ? (
                            <img src={post.author_profile_image} alt="author" className="board-post-author-avatar" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover' }} referrerPolicy="no-referrer" loading="lazy" />
                        ) : (
                            <span style={{ fontSize: '10px', fontWeight: 'bold' }}>
                                {getAuthorLabel(post).charAt(0)}
                            </span>
                        )}
                    </div>
                    <span className="board-post-meta-nickname">
                        {getAuthorLabel(post)}
                    </span>
                    <span className="board-post-meta-separator">•</span>
                    <span className="board-post-meta-item">
                        {new Date(post.created_at).toLocaleDateString()}
                    </span>
                </div>

                <div className="board-post-meta-right">
                    <span className="board-post-meta-item">
                        <i className="ri-eye-line board-post-meta-icon"></i>
                        {post.views || 0}
                    </span>

                    {onToggleFavorite && (
                        <button
                            className={`board-post-meta-item board-post-like-btn ${favoritedPostIds?.has(post.id) ? 'liked' : ''}`}
                            onClick={(e) => { e.stopPropagation(); onToggleFavorite(post.id); }}
                            title="즐겨찾기"
                            data-analytics-id="board_list_favorite"
                            data-analytics-type="action"
                            data-analytics-title="게시물 즐겨찾기"
                            data-analytics-section="board_list_standard"
                        >
                            <i className={favoritedPostIds?.has(post.id) ? "ri-star-fill board-post-meta-icon" : "ri-star-line board-post-meta-icon"}></i>
                            {post.favorites || 0}
                        </button>
                    )}
                    {onToggleLike && (
                        <button
                            className={`board-post-meta-item board-post-heart-btn ${likedPostIds?.has(post.id) ? 'active' : ''}`}
                            onClick={(e) => { e.stopPropagation(); onToggleLike(post.id); }}
                            title="좋아요"
                            data-analytics-id="board_list_like"
                            data-analytics-type="action"
                            data-analytics-title="게시물 좋아요"
                            data-analytics-section="board_list_standard"
                        >
                            <i className={likedPostIds?.has(post.id) ? "ri-heart-fill board-post-meta-icon" : "ri-heart-line board-post-meta-icon"}></i>
                            {post.likes || 0}
                        </button>
                    )}

                    <span className="board-post-meta-item">
                        <i className="ri-chat-3-line board-post-meta-icon"></i>
                        {post.comment_count || 0}
                    </span>
                </div>
            </div>
        </div >
    );

    const isEmpty = posts.length === 0;

    const handleWriteClick = () => {
        window.dispatchEvent(new CustomEvent('boardWriteClick'));
    };

    if (isEmpty) {
        return (
            <div className="board-posts-list standard-mode">
                <div className="board-empty-state" style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '60px 20px',
                    color: isFreeBoard ? 'var(--bill-sub)' : '#888',
                    gap: '16px'
                }}>
                    <div style={{
                        width: '60px',
                        height: '60px',
                        background: 'rgba(255,255,255,0.05)',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                    }}>
                        <i className="ri-chat-1-line" style={{ fontSize: '28px', opacity: 0.7 }}></i>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.95rem' }}>게시글이 없습니다.</p>
                    <button
                        onClick={handleWriteClick}
                        className="board-empty-write-btn"
                        style={{
                            padding: '10px 20px',
                            background: isFreeBoard ? 'var(--bill-accent)' : '#3b82f6',
                            color: isFreeBoard ? 'var(--bill-on)' : 'white',
                            border: 'none',
                            borderRadius: '8px',
                            fontSize: '0.9rem',
                            fontWeight: 500,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            marginTop: '8px',
                            transition: 'background 0.2s'
                        }}
                    >
                        <i className="ri-pencil-line"></i>
                        첫 글 쓰기
                    </button>
                </div>
            </div>
        );
    }

    if (isFreeBoard) {
        const orderedPosts = [...notices, ...regularPosts];
        return (
            <div className="board-posts-list standard-mode free-board-mode">
                <div className="free-board-desktop-list">
                    {orderedPosts.map(renderFreeDesktopPost)}
                </div>
                <div className="free-board-mobile-list">
                    {orderedPosts.map(renderFreeMobilePost)}
                </div>
            </div>
        );
    }

    return (
        <div className="board-posts-list standard-mode">
            <div className="standard-view">
                {notices.map(renderPost)}
                {regularPosts.map(renderPost)}
            </div>
        </div>
    );
}
