import type { HistoryNodeData } from '../types';
import { parseVideoUrl, validateYouTubeThumbnailUrl } from '../../../utils/videoEmbed';

export function nodeThumbnail(data: HistoryNodeData) {
    const preview = data.thumbnail_url && validateYouTubeThumbnailUrl(data.thumbnail_url);
    if (preview) return preview;
    const fallback = data.youtube_url && parseVideoUrl(data.youtube_url)?.thumbnailUrl;
    return fallback ? validateYouTubeThumbnailUrl(fallback) : null;
}

export function isHistoryContainer(data: HistoryNodeData) {
    return data.node_behavior === 'PORTAL' || data.node_behavior === 'GROUP' ||
        data.containerMode === 'portal' || data.containerMode === 'group' ||
        (data.node_behavior as string) === 'FOLDER' || data.category === 'folder' ||
        data.nodeType === 'canvas' || data.category === 'canvas';
}

// The index and canvas must both prefer linked resources over container navigation.
export function openHistoryNode(data: HistoryNodeData) {
    const preview = data.onPreviewLinkedResource;
    if (preview && data.linked_playlist_id) return preview(data.linked_playlist_id, 'playlist', data.title, data);
    if (preview && data.linked_video_id) return preview(data.linked_video_id, 'video', data.title, data);
    if (preview && data.linked_document_id) return preview(data.linked_document_id, 'document', data.title, data);
    if (preview && data.nodeType === 'folder' && data.linked_category_id) return preview(data.linked_category_id, 'folder', data.title, data);
    if (isHistoryContainer(data) && data.nodeType !== 'folder' && data.onNavigate) {
        return data.onNavigate(String(data.id), data.title);
    }
    if (data.onPlayVideo && data.youtube_url) return data.onPlayVideo(data.youtube_url, data.linked_playlist_id, data.linked_video_id);
    data.onViewDetail?.(data);
}
