import React, { useState, useEffect } from 'react';
import { cafe24 } from '../../lib/cafe24Client';
import { useAuth } from '../../contexts/AuthContext';
import VenueRegistrationModal from '../practice/components/VenueRegistrationModal';
import VenueDetailModal from '../practice/components/VenueDetailModal';
import VenueMapView from '../practice/components/VenueMapView';
import { useSetPageAction } from '../../contexts/PageActionContext';
import './places.css';

const mapProviders = [
    ['kakao', '카카오', 'ri-road-map-line'],
    ['naver', '네이버', 'ri-map-pin-2-fill'],
    ['google', '구글', 'ri-google-fill'],
] as const;

export interface Venue {
    id: string;
    category: string;
    name: string;
    address: string;
    phone: string;
    description: string;
    website_url: string;
    map_url: string;
    images?: unknown;
    user_id: string;
    created_at: string;
}

export default function PlacesPage() {
    const { user, isAdmin } = useAuth();
    const [places, setPlaces] = useState<Venue[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editTargetId, setEditTargetId] = useState<string | null>(null);
    const [filterCategory, setFilterCategory] = useState<string>('스윙바');
    const [selectedVenueId, setSelectedVenueId] = useState<string | null>(null);
    const [viewMode, setViewMode] = useState<'list' | 'map'>('map');
    const [regionFilter, setRegionFilter] = useState<'all' | 'seoul' | 'other'>('seoul');

    const fetchPlaces = async () => {
        setLoading(true);
        setLoadFailed(false);
        try {
            const { data, error } = await cafe24
                .from('venues')
                .select('*')
                .order('name', { ascending: true });

            if (error) throw error;
            setPlaces(data || []);
        } catch {
            setLoadFailed(true);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchPlaces();
    }, []);

    // 동적으로 존재하는 카테고리 추출 ('연습실', '스윙바' 등)
    const allCategories = Array.from(new Set(places.map(place => place.category))).filter(Boolean).sort();

    useSetPageAction(React.useMemo(() => ({
        icon: 'ri-add-line',
        label: '장소 추가',
        requireAuth: true,
        onClick: () => {
            setEditTargetId(null);
            setIsModalOpen(true);
        }
    }), []));

    // 필터링된 배열 계산
    const categoryFiltered = filterCategory === '전체'
        ? places
        : places.filter(place => place.category === filterCategory);

    const SEOUL_KEYWORDS = ['서울', '서울시', '종로구', '중구', '용산구', '성동구', '광진구', '동대문구', '중랑구', '성북구', '강북구', '도봉구', '노원구', '은평구', '서대문구', '마포구', '양천구', '강서구', '구로구', '금천구', '영등포구', '동작구', '관악구', '서초구', '강남구', '송파구', '강동구'];
    const isSeoul = (addr: string | undefined) => !!addr && SEOUL_KEYWORDS.some(k => addr.trim().startsWith(k));

    const filteredPlaces = categoryFiltered.filter(place => {
        if (regionFilter === 'seoul') return isSeoul(place.address);
        if (regionFilter === 'other') return place.address?.trim() && !isSeoul(place.address);
        return true;
    });
    const seoulCount = categoryFiltered.filter(place => isSeoul(place.address)).length;
    const otherRegionCount = categoryFiltered.filter(place => place.address?.trim() && !isSeoul(place.address)).length;

    // Mirror the registration dialog's owner/admin guard before opening it.
    const canEdit = (place: Venue) => Boolean(user && (isAdmin || !place.user_id || place.user_id === user.id));

    const getThumbnail = (place: Venue): string => {
        if (!place.images) return '';
        try {
            const parsed = typeof place.images === 'string' ? JSON.parse(place.images) : place.images;
            if (Array.isArray(parsed) && parsed.length > 0) {
                const first = parsed[0];
                return typeof first === 'string' ? first : first?.thumb || first?.thumbnail || first?.url || first?.medium || first?.full || '';
            }
        } catch {
            return '';
        }
        return '';
    };

    return (
        <div className="places-page-glass-container">
            <div className="places-filters">
                <div className="places-category-filter" role="group" aria-label="장소 분류">
                    {['전체', ...allCategories].map(category => (
                        <button
                            key={category}
                            aria-pressed={filterCategory === category}
                            onClick={() => setFilterCategory(category)}
                        >
                            {category}
                            <span>{category === '전체' ? places.length : places.filter(p => p.category === category).length}</span>
                        </button>
                    ))}
                </div>
                <div className="places-view-controls">
                    <div className="places-view-toggle" role="group" aria-label="보기 방식">
                        <button
                            aria-pressed={viewMode === 'list'}
                            onClick={() => setViewMode('list')}
                            aria-label="장소 리스트 보기"
                        >
                            <i className="ri-list-check" aria-hidden="true" /> 리스트
                        </button>
                        <button
                            aria-pressed={viewMode === 'map'}
                            onClick={() => setViewMode('map')}
                            aria-label="장소 지도 보기"
                        >
                            <i className="ri-map-2-line" aria-hidden="true" /> 지도
                        </button>
                    </div>
                    <div className="places-region-filter" role="group" aria-label="지역">
                        {(['all', 'seoul', 'other'] as const).map(region => (
                            <button
                                key={region}
                                aria-pressed={regionFilter === region}
                                onClick={() => setRegionFilter(region)}
                            >
                                {region === 'all' ? '전체' : region === 'seoul' ? '서울' : '기타'}
                                <span>{region === 'all' ? categoryFiltered.length : region === 'seoul' ? seoulCount : otherRegionCount}</span>
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            <div className={`places-results-layout ${viewMode === 'map' ? 'is-map' : 'is-list'}`}>
                {viewMode === 'map' && !loading && !loadFailed && filteredPlaces.length > 0 && (
                    <div className="places-map-panel">
                        <VenueMapView
                            venues={filteredPlaces}
                            onVenueClick={(id) => setSelectedVenueId(id)}
                        />
                    </div>
                )}

                {loading ? (
                    <div className="places-glass-loading" role="status">
                        <i className="ri-map-pin-time-line" aria-hidden="true" />
                        <p>장소 정보를 불러오는 중입니다...</p>
                    </div>
                ) : loadFailed ? (
                    <div className="places-glass-empty" role="alert">
                        <i className="ri-wifi-off-line" aria-hidden="true" />
                        <p>장소를 불러오지 못했습니다.</p>
                        <button onClick={fetchPlaces}>다시 시도</button>
                    </div>
                ) : filteredPlaces.length === 0 ? (
                    <div className="places-glass-empty">
                        <i className="ri-map-pin-line" aria-hidden="true" />
                        <h3>등록된 장소가 없습니다</h3>
                        {places.length > 0 && (
                            <button onClick={() => { setRegionFilter('all'); setFilterCategory('전체'); }}>
                                전체 장소 보기
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="places-glass-grid" key={filterCategory + regionFilter + viewMode} role="region" aria-label={`장소 ${filteredPlaces.length}곳`}>
                        {filteredPlaces.map((place) => {
                            const thumb = getThumbnail(place);
                            let parsedMapUrls = { kakao: '', naver: '', google: '' };
                            if (typeof place.map_url === 'string' && place.map_url) {
                                if (place.map_url.startsWith('{')) {
                                    try {
                                        parsedMapUrls = JSON.parse(place.map_url);
                                    } catch {
                                        parsedMapUrls = { kakao: '', naver: '', google: '' };
                                    }
                                } else if (/google|maps\.app\.goo\.gl/i.test(place.map_url)) {
                                    parsedMapUrls.google = place.map_url;
                                } else if (/naver/i.test(place.map_url)) {
                                    parsedMapUrls.naver = place.map_url;
                                } else {
                                    parsedMapUrls.kakao = place.map_url;
                                }
                            }

                            return (
                                <article key={place.id} className="places-card">
                                    <button className="places-open" onClick={() => setSelectedVenueId(place.id)}
                                        aria-label={`${place.name} 상세 보기`}>
                                        <span className="places-photo">
                                            <i className="ri-map-pin-2-line" aria-hidden="true" />
                                            {thumb && (
                                                <img src={thumb} alt="" draggable={false} loading="lazy"
                                                    onError={(e) => { e.currentTarget.hidden = true; }} />
                                            )}
                                        </span>
                                        <span className="places-caption">
                                            <strong>{place.name}</strong>
                                            <span className="places-location">
                                                {filterCategory === '전체' && <span>{place.category}</span>}
                                                {place.address?.trim() && <span title={place.address}>
                                                    {place.address.trim().split(/\s+/).slice(0, 2).join(' ')}
                                                </span>}
                                            </span>
                                        </span>
                                    </button>
                                    <div className="places-directions">
                                        {mapProviders.map(([provider, title, icon]) => {
                                            const url = parsedMapUrls[provider];
                                            const href = typeof url === 'string' && url.trim();
                                            return href && /^https?:\/\//i.test(href) && (
                                                <a key={provider} href={href} target="_blank" rel="noopener noreferrer"
                                                    draggable={false} aria-label={`${place.name} ${title} 지도`}>
                                                    <i className={icon} aria-hidden="true" />{title}
                                                </a>
                                            );
                                        })}
                                        {canEdit(place) && (
                                            <button onClick={() => { setEditTargetId(place.id); setIsModalOpen(true); }}
                                                aria-label={`${place.name} 수정`}>
                                                <i className="ri-pencil-line" aria-hidden="true" />수정
                                            </button>
                                        )}
                                    </div>
                                </article>
                            )
                        })}
                    </div>
                )}
            </div>

            {/* 장소 상세 모달 */}
            {selectedVenueId && (
                <VenueDetailModal
                    venueId={selectedVenueId}
                    onClose={() => setSelectedVenueId(null)}
                    onEdit={places.some(place => place.id === selectedVenueId && canEdit(place)) ? () => {
                        setEditTargetId(selectedVenueId);
                        setSelectedVenueId(null);
                        setIsModalOpen(true);
                    } : undefined}
                />
            )}

            {/* 기존 카카오 방식의 장소 등록/수정 모달 활용 */}
            {isModalOpen && (
                <VenueRegistrationModal
                    isOpen={isModalOpen}
                    onClose={() => { setIsModalOpen(false); setEditTargetId(null); }}
                    onVenueCreated={fetchPlaces}
                    onVenueDeleted={fetchPlaces}
                    editVenueId={editTargetId}
                />
            )}
        </div>
    );
}
