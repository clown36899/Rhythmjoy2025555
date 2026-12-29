import { useState, useEffect, useMemo, useRef, forwardRef, useImperativeHandle, memo } from 'react';
import './ResourceDrawer.css';
import { CategoryManager } from '../../../pages/learning/components/CategoryManager';
import type { CategoryManagerHandle } from '../../../pages/learning/components/CategoryManager';
import { parseVideoUrl } from '../../../utils/videoEmbed';

interface ResourceItem {
    id: string;
    title: string;
    year: number;
    type: 'playlist' | 'document' | 'video' | 'general'; // Added 'general' for folders
    category_id?: string;
    description?: string;
    youtube_url?: string;
    content?: string;
    attachment_url?: string;
    image_url?: string | null;
    metadata?: any;
    hasYear?: boolean;
    created_at?: string;
    items?: any[]; // Child items for local unpack
    is_unclassified?: boolean; // Added for proper tracking
}

interface Props {
    isOpen: boolean;
    onClose: () => void;
    onDragStart: (e: React.DragEvent, item: any) => void;
    onItemClick: (item: any) => void;
    refreshKey: number;
    // Injected Data
    categories: any[];
    playlists: any[];
    videos: any[]; // These are ALL videos (for unpack)
    documents: any[];
    onMoveResource: (playlistId: string, targetCategoryId: string | null, isUnclassified: boolean, gridRow?: number, gridColumn?: number, type?: string) => void;
    onReorderResource: (sourceId: string, targetId: string, position: 'before' | 'after', gridRow?: number, gridColumn?: number) => void;
    onDeleteResource: (id: string, type: string) => void;
    onRenameResource?: (id: string, newName: string, type: string) => void;
    onCategoryChange: () => void;
    isEditMode?: boolean;
    isAdmin?: boolean;
    userId?: string; // Added for permission checks
    onToggleEditMode?: () => void;
    onEditResource?: (item: any) => void;
    onAddNode?: () => void;
    onCreateCategory?: (name: string) => void;
    onAddClick?: () => void;
}

export interface ResourceDrawerHandle {
    startCreatingFolder: () => void;
}

const getMetadata = (resource: any): Record<string, any> => {
    const value = resource?.metadata || {};
    if (typeof value === 'string') {
        try { return JSON.parse(value); } catch { return {}; }
    }
    return value && typeof value === 'object' ? value : {};
};

const isYoutubeUrl = (url: any): boolean => {
    return typeof url === 'string' && /(youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(url);
};

const getVideoUrl = (resource: any): string | undefined => {
    const meta = getMetadata(resource);
    if (resource?.url && parseVideoUrl(resource.url).provider) return resource.url;
    if (resource?.youtube_url) return resource.youtube_url;
    if (meta.youtube_url) return meta.youtube_url;
    const videoId = resource?.youtube_video_id || meta.youtube_video_id;
    return videoId ? `https://www.youtube.com/watch?v=${videoId}` : undefined;
};

const getPlaylistUrl = (resource: any): string | undefined => {
    const meta = getMetadata(resource);
    if (resource?.url && isYoutubeUrl(resource.url)) return resource.url;
    if (resource?.youtube_url) return resource.youtube_url;
    if (meta.youtube_url) return meta.youtube_url;
    const playlistId = resource?.youtube_playlist_id || meta.youtube_playlist_id;
    return playlistId ? `https://www.youtube.com/playlist?list=${playlistId}` : undefined;
};

const getImageUrl = (resource: any): string | null => {
    const meta = getMetadata(resource);
    if (resource?.image_url) return resource.image_url;
    if (meta.thumbnail_url) return meta.thumbnail_url;
    if (meta.image_medium) return meta.image_medium;
    if (meta.image_thumbnail) return meta.image_thumbnail;
    if (Array.isArray(meta.images) && meta.images.length > 0) {
        return meta.images[0].thumbnail || meta.images[0].medium || meta.images[0].full || null;
    }

    const videoUrl = getVideoUrl(resource);
    return videoUrl ? parseVideoUrl(videoUrl).thumbnailUrl : null;
};

export const ResourceDrawer = memo(forwardRef<ResourceDrawerHandle, Props>(({ isOpen, onClose, onDragStart, onItemClick, refreshKey, categories, playlists, videos, documents, onMoveResource, onReorderResource, onDeleteResource, onRenameResource, onCategoryChange, isEditMode = false, isAdmin = false, userId, onToggleEditMode, onEditResource, onAddNode, onCreateCategory, onAddClick }, ref) => {
    // ... Existing state and effects ...
    const [searchTerm, setSearchTerm] = useState('');
    const [filterMode, setFilterMode] = useState<'all' | 'year'>('all');
    const [width, setWidth] = useState(360);
    const [prevWidth, setPrevWidth] = useState(360);
    const [isResizing, setIsResizing] = useState(false);
    const [treeScale, setTreeScale] = useState(1);
    const drawerRef = useRef<HTMLDivElement>(null);
    const categoryManagerRef = useRef<CategoryManagerHandle>(null);

    useImperativeHandle(ref, () => ({
        startCreatingFolder: () => {
            // console.log('📂 [ResourceDrawer] startCreatingFolder called -> trigger CategoryManager');
            categoryManagerRef.current?.startCreatingFolder();
        }
    }));

    const handleToggleFull = () => {
        const isFull = width >= window.innerWidth - 50; // Use a buffer
        if (isFull) {
            setWidth(prevWidth || 360);
        } else {
            setPrevWidth(width);
            setWidth(window.innerWidth);
        }
    };

    // Zoom Logic for Desktop (Ctrl + Scroll)
    useEffect(() => {
        const handleWheel = (e: WheelEvent) => {
            if (e.ctrlKey || e.metaKey) { // Support Command key on Mac too
                e.preventDefault();
                setTreeScale(prev => {
                    const delta = e.deltaY > 0 ? -0.05 : 0.05; // Finer zoom
                    const next = Math.max(0.3, Math.min(2.0, prev + delta));
                    return next;
                });
            }
        };

        const drawer = drawerRef.current;
        if (drawer) {
            drawer.addEventListener('wheel', handleWheel, { passive: false });
        }
        return () => {
            if (drawer) {
                drawer.removeEventListener('wheel', handleWheel);
            }
        };
    }, []);

    // 🔍 DEBUG: Log received props
    // useEffect(() => {
    //     console.log('🎯 [ResourceDrawer] Received props:', {
    //         categoriesCount: categories?.length || 0,
    //         categories: categories,
    //         playlistsCount: playlists?.length || 0,
    //         videosCount: videos?.length || 0,
    //         documentsCount: documents?.length || 0
    //     });
    // }, [categories, playlists, videos, documents]);

    useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            if (!isResizing) return;
            const newWidth = window.innerWidth - e.clientX;
            if (newWidth >= 300 && newWidth <= window.innerWidth * 0.9) {
                setWidth(newWidth);
            }
        };

        const handleMouseUp = () => {
            setIsResizing(false);
            document.body.style.cursor = '';
        };

        if (isResizing) {
            window.addEventListener('mousemove', handleMouseMove);
            window.addEventListener('mouseup', handleMouseUp);
            document.body.style.cursor = 'ew-resize';
        }

        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
            document.body.style.cursor = '';
        };
    }, [isResizing]);

    const isExpanded = width > 600;

    // 🔥 Added: Force full width on mobile when opened
    useEffect(() => {
        if (isOpen) {
            const isMobile = window.innerWidth <= 768;
            if (isMobile) {
                setPrevWidth(360); // Default fallback
                setWidth(window.innerWidth);
            }
        }
    }, [isOpen]);

    // Combine resources for the list view
    const items = useMemo(() => {
        // Include all videos for the tree view; CategoryManager will place them correctly
        const allVideos = videos || [];

        // console.log('🔍 [ResourceDrawer] Building items:', {
        //     categoriesCount: categories?.length || 0,
        //     playlistsCount: playlists?.length || 0,
        //     documentsCount: documents?.length || 0,
        //     videosCount: videos?.length || 0
        // });

        const result = [
            // 🔥 CRITICAL: Include categories (folders) first!
            ...(categories || []).map(c => ({
                id: c.id,
                title: c.title || c.name || '무제 폴더',
                year: c.year || 0,
                hasYear: !!c.year,
                // 🔥 FIX: Respect null (Root) if defined. Only fallback if undefined.
                category_id: c.parent_id || c.category_id || null,
                is_unclassified: c.is_unclassified ?? false,
                type: 'general' as const, // Folders have type='general'
                description: c.description || getMetadata(c).description,
                content: c.content || c.description || getMetadata(c).description,
                image_url: getImageUrl(c),
                metadata: getMetadata(c),
                source: c.source,
                created_at: c.created_at,
                grid_row: c.grid_row,
                grid_column: c.grid_column,
                order_index: c.order_index
            })),
            ...(playlists || []).map(p => ({
                id: p.id,
                title: p.title,
                year: p.year || 0,
                hasYear: !!p.year,
                category_id: p.category_id,
                is_unclassified: p.is_unclassified ?? false, // 🔥 CRITICAL: Pass is_unclassified
                type: 'playlist' as const,
                description: p.description,
                content: p.content || p.description,
                youtube_url: getPlaylistUrl(p),
                image_url: getImageUrl(p),
                metadata: getMetadata(p),
                created_at: p.created_at,
                items: videos?.filter(v => v.category_id === p.id || getMetadata(v).playlist_id === p.id) || [],
                grid_row: p.grid_row,
                grid_column: p.grid_column,
                order_index: p.order_index
            })),
            ...(documents || []).map(d => ({
                id: d.id,
                title: d.title,
                year: d.year || 0,
                hasYear: !!d.year,
                category_id: d.category_id,
                is_unclassified: d.is_unclassified ?? false, // 🔥 CRITICAL: Pass is_unclassified
                type: d.type, // DB의 type을 그대로 사용 (PERSON, DOCUMENT 등)
                description: d.description,
                content: d.content || d.description,
                youtube_url: getVideoUrl(d) || getPlaylistUrl(d),
                attachment_url: d.attachment_url || d.url || getMetadata(d).attachment_url,
                created_at: d.created_at,
                image_url: getImageUrl(d),
                metadata: getMetadata(d),
                grid_row: d.grid_row,
                grid_column: d.grid_column,
                order_index: d.order_index
            })),
            ...(allVideos || []).map(v => ({
                id: v.id,
                title: v.title,
                year: v.year || 0,
                hasYear: !!v.year,
                category_id: v.category_id,
                is_unclassified: v.is_unclassified ?? false, // 🔥 CRITICAL: Pass is_unclassified
                type: 'video' as const,
                description: v.description,
                content: v.content || v.description,
                youtube_url: getVideoUrl(v),
                image_url: getImageUrl(v),
                metadata: getMetadata(v),
                created_at: v.created_at,
                grid_row: v.grid_row,
                grid_column: v.grid_column,
                order_index: v.order_index
            }))
        ];

        // console.log('✅ [ResourceDrawer] Items built:', {
        //     totalItems: result.length,
        //     folders: result.filter(i => i.type === 'general').length,
        //     playlists: result.filter(i => i.type === 'playlist').length,
        //     videos: result.filter(i => i.type === 'video').length,
        //     documents: result.filter(i => i.type !== 'general' && i.type !== 'playlist' && i.type !== 'video').length
        // });

        return result;
    }, [categories, playlists, documents, videos]);

    // ... Filter and Group Logic ...
    // Filter and Group Logic
    const filteredList = items.filter(item =>
        item.title.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const groupedItems = filterMode === 'year'
        ? filteredList
            .filter(item => item.hasYear) // Only items with year
            .sort((a, b) => a.year - b.year)
            .reduce((acc, item) => {
                const decade = Math.floor(item.year / 10) * 10;
                const key = `${decade}s`;
                if (!acc[key]) acc[key] = [];
                acc[key].push(item);
                return acc;
            }, {} as Record<string, ResourceItem[]>)
        : {}; // Not used for 'all' mode

    const decades = Object.keys(groupedItems).sort();

    const renderItem = (item: ResourceItem) => (
        <div
            key={item.id}
            className={`resource-item ${item.type}`}
            draggable={isEditMode}
            onClick={() => handleResourceClick(item)}
            style={{ cursor: 'pointer' }}
            onDragStart={(e) => {
                if (!isEditMode) {
                    e.preventDefault();
                    return;
                }
                onDragStart(e, item)
            }}
        >
            <span className="item-icon">
                {item.type === 'playlist' ? '💿' : item.type === 'video' ? '📹' : '📄'}
            </span>
            <div className="item-info">
                <span className="item-title">{item.title}</span>
                <span className="item-year">
                    {item.hasYear ? `${item.year}년` : '연도 미설정'}
                </span>
            </div>
            <div className="drag-handle">
                <i className="ri-drag-move-fill"></i>
            </div>
        </div>
    );

    const handleResourceClick = (item: ResourceItem) => {
        if (onItemClick) {
            onItemClick(item);
        }
    };

    return (
        <div
            ref={drawerRef}
            onDragStartCapture={event => {
                if (!isEditMode) {
                    event.preventDefault();
                    event.stopPropagation();
                }
            }}
            data-editing={isEditMode}
            className={`resource-drawer ${isOpen ? 'open' : ''} ${isExpanded ? 'expanded' : ''}`}
            style={{ width, right: isOpen ? 0 : -width }}
        >
            <div
                className={`resize-handle ${isResizing ? 'resizing' : ''}`}
                onMouseDown={() => setIsResizing(true)}
            />

            <div className="drawer-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h2 className="manual-label-wrapper" style={{ margin: 0 }}>
                        <span className="translated-part">자료 서랍</span>
                        <span className="fixed-part ko" translate="no">자료 서랍</span>
                        <span className="fixed-part en" translate="no">Data</span>
                    </h2>
                    {isAdmin && (
                        <div style={{ display: 'flex', gap: '4px' }}>
                            <button
                                onClick={onToggleEditMode}
                                style={{
                                    fontSize: '11px',
                                    backgroundColor: isEditMode ? '#1d4ed8' : '#374151',
                                    color: 'white',
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    fontWeight: 'bold',
                                    border: 'none',
                                    cursor: 'pointer',
                                    transition: 'all 0.2s ease',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '4px'
                                }}
                            >
                                <i className={`ri-${isEditMode ? 'edit-fill' : 'edit-line'}`} style={{ fontSize: '12px' }}></i>
                                {isEditMode ? '편집 중' : '편집'}
                            </button>
                            {isEditMode && onAddNode && (
                                <button
                                    onClick={onAddNode}
                                    style={{
                                        fontSize: '11px',
                                        backgroundColor: '#10b981',
                                        color: 'white',
                                        padding: '2px 8px',
                                        borderRadius: '4px',
                                        fontWeight: 'bold',
                                        border: 'none',
                                        cursor: 'pointer',
                                        transition: 'all 0.2s ease',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px'
                                    }}
                                    title="새 노드 추가"
                                >
                                    <i className="ri-add-line" style={{ fontSize: '12px' }}></i>
                                    추가
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {/* 🔥 Search Bar Moved Here */}
                <div className="drawer-search" style={{ flex: 1, margin: '0 15px', maxWidth: '300px' }}>
                    <input
                        type="text"
                        placeholder="학습 자료 검색..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        style={{ width: '100%', padding: '6px 10px', borderRadius: '4px', border: '1px solid #4b5563', background: '#374151', color: 'white' }}
                    />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                        className="minimize-btn"
                        onClick={handleToggleFull}
                        title={width >= window.innerWidth - 50 ? "축소" : "전체 화면"}
                        style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#9ca3af',
                            cursor: 'pointer',
                            fontSize: '20px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '4px',
                            borderRadius: '4px',
                            transition: 'all 0.2s ease'
                        }}
                    >
                        <i className={width >= window.innerWidth - 50 ? "ri-fullscreen-exit-line" : "ri-fullscreen-line"}></i>
                    </button>
                    <button className="close-btn" aria-label="자료 서랍 닫기" onClick={onClose}>
                        <i className="ri-close-line"></i>
                    </button>
                </div>
            </div>

            <div className="drawer-controls">
                <div className="drawer-filters">
                    <button
                        className={`filter-btn ${filterMode === 'all' ? 'active' : ''}`}
                        onClick={() => setFilterMode('all')}
                    >
                        전체 (트리)
                    </button>
                    <button
                        className={`filter-btn ${filterMode === 'year' ? 'active' : ''}`}
                        onClick={() => setFilterMode('year')}
                    >
                        연도별
                    </button>
                </div>
            </div>

            <div className="drawer-content">
                {filterMode === 'year' ? (
                    decades.length > 0 ? (
                        decades.map(decade => (
                            <div key={decade} className="decade-section">
                                <h3 className="decade-title">{decade}</h3>
                                <div className="resource-list">
                                    {groupedItems[decade].map(renderItem)}
                                </div>
                            </div>
                        ))
                    ) : (
                        <div className="drawer-empty">
                            {searchTerm ? '검색 결과가 없습니다.' : '연도별 데이터가 없습니다.'}
                        </div>
                    )
                ) : (
                    // 'all' mode - Category Tree
                    <div className="category-tree-wrapper">
                        <CategoryManager
                            resources={items}
                            onItemClick={handleResourceClick}
                            onMoveResource={onMoveResource}
                            onReorderResource={onReorderResource}
                            onDeleteResource={onDeleteResource}
                            onRenameResource={onRenameResource}
                            refreshKey={refreshKey}
                            onCategoryChange={onCategoryChange}
                            readOnly={!isAdmin} // Only admins can add/edit in drawer
                            dragSourceMode={true} // Always allow drag operations
                            currentUserId={userId}
                            isAdmin={isAdmin}
                            scale={treeScale}
                            onEditItem={onEditResource}
                            onCreateCategory={onCreateCategory}
                            onAddClick={onAddClick}
                            ref={categoryManagerRef}
                        />
                    </div>
                )}
            </div>

            {isEditMode && <div className="drawer-footer">
                <p>자료를 타임라인으로 드래그하여 배치하세요.</p>
            </div>}
        </div>
    );
}));
