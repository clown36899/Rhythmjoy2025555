import { useState, useEffect, useRef } from 'react';
import { cafe24 } from '../../../lib/cafe24Client';
import MyImpactCard from '../../user/components/MyImpactCard';
import type { Event as Cafe24Event } from '../../../lib/cafe24Client';
import type { StandardBoardPost } from '../../../types/board';
import SwingSceneStats from './SwingSceneStats';
import MonthlyWebzine from './MonthlyBillboard/MonthlyWebzine';
import LocalLoading from '../../../components/LocalLoading';
import './StatsModal.css';
import '../../../components/ReportControls.css';


interface StatsModalProps {
    isOpen: boolean;
    onClose: () => void;
    userId: string | undefined;
    initialTab?: 'my' | 'scene' | 'monthly';
}



interface UserProfile {
    profile_image: string | null;
    nickname: string | null;
}

export default function StatsModal({ isOpen, onClose, userId, initialTab = 'my' }: StatsModalProps) {
    const [events, setEvents] = useState<Cafe24Event[]>([]);
    const [posts, setPosts] = useState<StandardBoardPost[]>([]);
    const [favoriteEvents, setFavoriteEvents] = useState<Cafe24Event[]>([]);
    const [favoritePosts, setFavoritePosts] = useState<StandardBoardPost[]>([]);
    const [loading, setLoading] = useState(true);
    const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
    const [activeTab, setActiveTab] = useState<'my' | 'scene' | 'monthly'>('my');
    const hasUserStats = Boolean(userId);
    const [scenePanel, setScenePanel] = useState('summary');



    // Tab refs for measuring actual dimensions
    const tabRefs = useRef<{ [key: string]: HTMLElement | null }>({});
    const [indicatorStyle, setIndicatorStyle] = useState({ left: '0px', width: '0px' });

    // Update indicator position based on active tab
    useEffect(() => {
        const activeTabElement = tabRefs.current[activeTab];
        if (activeTabElement) {
            const { offsetLeft, offsetWidth } = activeTabElement;
            setIndicatorStyle({
                left: `${offsetLeft}px`,
                width: `${offsetWidth}px`
            });
        }
    }, [activeTab]);

    useEffect(() => {
        if (isOpen) {
            setActiveTab(!hasUserStats && initialTab === 'my' ? 'scene' : initialTab);
        }
    }, [isOpen, initialTab, hasUserStats]);

    const handleTabChange = (tab: 'my' | 'scene' | 'monthly') => {
        if (tab === 'my' && !hasUserStats) return;
        if (tab === activeTab) return;
        setActiveTab(tab);
    };



    useEffect(() => {
        if (isOpen) {
            fetchStatsData();
            // [Standard Fix] Lock both html and body to prevent background scroll-chaining
            document.documentElement.classList.add('modal-open');
        } else {
            document.documentElement.classList.remove('modal-open');
        }
        return () => {
            document.documentElement.classList.remove('modal-open');
        };
    }, [isOpen, userId]);

    const fetchStatsData = async () => {
        if (!userId) {
            setEvents([]);
            setPosts([]);
            setFavoriteEvents([]);
            setFavoritePosts([]);
            setUserProfile(null);
            setLoading(false);
            return;
        }
        setLoading(true);
        try {
            const [eventsRes, postsRes, userRes, favEventsRes, favPostsRes] = await Promise.all([
                cafe24.from('events').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
                cafe24.from('board_posts').select('*, prefix:board_prefixes(*)').eq('user_id', userId).order('created_at', { ascending: false }),
                cafe24.from('board_users').select('profile_image, nickname').eq('user_id', userId).maybeSingle(),
                cafe24.from('event_favorites').select('events(*)').eq('user_id', userId).order('created_at', { ascending: false }).limit(50),
                cafe24.from('board_post_favorites').select('board_posts(*, prefix:board_prefixes(*))').eq('user_id', userId).order('created_at', { ascending: false }).limit(50)
            ]);

            if (eventsRes.data) setEvents(eventsRes.data);
            if (postsRes.data) {
                const profileImage = userRes.data?.profile_image || null;
                const normalizedPosts = postsRes.data.map((post: any) => ({
                    ...post,
                    prefix: Array.isArray(post.prefix) ? post.prefix[0] : post.prefix,
                    author_profile_image: profileImage
                }));
                setPosts(normalizedPosts as StandardBoardPost[]);
            }
            if (userRes.data) setUserProfile(userRes.data);

            if (favEventsRes.data) {
                const extracted = favEventsRes.data.map((f: any) => f.events).filter(Boolean) as unknown as Cafe24Event[];
                setFavoriteEvents(extracted);
            }
            if (favPostsRes.data) {
                const profileImage = userRes.data?.profile_image || null;
                const extracted = favPostsRes.data
                    .map((f: any) => f.board_posts)
                    .filter(Boolean)
                    .map((post: any) => ({
                        ...post,
                        prefix: Array.isArray(post.prefix) ? post.prefix[0] : post.prefix,
                        author_profile_image: profileImage,
                        comment_count: post.comment_count || 0,
                        likes: post.likes || 0
                    })) as StandardBoardPost[];
                setFavoritePosts(extracted);
            }
        } catch (error) {
            console.error('[StatsModal] Error fetching data:', error);
        } finally {
            setLoading(false);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="stats-modal-overlay" onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
        }}>


            <div className={`stats-modal ${activeTab === 'monthly' || activeTab === 'scene' ? 'wide-mode' : ''}`}>
                <button onClick={onClose} className="close-btn" aria-label="게시물 통계 닫기">
                    <i className="ri-close-line close-icon"></i>
                </button>

                <div className="tabs-header">
                    <div className="tabs-container">
                        <button type="button"
                            ref={(el) => { tabRefs.current['my'] = el; }}
                            aria-pressed={activeTab === 'my'} onClick={() => handleTabChange('my')}
                            className={`tab-item ${activeTab === 'my' ? 'active' : ''} ${!hasUserStats ? 'disabled' : ''}`}
                            aria-disabled={!hasUserStats}
                            title={!hasUserStats ? '로그인 후 이용 가능' : undefined}
                        >
                            내 활동
                        </button>
                        <button type="button"
                            ref={(el) => { tabRefs.current['scene'] = el; }}
                            aria-pressed={activeTab === 'scene'} onClick={() => handleTabChange('scene')}
                            className={`tab-item ${activeTab === 'scene' ? 'active' : ''}`}
                        >
                            스윙씬 통계
                            <span className="badge-beta">서버 기준</span>
                        </button>
                        <button type="button"
                            ref={(el) => { tabRefs.current['monthly'] = el; }}
                            aria-pressed={activeTab === 'monthly'} onClick={() => handleTabChange('monthly')}
                            className={`tab-item ${activeTab === 'monthly' ? 'active' : ''}`}
                        >
                            월간 빌보드
                        </button>
                        <div className="tab-indicator" style={{
                            '--indicator-left': indicatorStyle.left,
                            '--indicator-width': indicatorStyle.width
                        } as React.CSSProperties}></div>
                    </div>
                    {/* Portal Target for Scene Stats Header Controls (Desktop) */}
                    <div id="stats-header-portal-target"></div>
                </div>

                {loading ? (
                    <LocalLoading size="lg" />
                ) : (
                    <div
                        className={`content-area ${activeTab === 'monthly' || activeTab === 'scene' ? 'wide-content' : ''}`}
                    >
                        <div className={`tab-content ${activeTab === 'my' ? 'active' : ''}`}>
                            <MyImpactCard
                                user={{ id: userId, ...userProfile }}
                                posts={posts}
                                events={events}
                                favoriteEvents={favoriteEvents}
                                favoritePosts={favoritePosts}
                                initialExpanded={true}
                            />

                            <div className="info-box">
                                <h4 className="info-title">
                                    <i className="ri-information-line"></i> 노출 상태 안내
                                </h4>
                                <div className="info-content">
                                    <p className="info-text">⏰ <strong>행사 및 강습</strong>: 이미 시작했거나 날짜가 지난 일정은 메인 화면에서 자동으로 내려가며, 통계에서는 '종료됨'으로 표시됩니다.</p>
                                    <p className="info-text">📝 <strong>게시판 글</strong>: 자유게시판 등에 올린 글은 삭제하지 않는 한 언제나 '노출 중' 상태를 유지합니다.</p>
                                </div>
                            </div>

                            <p className="footer-text">
                                상세한 활동 내역은 마이페이지의 '통계' 탭에서 확인하실 수 있습니다.
                            </p>
                        </div>

                        <div className={`tab-content tab-content-full ${activeTab === 'scene' ? 'active' : ''}`} data-scene={scenePanel}>
                            <nav aria-label="스윙씬 통계 항목" className="report-sections">
                                {Object.entries({ summary: '요약', monthly: '월별', types: '유형', genres: '장르', lead: '등록 시점' }).map(([key, label]) =>
                                    <button key={key} type="button" aria-pressed={scenePanel === key} onClick={() => setScenePanel(key)}>{label}</button>)}
                            </nav>
                            <SwingSceneStats />
                        </div>

                        <div className={`tab-content tab-content-full ${activeTab === 'monthly' ? 'active' : ''}`}>
                            <MonthlyWebzine compact />
                        </div>

                    </div>
                )}
            </div>
        </div >
    );
}
