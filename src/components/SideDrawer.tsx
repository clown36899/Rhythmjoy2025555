import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useModal } from '../hooks/useModal';
import { useAuth } from '../contexts/AuthContext';
import { cafe24 } from '../lib/cafe24Client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PWAInstallButton } from './PWAInstallButton';
import {
    getPushPreferences,
} from '../lib/pushNotifications';
import { HAMBURGER_MENU_SECTIONS, MENU_LABELS_EN } from '../config/menuConfig';
import { useOnlineUsers } from '../hooks/useOnlineUsers';
import { isLegacyIOS } from '../lib/pwaDetect';
import type { PageAction } from '../contexts/PageActionContext';
import { useTheme } from '../contexts/ThemeContext';
import { useModalContext } from '../contexts/ModalContext';
import { logUserInteraction } from '../lib/analytics';
import MobileLogViewer from './MobileLogViewer';
import '../styles/domains/overlays.css';

interface SideDrawerProps {
    onLoginClick: () => void;
    pageAction?: PageAction | null;
    onPageActionClick?: () => void;
}

interface BoardCategory {
    code: string;
    name: string;
    display_order: number;
    is_active: boolean;
}

type DrawerSocialLink = {
    key: string;
    label: string;
    url: string;
    icon: string;
};

const fixedSocialLinks: Record<string, { label: string; icon: string }> = {
    instagram: { label: 'Instagram', icon: 'ri-instagram-fill' },
    youtube: { label: 'YouTube', icon: 'ri-youtube-fill' },
    website: { label: 'Website', icon: 'ri-global-line' },
    kakao_openchat: { label: 'OpenChat', icon: 'ri-kakao-talk-line' },
};

const profileThemeClassNames = new Set(['electric', 'sunset', 'mint', 'mono']);
const SIDE_DRAWER_STATS_CACHE_KEY = 'layout_stats_v2_scene_occurrence';

const parseSocialLinks = (value: unknown): DrawerSocialLink[] => {
    if (!value) return [];
    const parsed = typeof value === 'string'
        ? (() => {
            try {
                return JSON.parse(value);
            } catch {
                return {};
            }
        })()
        : value;

    if (!parsed || typeof parsed !== 'object') return [];
    const source = parsed as Record<string, any>;
    const links: DrawerSocialLink[] = [];

    Object.entries(fixedSocialLinks).forEach(([key, meta]) => {
        const url = typeof source[key] === 'string' ? source[key].trim() : '';
        if (url) links.push({ key, label: meta.label, icon: meta.icon, url });
    });

    if (Array.isArray(source.extra)) {
        source.extra.forEach((item: any, index: number) => {
            const label = typeof item?.label === 'string' ? item.label.trim() : '';
            const url = typeof item?.url === 'string' ? item.url.trim() : '';
            const key = item?.id ? `extra:${item.id}` : `extra-${index}-${label}`;
            if (label && url) links.push({ key, label, icon: 'ri-links-line', url });
        });
    }

    return links.slice(0, 4);
};

const splitDanceGenres = (value?: string | null) => (
    String(value || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 3)
);

export default function SideDrawer({ onLoginClick, pageAction, onPageActionClick }: SideDrawerProps) {
    const navigate = useNavigate();
    const location = useLocation();
    const { user, billboardUserName, signOut, userProfile, isAdmin, refreshUserProfile, isAuthCheckComplete } = useAuth();
    const { openModal, closeModal, modalStack } = useModalContext();
    const { theme, toggleTheme } = useTheme();
    const [isOpen, setIsOpen] = useState(false);
    const closeButton = useRef<HTMLButtonElement>(null);

    useLayoutEffect(() => {
        if (!isOpen) return;
        const opener = document.activeElement;
        const drawer = closeButton.current?.closest('.SD-container');
        const frame = requestAnimationFrame(() => {
            if (document.activeElement === opener || document.activeElement === document.body) {
                closeButton.current?.focus({ preventScroll: true });
            }
        });
        return () => {
            cancelAnimationFrame(frame);
            const focusInside = drawer?.contains(document.activeElement) || document.activeElement === document.body;
            if (opener instanceof HTMLElement && opener.isConnected && focusInside) {
                opener.focus({ preventScroll: true });
            }
        };
    }, [isOpen]);
    const [isBoardExpanded, setIsBoardExpanded] = useState(true);
    const [isActivitiesExpanded, setIsActivitiesExpanded] = useState(true);
    const [isAdminExpanded, setIsAdminExpanded] = useState(true);
    const [boardCategories, setBoardCategories] = useState<BoardCategory[]>([]);
    const hasLoadedBoardCategoriesRef = useRef(false);
    const [memberCount, setMemberCount] = useState<number | null>(null);
    const [pwaCount, setPwaCount] = useState<number | null>(null);
    const [pushCount, setPushCount] = useState<number | null>(null);
    const [eventCountTotal, setEventCountTotal] = useState<number | null>(null);
    const [eventDailyAvg, setEventDailyAvg] = useState<number | null>(null);
    const [eventBreakdown, setEventBreakdown] = useState<{ regular: number, social: number } | null>(null);
    const { totalCount: onlineCount } = useOnlineUsers();

    const openEventRegistration = () => {
        if (!user) {
            onClose();
            onLoginClick();
            return;
        }

        onClose();
        openModal('registrationChoice', {
            onSelectMain: () => {
                closeModal('registrationChoice');
                openModal('eventRegistration', { selectedDate: new Date() });
            },
            onSelectSocial: () => {
                closeModal('registrationChoice');
                openModal('weeklySocial');
            },
            onSelectOneDay: () => {
                closeModal('registrationChoice');
                openModal('oneDayRecruitRegistration');
            },
        });
    };

    // 메뉴 토글 이벤트 리스너 등록
    useEffect(() => {
        const handleToggle = () => setIsOpen(prev => !prev);
        const handleOpen = () => setIsOpen(true);
        const handleClose = () => setIsOpen(false);

        window.addEventListener('toggleDrawer', handleToggle);
        window.addEventListener('openDrawer', handleOpen);
        window.addEventListener('closeDrawer', handleClose);

        const handleStatsUpdate = (e: any) => {
            if (e.detail) {
                if (typeof e.detail.total === 'number') setEventCountTotal(e.detail.total);
                if (typeof e.detail.avg === 'number') setEventDailyAvg(e.detail.avg);
                if (typeof e.detail.memberCount === 'number') setMemberCount(e.detail.memberCount);
                if (typeof e.detail.pwaCount === 'number') setPwaCount(e.detail.pwaCount);
                if (typeof e.detail.pushCount === 'number') setPushCount(e.detail.pushCount);
            }
        };
        window.addEventListener('statsUpdated', handleStatsUpdate);

        const handlePushStatus = (e: any) => {
            if (e.detail && typeof e.detail.enabled === 'boolean') {
                setIsPushEnabled(e.detail.enabled);
            }
        };
        window.addEventListener('pushStatusChanged', handlePushStatus);

        return () => {
            window.removeEventListener('toggleDrawer', handleToggle);
            window.removeEventListener('openDrawer', handleOpen);
            window.removeEventListener('closeDrawer', handleClose);
            window.removeEventListener('statsUpdated', handleStatsUpdate);
            window.removeEventListener('pushStatusChanged', handlePushStatus);
        };
    }, []);

    const onClose = () => setIsOpen(false);

    const handleDrawerKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (!isOpen || event.defaultPrevented || event.nativeEvent.isComposing || modalStack.length) return;
        const panel = event.currentTarget;
        if (!panel.contains(event.target as Node)) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
            return;
        }
        if (event.key !== 'Tab') return;
        const buttons = Array.from(panel.querySelectorAll<HTMLElement>(
            'button:enabled, a[href], input:enabled, select:enabled, textarea:enabled, [tabindex="0"]'
        )).filter(node => node.tabIndex >= 0 && node.getClientRects().length && getComputedStyle(node).visibility === 'visible');
        const edge = event.shiftKey ? buttons[0] : buttons.at(-1);
        const next = event.shiftKey ? buttons.at(-1) : buttons[0];
        if (document.activeElement === edge && next) {
            event.preventDefault();
            next.focus();
        }
    };

    const [showDevTools, setShowDevTools] = useState(() => {
        return localStorage.getItem('showDevTools') === 'true';
    });
    const [isPushEnabled, setIsPushEnabled] = useState<boolean>(false);

    const checkStatus = async () => {
        if (!user) {
            setIsPushEnabled(false);
            return;
        }
        try {
            const prefs = await getPushPreferences();
            setIsPushEnabled(Boolean(prefs?.enabled));
        } catch (e) {
            console.error('[SideDrawer] Push status check failed:', e);
        }
    };

    useEffect(() => {
        checkStatus();
    }, [user]);

    // Modals
    const boardManagementModal = useModal('boardManagement');
    const boardPrefixModal = useModal('boardPrefixManagement');
    const billboardUserModal = useModal('billboardUserManagement');
    const adminFavoritesModal = useModal('adminFavorites');
    const adminSecureMembersModal = useModal('adminSecureMembers');
    const invitationModal = useModal('invitationManagement');
    const onlineUsersModal = useModal('onlineUsers');
    const adminAppStatusModal = useModal('adminAppStatus');
    const genreWeightSettingsModal = useModal('genreWeightSettings');
    const homeSectionSettingsModal = useModal('homeSectionSettings');
    const nebFilterSettingsModal = useModal('nebFilterSettings');
    const noticeModal = useModal('globalNoticeEditor');
    const siteAnalyticsModal = useModal('siteAnalytics');
    const notificationSettingsModal = useModal('notificationSettings');
    const profileEditModal = useModal('profileEdit');
    const statsModal = useModal('stats');
    const newEventsListModal = useModal('newEventsList');

    const metadataProfileImage = user?.user_metadata?.avatar_url || user?.user_metadata?.picture || user?.user_metadata?.profile_image || null;
    const nickname = userProfile?.nickname || billboardUserName || user?.user_metadata?.name || user?.email?.split('@')[0] || 'Guest';
    const profileImage = userProfile?.profile_image || metadataProfileImage;
    const profileSocialLinks = parseSocialLinks(userProfile?.social_links);
    const profileGenres = splitDanceGenres(userProfile?.dance_genres);
    const profileHeadline = userProfile?.headline?.trim();
    const profileBadge = userProfile?.profile_badge?.trim();
    const profileTheme = userProfile?.profile_theme && profileThemeClassNames.has(userProfile.profile_theme)
        ? userProfile.profile_theme
        : 'electric';
    const profileBio = userProfile?.bio?.trim();
    const profileRegion = userProfile?.region?.trim();
    const hasProfileDetails = Boolean(profileBio || profileRegion || profileGenres.length > 0 || profileSocialLinks.length > 0);

    const openProfileEditor = () => {
        if (!user) return;

        profileEditModal.open({
            currentUser: userProfile || {
                nickname: user.user_metadata?.name || user.email?.split('@')[0] || '',
                profile_image: metadataProfileImage
            },
            userId: user.id,
            onProfileUpdated: refreshUserProfile,
            onLogout: signOut
        });
    };

    useEffect(() => {
        if (isOpen && !hasLoadedBoardCategoriesRef.current) {
            loadBoardCategories();
        }

        const handleRefresh = () => {
            hasLoadedBoardCategoriesRef.current = false;
            if (isOpen) loadBoardCategories();
        };

        window.addEventListener('refreshBoardCategories', handleRefresh);
        return () => window.removeEventListener('refreshBoardCategories', handleRefresh);
    }, [isOpen]);

    const loadBoardCategories = async () => {
        try {
            const { data, error } = await cafe24
                .from('board_categories')
                .select('*')
                .eq('is_active', true)
                .order('display_order', { ascending: true });
            if (error) throw error;
            if (data) setBoardCategories(data);
            hasLoadedBoardCategoriesRef.current = true;
        } catch (error) {
            console.error('Failed to load board categories:', error);
        }
    };

    useEffect(() => {
        if (isOpen) {
            fetchSiteStats();
        }
    }, [isOpen]);

    const fetchSiteStats = async () => {
        try {
            // 1. [Optimistic] 로컬 캐시 즉시 로딩 (0ms Feedback)
            try {
                const localCache = localStorage.getItem(SIDE_DRAWER_STATS_CACHE_KEY);
                if (localCache) {
                    const parsed = JSON.parse(localCache);
                    // 캐시된 데이터가 있으면 즉시 반영하여 빈 화면 방지
                    if (typeof parsed.memberCount === 'number') setMemberCount(parsed.memberCount);
                    if (typeof parsed.pwaCount === 'number') setPwaCount(parsed.pwaCount);
                    if (typeof parsed.pushCount === 'number') setPushCount(parsed.pushCount);
                    if (typeof parsed.eventCountTotal === 'number') setEventCountTotal(parsed.eventCountTotal);
                    if (typeof parsed.eventDailyAvg === 'number') setEventDailyAvg(parsed.eventDailyAvg);
                    if (parsed.eventBreakdown) setEventBreakdown(parsed.eventBreakdown);
                }
            } catch (e) {
                console.warn('[SideDrawer] Failed to parse scene occurrence stats cache', e);
            }

            // 2. [Background] Server DB 캐시 조회 (Lazy Cache)
            // 서버에서 이미 24시간 캐싱된 가벼운 JSON을 가져옴 (0.1~0.5s)
            const response = await fetch('/api/stats/site');

            if (response.ok) {
                const data = await response.json();

                const summary = data.summary || {};
                const newData = {
                    memberCount: typeof summary.memberCount === 'number' ? summary.memberCount : 0,
                    pwaCount: typeof summary.pwaCount === 'number' ? summary.pwaCount : 0,
                    pushCount: typeof summary.pushCount === 'number' ? summary.pushCount : 0,
                    eventCountTotal: typeof summary.totalItems === 'number' ? summary.totalItems : 0,
                    eventDailyAvg: typeof summary.dailyAverage === 'number' ? summary.dailyAverage : 0,
                    eventBreakdown: data.eventBreakdown || null,
                    timestamp: new Date().getTime()
                };

                // State 최신화
                setMemberCount(newData.memberCount);
                setPwaCount(newData.pwaCount);
                setPushCount(newData.pushCount);
                setEventCountTotal(newData.eventCountTotal);
                setEventDailyAvg(newData.eventDailyAvg);
                setEventBreakdown(newData.eventBreakdown);

                // 로컬 스토리지 업데이트 (다음 접속을 위해)
                localStorage.setItem(SIDE_DRAWER_STATS_CACHE_KEY, JSON.stringify(newData));

            } else {
                // API 실패 시 폴백 (관리자만 Cafe24 호환 클라이언트 직접 조회)
                if (isAdmin) {
                    const [memberRes, pwaRes, pushRes] = await Promise.all([
                        cafe24.from('board_users').select('*', { count: 'exact', head: true }),
                        cafe24.from('pwa_installs').select('user_id'),
                        cafe24.from('user_push_subscriptions').select('user_id')
                    ]);
                    if (!memberRes.error) setMemberCount(memberRes.count || 0);
                    if (!pwaRes.error && pwaRes.data) {
                        setPwaCount(new Set(pwaRes.data.filter(d => d.user_id).map(d => d.user_id)).size);
                    }
                    if (!pushRes.error && pushRes.data) {
                        setPushCount(new Set(pushRes.data.map(item => item.user_id).filter(Boolean)).size);
                    }
                }
            }
        } catch (e) {
            console.error('Failed to fetch site stats', e);
        }
    };

    const getIconForCategory = (code: string) => {
        switch (code) {
            case 'notice': return 'ri-megaphone-line';
            case 'market': return 'ri-store-2-line';
            case 'trade': return 'ri-exchange-line';
            case 'free': return 'ri-chat-1-line';
            case 'anonymous': return 'ri-user-secret-line';
            case 'dev-log': return 'ri-code-box-line';
            default: return 'ri-chat-3-line';
        }
    };

    const getCategoryEn = (code: string, name: string) => {
        const mapping: Record<string, string> = {
            'notice': 'Notice', 'market': 'Market', 'trade': 'Trade',
            'free': 'Forum', 'anonymous': 'Anonymous', 'dev-log': 'Dev Log',
        };
        return mapping[code] || name;
    };

    const handleNavigation = (path: string) => {
        if (!user && path.split('?')[0] === '/my-activities') {
            onClose();
            window.dispatchEvent(new CustomEvent('openLoginModal', {
                detail: { message: '내 활동은 로그인 후 확인할 수 있습니다.' },
            }));
            return;
        }
        navigate(path);
        onClose();
    };

    const isPathActive = (path: string) => {
        const pathname = location.pathname;
        const params = new URLSearchParams(location.search);

        if (path === '/v2') return pathname === '/v2' || pathname === '/';
        if (path === '/?view=favorites') return (pathname === '/' || pathname === '/v2') && params.get('view') === 'favorites';
        if (path.includes('?')) {
            const [targetPath, targetSearch] = path.split('?');
            if (pathname !== targetPath) return false;

            const targetParams = new URLSearchParams(targetSearch);
            for (const [key, value] of targetParams.entries()) {
                const currentValue = params.get(key);
                if (key === 'tab' && value === 'socials' && currentValue === 'groups') continue;
                if (currentValue !== value) return false;
            }

            return true;
        }
        if (path === '/board') return pathname.startsWith('/board') && !params.get('category');
        if (path.startsWith('/board?category=')) {
            return pathname.startsWith('/board') && params.get('category') === path.split('category=')[1];
        }
        return pathname === path || (path !== '/' && pathname.startsWith(`${path}/`));
    };

    const menuItemClass = (path: string, extra = '') => {
        return `SD-menuItem ${extra} ${isPathActive(path) ? 'is-active' : ''}`.trim();
    };

    const handleLogout = async () => {
        try {
            await signOut();
        } catch (error) {
            console.error('[SideDrawer] signOut 에러:', error);
        }
    };

    const handleThemeToggle = () => {
        const nextTheme = theme === 'dark' ? 'light' : 'dark';
        toggleTheme();
        logUserInteraction('Theme', 'Toggle', nextTheme);
    };

    const openPostStats = (initialTab: 'my' | 'scene' | 'monthly' = 'my') => {
        const resolvedInitialTab = user ? initialTab : (initialTab === 'my' ? 'scene' : initialTab);

        statsModal.open({
            initialTab: resolvedInitialTab,
            userId: user?.id
        });
        onClose();
    };

    return createPortal(
        <div className={`SideDrawer SD-overlay ${isOpen ? 'is-open' : ''}`} inert={!isOpen} onClick={onClose}>
            <div role="dialog" aria-label="전체 메뉴" aria-modal="true" onKeyDown={handleDrawerKey} className={`SD-container ${isOpen ? 'is-open' : ''}`} onClick={(e) => e.stopPropagation()}>
                <div className="SD-header">
                    {user ? (
                        <div className={`SD-userProfile is-theme-${profileTheme}`}>
                            <div className="SD-profileTop">
                                <div className={`SD-avatar ${!profileImage ? 'is-placeholder' : ''}`}>
                                    {profileImage ? (
                                        <img src={profileImage} alt="Profile" referrerPolicy="no-referrer" />
                                    ) : (
                                        <i className="ri-user-smile-line"></i>
                                    )}
                                </div>
                                <div className="SD-userInfo">
                                    <div className="SD-nameLine">
                                        <span className="SD-username">{nickname}</span>
                                        {profileBadge && <span className="SD-profileBadge">{profileBadge}</span>}
                                    </div>
                                    {profileHeadline && <span className="SD-profileHeadline">{profileHeadline}</span>}
                                    <span className="SD-email">{user.email}</span>
                                </div>
                                <button
                                    type="button"
                                    className="SD-profileEditBtn"
                                    onClick={openProfileEditor}
                                    aria-label="내 정보 수정"
                                    data-analytics-id="edit_profile"
                                    data-analytics-type="action"
                                    data-analytics-title="내 정보 수정"
                                    data-analytics-section="side_drawer"
                                >
                                    <i className="ri-pencil-line"></i>
                                </button>
                            </div>
                            <div className={`SD-profileBody ${hasProfileDetails ? '' : 'is-empty'}`.trim()}>
                                {!hasProfileDetails && (
                                    <button
                                        type="button"
                                        className="SD-profileSetupCard"
                                        onClick={openProfileEditor}
                                        data-analytics-id="profile_empty_setup"
                                        data-analytics-type="action"
                                        data-analytics-title="프로필 정보 입력"
                                        data-analytics-section="side_drawer_profile"
                                    >
                                        <span>PROFILE SETUP</span>
                                        <strong>프로필과 SNS를 연결하세요</strong>
                                        <small>한 줄 소개, 활동 지역, 관심 장르와 대표 링크를 꾸밀 수 있습니다.</small>
                                        <em>정보 입력</em>
                                    </button>
                                )}
                                {profileBio && <p className="SD-profileBio">{profileBio}</p>}
                                <div className="SD-profileMetaRow" aria-label="프로필 활동 정보와 외부 링크">
                                    {profileRegion ? (
                                        <span className="SD-profileMetaChip">
                                            <i className="ri-map-pin-2-line"></i>
                                            {profileRegion}
                                        </span>
                                    ) : (
                                        <button
                                            type="button"
                                            className="SD-profileMetaChip is-empty"
                                            onClick={openProfileEditor}
                                            aria-label="활동 지역 입력"
                                            title="활동 지역 입력"
                                        >
                                            <i className="ri-map-pin-2-line"></i>
                                        </button>
                                    )}
                                    {profileGenres.map((genre) => (
                                        <span className="SD-profileMetaChip" key={genre}>
                                            <i className="ri-music-2-line"></i>
                                            {genre}
                                        </span>
                                    ))}
                                    {profileSocialLinks.map((link) => (
                                        <a
                                            className="SD-profileSocialIcon"
                                            key={link.key}
                                            href={link.url}
                                            target="_blank"
                                            rel="noreferrer"
                                            data-social={fixedSocialLinks[link.key] ? link.key : 'other'}
                                            aria-label={`${link.label} 열기`}
                                            title={link.label}
                                            onClick={(event) => event.stopPropagation()}
                                        >
                                            <i className={link.icon}></i>
                                        </a>
                                    ))}
                                    {profileSocialLinks.length === 0 && (
                                        <button
                                            type="button"
                                            className="SD-profileSocialIcon is-empty"
                                            onClick={openProfileEditor}
                                            aria-label="SNS 또는 웹사이트 연결"
                                            title="SNS 또는 웹사이트 연결"
                                        >
                                            <i className="ri-links-line"></i>
                                            <i className="ri-add-line"></i>
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <button type="button" className="SD-loginPrompt"
                            onClick={() => { onLoginClick(); onClose(); }}
                            data-analytics-id="login_prompt"
                            data-analytics-type="action"
                            data-analytics-title="로그인이 필요합니다"
                            data-analytics-section="side_drawer"
                        >
                            <span className="SD-loginAvatarWrap">
                                <span className="SD-avatar is-placeholder">
                                    <i className="ri-user-add-line"></i>
                                </span>
                                <span className="SD-loginSocialCue" aria-hidden="true">
                                    <i className="ri-links-line"></i>
                                </span>
                            </span>
                            <span className="SD-loginCopy">
                                <span className="SD-loginEyebrow">MY PROFILE</span>
                                <span className="manual-label-wrapper">
                                    <span className="translated-part">Please Login</span>
                                    <span className="fixed-part ko" translate="no">로그인해주세요</span>
                                    <span className="fixed-part en" translate="no">Please Login</span>
                                </span>
                                <span className="SD-loginHint">프로필 · SNS 연결</span>
                            </span>
                            <span className="SD-loginAction" aria-hidden="true">
                                <i className="ri-arrow-right-up-line"></i>
                            </span>
                        </button>
                    )}
                    <button type="button" ref={closeButton} className="SD-closeBtn" onClick={onClose} aria-label="전체 메뉴 닫기">
                        <i className="ri-close-line"></i>
                    </button>
                </div>

                <nav className="SD-nav">
                    <div className="SD-topDashboard">
                        <div className="SD-pwaSection">
                            <div className="SD-sectionTitle SD-sectionHeading">
                                <strong>빠른 기능</strong>
                                <span>QUICK ACCESS</span>
                            </div>
                            <div className="SD-pwaContainer">
                                <PWAInstallButton variant="dashboard" />
                                <div
                                    className="SD-menuItem SD-notificationEntry"
                                    onClick={() => {
                                        if (user) {
                                            notificationSettingsModal.open();
                                        } else {
                                            onLoginClick();
                                        }
                                    }}
                                    data-analytics-id="notification_settings"
                                    data-analytics-type="action"
                                    data-analytics-title="알림 설정"
                                    data-analytics-section="side_drawer"
                                >
                                    <i className="ri-notification-3-fill"></i>
                                    <div className="SD-menuLabelWithStatus">
                                        <span>알림 설정</span>
                                        <span className={`SD-statusDot ${isPushEnabled ? 'is-active' : ''}`}>
                                            {isPushEnabled ? 'ON' : 'OFF'}
                                        </span>
                                    </div>
                                </div>

                                <button type="button"
                                    className="SD-menuItem SD-themeEntry"
                                    onClick={handleThemeToggle}
                                    data-analytics-id="side_drawer_theme_toggle"
                                    data-analytics-type="action"
                                    data-analytics-title="화면 모드 전환"
                                    data-analytics-section="side_drawer"
                                >
                                    <i className={theme === 'dark' ? 'ri-sun-line' : 'ri-moon-line'}></i>
                                    <span className="SD-menuLabelWithStatus">
                                        <span>화면 모드</span>
                                        <span className="SD-statusDot">
                                            {theme === 'dark' ? 'DARK' : 'LIGHT'}
                                        </span>
                                    </span>
                                </button>

                                <div
                                    className={`SD-menuItem SD-apiGuideEntry${pageAction ? '' : ' is-solo'}`}
                                    role="link"
                                    tabIndex={0}
                                    onClick={() => {
                                        onClose();
                                        navigate('/external-event-api');
                                    }}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault();
                                            onClose();
                                            navigate('/external-event-api');
                                        }
                                    }}
                                    data-analytics-id="side_drawer_external_api_guide"
                                    data-analytics-type="nav_item"
                                    data-analytics-title="자동등록 API"
                                    data-analytics-section="side_drawer_quick"
                                >
                                    <i className="ri-links-line"></i>
                                    <div className="SD-apiGuideCopy">
                                        <strong>자동등록 API</strong>
                                        <small>외부 사이트 일정 연동</small>
                                    </div>
                                    <i className="ri-arrow-right-s-line SD-apiGuideArrow" aria-hidden="true"></i>
                                </div>

                                {pageAction ? (
                                    <div
                                        className="SD-menuItem SD-registrationEntry"
                                        onClick={() => {
                                            if (onPageActionClick) {
                                                onClose();
                                                onPageActionClick();
                                            }
                                        }}
                                        data-analytics-id="side_drawer_page_action"
                                        data-analytics-type="action"
                                        data-analytics-title={pageAction.label}
                                        data-analytics-section="side_drawer_quick"
                                    >
                                        <i className={pageAction.icon}></i>
                                        <div className="SD-menuLabelWithStatus">
                                            <span>{pageAction.label}</span>
                                            <i className="ri-add-circle-line SD-smallIndicatorIcon"></i>
                                        </div>
                                    </div>
                                ) : (
                                    <div
                                        className="SD-menuItem SD-registrationEntry"
                                        role="button"
                                        tabIndex={0}
                                        onClick={openEventRegistration}
                                        onKeyDown={(event) => {
                                            if (event.key === 'Enter' || event.key === ' ') {
                                                event.preventDefault();
                                                openEventRegistration();
                                            }
                                        }}
                                        data-analytics-id="side_drawer_event_registration"
                                        data-analytics-type="action"
                                        data-analytics-title="이벤트 등록"
                                        data-analytics-section="side_drawer_quick"
                                    >
                                        <i className="ri-calendar-event-line"></i>
                                        <div className="SD-menuLabelWithStatus">
                                            <span>이벤트 등록</span>
                                            <i className="ri-add-circle-line SD-smallIndicatorIcon"></i>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="SD-statsSection">
                            <div className="SD-sectionTitle SD-sectionHeading">
                                <strong>사이트 현황</strong>
                                <span>STATUS</span>
                            </div>
                            {isAdmin && (
                                <button
                                    type="button"
                                    className="SD-adminStatsOpenBtn"
                                    onClick={() => {
                                        siteAnalyticsModal.open();
                                        onClose();
                                    }}
                                    data-analytics-id="admin_access_stats"
                                    data-analytics-type="action"
                                    data-analytics-title="접속 통계"
                                    data-analytics-section="side_drawer_stats"
                                >
                                    <i className="ri-line-chart-line"></i>
                                    <span>
                                        <strong>접속 통계</strong>
                                        <small>운영 통계 리포트</small>
                                    </span>
                                    <i className="ri-arrow-right-s-line"></i>
                                </button>
                            )}
                            <button
                                type="button"
                                className="SD-adminStatsOpenBtn SD-postStatsOpenBtn"
                                onClick={() => openPostStats(user ? 'my' : 'scene')}
                                data-analytics-id="post_stats_open"
                                data-analytics-type="action"
                                data-analytics-title="게시물 통계"
                                data-analytics-section="side_drawer_stats"
                            >
                                <i className="ri-bar-chart-box-line"></i>
                                <span>
                                    <strong>게시물 통계</strong>
                                    <small>내 활동 · 스윙씬 · 월간 빌보드</small>
                                </span>
                                <i className="ri-arrow-right-s-line"></i>
                            </button>
                            <div className="SD-adminGrid">
                                <div
                                    className={`SD-adminGridItem ${!isAdmin ? 'is-readonly' : ''}`}
                                    onClick={() => isAdmin && adminSecureMembersModal.open()}
                                    data-analytics-id="stats_members"
                                    data-analytics-type="action"
                                    data-analytics-title="회원 통계 보기"
                                    data-analytics-section="side_drawer"
                                >
                                    <span className="SD-gridVal">{typeof memberCount === 'object' ? '-' : (memberCount ?? '-')}</span>
                                    <span className="SD-gridLabel">회원</span>
                                </div>
                                {isAdmin && (
                                    <div className="SD-adminGridItem" 
                                        onClick={() => onlineUsersModal.open()}
                                        data-analytics-id="stats_online"
                                        data-analytics-type="action"
                                        data-analytics-title="온라인 유저 보기"
                                        data-analytics-section="side_drawer"
                                    >
                                        <span className="SD-gridVal" style={{ color: '#34d399' }}>{typeof onlineCount === 'object' ? '0' : onlineCount}</span>
                                        <span className="SD-gridLabel">온라인</span>
                                    </div>
                                )}
                                <div
                                    className={`SD-adminGridItem ${!isAdmin ? 'is-readonly' : ''}`}
                                    onClick={() => isAdmin && adminAppStatusModal.open({ initialTab: 'pwa' })}
                                    data-analytics-id="stats_pwa"
                                    data-analytics-type="action"
                                    data-analytics-title="앱 설치 현황 보기"
                                    data-analytics-section="side_drawer"
                                >
                                    <span className="SD-gridVal" style={{ color: '#fbbf24' }}>{typeof pwaCount === 'object' ? '-' : (pwaCount ?? '-')}</span>
                                    <span className="SD-gridLabel">앱 설치</span>
                                </div>
                                <div
                                    className={`SD-adminGridItem ${!isAdmin ? 'is-readonly' : ''}`}
                                    onClick={() => isAdmin && adminAppStatusModal.open({ initialTab: 'push' })}
                                    data-analytics-id="stats_push"
                                    data-analytics-type="action"
                                    data-analytics-title="알림 구독 현황 보기"
                                    data-analytics-section="side_drawer"
                                >
                                    <span className="SD-gridVal" style={{ color: '#f87171' }}>{typeof pushCount === 'object' ? '-' : (pushCount ?? '-')}</span>
                                    <span className="SD-gridLabel">알림 구독</span>
                                </div>
                                <div
                                    className="SD-adminGridItem is-event-total"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        openPostStats('scene');
                                    }}
                                    style={{ position: 'relative' }}
                                >
                                    <span className="SD-gridVal" style={{ color: '#818cf8' }}>{typeof eventCountTotal === 'number' ? eventCountTotal : '-'}</span>
                                    <span className="SD-gridLabel">12개월 개최</span>
                                </div>
                                <div className="SD-adminGridItem is-readonly">
                                    <span className="SD-gridVal" style={{ color: '#a78bfa' }}>{typeof eventDailyAvg === 'number' ? eventDailyAvg : '-'}</span>
                                    <span className="SD-gridLabel">이번 달 일평균</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="SD-divider"></div>

                    {isAdmin && (
                        <div translate="no" className="SD-adminWrapper">
                            <div className="SD-menuItem SD-isExpandable SD-adminToggle" onClick={() => setIsAdminExpanded(!isAdminExpanded)}>
                                <i className="ri-admin-line"></i>
                                <span>관리자 메뉴</span>
                                <small className="SD-adminOnlyBadge">ADMIN</small>
                                <i className={`ri-arrow-${isAdminExpanded ? 'down' : 'right'}-s-line SD-expandIcon`}></i>
                            </div>

                            {isAdminExpanded && (
                                <div className="SD-adminContainer">
                                    {/* Category: Monitoring & Status */}
                                    <div className="SD-adminSubGroup">
                                        <div className="SD-subGroupTitle">모니터링 & 현황</div>
                                        <div className="SD-submenuItem" 
                                            onClick={() => siteAnalyticsModal.open()}
                                            data-analytics-id="admin_analytics"
                                            data-analytics-type="action"
                                            data-analytics-title="운영 통합 통계"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-bar-chart-box-line"></i>
                                            <span>운영 통합 통계</span>
                                        </div>
                                        <div className="SD-submenuItem" 
                                            onClick={() => adminFavoritesModal.open()}
                                            data-analytics-id="admin_favorites"
                                            data-analytics-type="action"
                                            data-analytics-title="즐겨찾기 현황"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-heart-pulse-line"></i>
                                            <span>즐겨찾기 현황</span>
                                        </div>
                                    </div>

                                    {/* Category: Content & Display */}
                                    <div className="SD-adminSubGroup">
                                        <div className="SD-subGroupTitle">콘텐츠 & 게시판</div>
                                        <div className="SD-submenuItem" 
                                            onClick={() => boardManagementModal.open()}
                                            data-analytics-id="admin_board"
                                            data-analytics-type="action"
                                            data-analytics-title="게시판 관리"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-layout-masonry-line"></i>
                                            <span>게시판 관리</span>
                                        </div>
                                        <div className="SD-submenuItem" 
                                            onClick={() => boardPrefixModal.open()}
                                            data-analytics-id="admin_prefix"
                                            data-analytics-type="action"
                                            data-analytics-title="머릿말 관리"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-text-spacing"></i>
                                            <span>머릿말 관리</span>
                                        </div>
                                        <div className="SD-submenuItem" 
                                            onClick={() => noticeModal.open()}
                                            data-analytics-id="admin_notice"
                                            data-analytics-type="action"
                                            data-analytics-title="공지사항 관리"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-megaphone-line"></i>
                                            <span>공지사항 관리</span>
                                        </div>
                                        <div className="SD-submenuItem"
                                            onClick={() => homeSectionSettingsModal.open()}
                                            data-analytics-id="admin_home_sections"
                                            data-analytics-type="action"
                                            data-analytics-title="메인 화면 섹션 설정"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-layout-row-line"></i>
                                            <span>메인 화면 섹션 설정</span>
                                        </div>
                                        <div className="SD-submenuItem"
                                            onClick={() => nebFilterSettingsModal.open()}
                                            data-analytics-id="admin_neb_filter"
                                            data-analytics-type="action"
                                            data-analytics-title="광고 섹션 노출 설정"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-advertisement-line"></i>
                                            <span>광고 섹션 노출 설정</span>
                                        </div>
                                        <div className="SD-submenuItem"
                                            onClick={() => genreWeightSettingsModal.open()}
                                            data-analytics-id="admin_weights"
                                            data-analytics-type="action"
                                            data-analytics-title="강습 노출 확률 설정"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-equalizer-line"></i>
                                            <span>강습 노출 확률 설정</span>
                                        </div>
                                    </div>

                                    {/* Category: User & Security */}
                                    <div className="SD-adminSubGroup">
                                        <div className="SD-subGroupTitle">회원 & 보안</div>
                                        <div className="SD-submenuItem" 
                                            onClick={() => billboardUserModal.open()}
                                            data-analytics-id="admin_users"
                                            data-analytics-type="action"
                                            data-analytics-title="빌보드 회원 관리"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-user-settings-line"></i>
                                            <span>빌보드 회원 관리</span>
                                        </div>
                                        <div className="SD-submenuItem" 
                                            onClick={() => invitationModal.open()}
                                            data-analytics-id="admin_invitation"
                                            data-analytics-type="action"
                                            data-analytics-title="초대 관리"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-mail-send-line"></i>
                                            <span>초대 관리</span>
                                        </div>
                                    </div>

                                    {/* Category: System & Misc */}
                                    <div className="SD-adminSubGroup">
                                        <div className="SD-subGroupTitle">시스템 & 기타</div>
                                        <div className="SD-submenuItem" 
                                            onClick={() => handleNavigation(`/billboard/${user?.id}/preview/catalog`)}
                                            data-analytics-id="admin_billboard_catalog"
                                            data-analytics-type="nav_item"
                                            data-analytics-title="Billboard (Catalog)"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-tv-2-line"></i>
                                            <span>Billboard (Catalog)</span>
                                        </div>
                                        <div className="SD-submenuItem" 
                                            onClick={() => {
                                                newEventsListModal.open({
                                                    events: [],
                                                    onEventClick: (event: any) => navigate(`/calendar?id=${event.id}&highlightOnly=true`)
                                                });
                                                onClose();
                                            }}
                                            data-analytics-id="admin_showcase"
                                            data-analytics-type="action"
                                            data-analytics-title="쇼케이스 뷰어"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-layout-grid-line"></i>
                                            <span>쇼케이스 뷰어</span>
                                        </div>
                                        <div className="SD-submenuItem"
                                            onClick={() => handleNavigation('/admin/v2/ingestor')}
                                            data-analytics-id="admin_ingestor"
                                            data-analytics-type="nav_item"
                                            data-analytics-title="이벤트 인제스터"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-database-2-line"></i>
                                            <span>이벤트 인제스터</span>
                                        </div>
                                        <div className="SD-submenuItem"
                                            onClick={() => handleNavigation('/admin/notification-preview')}
                                            data-analytics-id="admin_daily_notification_preview"
                                            data-analytics-type="nav_item"
                                            data-analytics-title="오늘 알림 미리보기"
                                            data-analytics-section="side_drawer_admin"
                                        >
                                            <i className="ri-notification-badge-line"></i>
                                            <span>오늘 알림 미리보기</span>
                                        </div>
                                        <div className="SD-submenuItem" onClick={() => {
                                            const newValue = !showDevTools;
                                            setShowDevTools(newValue);
                                            localStorage.setItem('showDevTools', String(newValue));
                                            window.dispatchEvent(new CustomEvent('toggleDevTools', { detail: newValue }));
                                        }}>
                                            <i className={showDevTools ? "ri-bug-fill" : "ri-bug-line"}></i>
                                            <span>DevTools {showDevTools ? 'ON' : 'OFF'}</span>
                                        </div>
                                    </div>
                                </div>
                            )}
                            <div className="SD-divider"></div>
                        </div>
                    )}
 
                     {/* 완전 동적 메뉴 렌더링 */}
                     {HAMBURGER_MENU_SECTIONS.map((section, sectionIdx) => (
                         <div key={`section-${sectionIdx}`}>
                             <div className="SD-sectionTitle">{section.title}</div>
                             {section.items.map((item, itemIdx) => {
                                 // 포럼은 하위 메뉴가 있으므로 특별 처리
                                 if (item.path === '/board' && item.type === 'board') {
                                     return (
                                         <div key={`${sectionIdx}-${itemIdx}`}>
                                             <button type="button" className={menuItemClass(item.path, 'SD-isExpandable')} aria-expanded={isBoardExpanded} onClick={() => setIsBoardExpanded(!isBoardExpanded)}>
                                                 <i className={item.icon}></i>
                                                 <span className="SD-menuCopy">
                                                     <span className="manual-label-wrapper">
                                                         <span className="translated-part">{MENU_LABELS_EN[item.title] || item.title}</span>
                                                         <span className="fixed-part ko" translate="no">{item.title}</span>
                                                         <span className="fixed-part en" translate="no">{MENU_LABELS_EN[item.title] || item.title}</span>
                                                     </span>
                                                     <small>{item.desc}</small>
                                                 </span>
                                                 <i className={`ri-arrow-${isBoardExpanded ? 'down' : 'right'}-s-line SD-expandIcon`}></i>
                                             </button>
                                             {isBoardExpanded && (
                                                 <div className="SD-submenu">
                                                     {boardCategories.map((category) => (
                                                         <button type="button" key={category.code}
                                                            className={`SD-submenuItem ${isPathActive(`/board?category=${category.code}`) ? 'is-active' : ''}`}
                                                            onClick={() => handleNavigation(`/board?category=${category.code}`)}
                                                            data-analytics-id={`nav_board_${category.code}`}
                                                            data-analytics-type="nav_item"
                                                            data-analytics-title={`게시판: ${category.name}`}
                                                            data-analytics-section="side_drawer_dynamic"
                                                         >
                                                             <i className={getIconForCategory(category.code)}></i>
                                                             <span className="manual-label-wrapper">
                                                                 <span className="translated-part">{getCategoryEn(category.code, category.name)}</span>
                                                                 <span className="fixed-part ko" translate="no">{category.name}</span>
                                                                 <span className="fixed-part en" translate="no">{getCategoryEn(category.code, category.name)}</span>
                                                             </span>
                                                         </button>
                                                     ))}
                                                     <button type="button" className={`SD-submenuItem ${isPathActive('/board?category=history') ? 'is-active' : ''}`}
                                                        onClick={() => {
                                                            if (isLegacyIOS()) {
                                                                alert('알림: 구형 기기에서는 라이브러리 기능이 작동하지 않습니다.');
                                                                return;
                                                            }
                                                            handleNavigation('/board?category=history');
                                                        }}
                                                        data-analytics-id="nav_board_history"
                                                        data-analytics-type="nav_item"
                                                        data-analytics-title="게시판: 라이브러리"
                                                        data-analytics-section="side_drawer_dynamic"
                                                     >
                                                         <i className="ri-book-mark-line"></i>
                                                         <span className="manual-label-wrapper">
                                                             <span className="translated-part">Library</span>
                                                             <span className="fixed-part ko" translate="no">라이브러리</span>
                                                             <span className="fixed-part en" translate="no">Library</span>
                                                         </span>
                                                     </button>
                                                     <button type="button" className={`SD-submenuItem ${isPathActive('/board?category=dev-log') ? 'is-active' : ''}`}
                                                        onClick={() => handleNavigation('/board?category=dev-log')}
                                                        data-analytics-id="nav_board_devlog"
                                                        data-analytics-type="nav_item"
                                                        data-analytics-title="게시판: 개발일지"
                                                        data-analytics-section="side_drawer_dynamic"
                                                     >
                                                         <i className="ri-code-box-line"></i>
                                                         <span className="manual-label-wrapper">
                                                             <span className="translated-part">Dev Log</span>
                                                             <span className="fixed-part ko" translate="no">개발일지</span>
                                                             <span className="fixed-part en" translate="no">Dev Log</span>
                                                         </span>
                                                     </button>
                                                 </div>
                                             )}
                                         </div>
                                     );
                                 }

                                 if (item.children?.length) {
                                     const isExpanded = item.path === '/my-activities' ? isActivitiesExpanded : true;
                                     const toggleExpanded = () => {
                                         if (item.path === '/my-activities') {
                                             setIsActivitiesExpanded(prev => !prev);
                                         }
                                     };

                                     return (
                                         <div key={`${sectionIdx}-${itemIdx}`}>
                                             <button type="button" className={menuItemClass(item.path, 'SD-isExpandable')} aria-expanded={isExpanded} onClick={toggleExpanded}>
                                                 <i className={item.icon}></i>
                                                 <span className="SD-menuCopy">
                                                     <span className="manual-label-wrapper">
                                                         <span className="translated-part">{MENU_LABELS_EN[item.title] || item.title}</span>
                                                         <span className="fixed-part ko" translate="no">{item.title}</span>
                                                         <span className="fixed-part en" translate="no">{MENU_LABELS_EN[item.title] || item.title}</span>
                                                     </span>
                                                     <small>{item.desc}</small>
                                                 </span>
                                                 <i className={`ri-arrow-${isExpanded ? 'down' : 'right'}-s-line SD-expandIcon`}></i>
                                             </button>
                                             {isExpanded && (
                                                 <div className="SD-submenu">
                                                     {item.children.map((child) => (
                                                         <button type="button"
                                                             key={child.path}
                                                             disabled={item.path === '/my-activities' && !isAuthCheckComplete}
                                                             className={`SD-submenuItem ${isPathActive(child.path) ? 'is-active' : ''}`}
                                                             onClick={() => handleNavigation(child.path)}
                                                             data-analytics-id={`nav_${child.path.replace(/[^a-zA-Z0-9]+/g, '_')}`}
                                                             data-analytics-type="nav_item"
                                                             data-analytics-title={`메뉴: ${child.title}`}
                                                             data-analytics-section="side_drawer_dynamic"
                                                         >
                                                             <i className={child.icon}></i>
                                                             <span className="manual-label-wrapper">
                                                                 <span className="translated-part">{MENU_LABELS_EN[child.title] || child.title}</span>
                                                                 <span className="fixed-part ko" translate="no">{child.title}</span>
                                                                 <span className="fixed-part en" translate="no">{MENU_LABELS_EN[child.title] || child.title}</span>
                                                             </span>
                                                         </button>
                                                     ))}
                                                 </div>
                                             )}
                                         </div>
                                     );
                                 }
 
                                 // 일반 메뉴 항목
                                 return (
                                     <button type="button" key={`${sectionIdx}-${itemIdx}`}
                                        className={menuItemClass(item.path)}
                                        onClick={() => handleNavigation(item.path)}
                                        data-analytics-id={`nav_${item.path.replace(/\//g, '_')}`}
                                        data-analytics-type="nav_item"
                                        data-analytics-title={`메뉴: ${item.title}`}
                                        data-analytics-section="side_drawer_dynamic"
                                     >
                                         <i className={item.icon}></i>
                                         <span className="SD-menuCopy">
                                             <span className="manual-label-wrapper">
                                                 <span className="translated-part">{MENU_LABELS_EN[item.title] || item.title}</span>
                                                 <span className="fixed-part ko" translate="no">{item.title}</span>
                                                 <span className="fixed-part en" translate="no">{MENU_LABELS_EN[item.title] || item.title}</span>
                                             </span>
                                             <small>{item.desc}</small>
                                         </span>
                                     </button>
                                 );
                             })}
                         </div>
                     ))}

                 <div className="SD-footer">
                     {user && (
                         <button className="SD-logoutBtn" 
                             onClick={handleLogout}
                             data-analytics-id="logout"
                             data-analytics-type="action"
                             data-analytics-title="로그아웃"
                             data-analytics-section="side_drawer_footer"
                         >
                             <i className="ri-logout-box-r-line"></i>
                             <span className="manual-label-wrapper">
                                 <span className="translated-part">Logout</span>
                                 <span className="fixed-part ko" translate="no">로그아웃</span>
                                 <span className="fixed-part en" translate="no">Logout</span>
                             </span>
                         </button>
                     )}
                     <MobileLogViewer placement="drawer" />
                     <div className="SD-version">v{__APP_VERSION__}</div>
                 </div>
                 </nav>
             </div>
        </div>,
        document.body
    );
 }
