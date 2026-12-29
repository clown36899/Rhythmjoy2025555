import './VenueTabBar.css';
import { useEffect, useState } from 'react';
import { cafe24 } from '../../../lib/cafe24Client';

export type VenueCategory = string;

interface VenueTabBarProps {
    activeCategory: VenueCategory;
    onCategoryChange: (category: VenueCategory) => void;
    prefixCategories?: VenueCategoryData[];
    excludeCategories?: string[];
}

interface VenueCategoryData {
    id: string;
    label: string;
    icon: string;
}

export default function VenueTabBar({ activeCategory, onCategoryChange, prefixCategories = [], excludeCategories = [] }: VenueTabBarProps) {
    const [categories, setCategories] = useState<VenueCategoryData[]>([]);
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        loadCategories();
    }, []);

    const loadCategories = async () => {
        try {
            // Get unique categories from venues table
            const { data, error } = await cafe24
                .from('venues')
                .select('category')
                .eq('is_active', true)
                .order('display_order', { ascending: true });

            if (error) throw error;

            if (data) {
                // Get unique categories from DB
                const dbCategories = new Set<string>();
                for (const row of data) {
                    if (typeof row.category === 'string' && row.category.trim()) dbCategories.add(row.category);
                }

                // Keep the standard venue categories available even before their first record.
                const defaultCategories = ['연습실', '스윙바', '살사바'];
                const mergedCategories = Array.from(new Set([...defaultCategories, ...dbCategories]));

                // Map to UI format
                const mapped = mergedCategories.map((category) => ({
                    id: category,
                    label: category,
                    icon: getIconForCategory(category)
                }));

                setCategories([...prefixCategories, ...mapped]);
            } else {
                // Fallback: default categories
                console.warn('No venues found, using default categories');
                setCategories([
                    ...prefixCategories,
                    { id: '연습실', label: '연습실', icon: 'ri-music-2-line' },
                    { id: '스윙바', label: '스윙바', icon: 'ri-goblet-line' },
                    { id: '살사바', label: '살사바', icon: 'ri-goblet-line' }
                ]);
            }
        } catch (error) {
            console.error('Failed to load venue categories:', error);
            // Fallback on error
            setCategories([
                ...prefixCategories,
                { id: '연습실', label: '연습실', icon: 'ri-music-2-line' },
                { id: '스윙바', label: '스윙바', icon: 'ri-goblet-line' },
                { id: '살사바', label: '살사바', icon: 'ri-goblet-line' }
            ]);
        } finally {
            setLoading(false);
        }
    };

    const getIconForCategory = (category: string) => {
        switch (category) {
            case '연습실': return 'ri-music-2-line';
            case '스윙바':
            case '살사바': return 'ri-goblet-line';
            default: return 'ri-map-pin-line';
        }
    };

    if (loading) {
        return (
            <div className="venue-tab-bar">
                <div className="venue-tab-scroller">
                    <div className="venue-tab-loading">로딩 중...</div>
                </div>
            </div>
        );
    }

    return (
        <div className="venue-tab-bar">
            <div className="venue-tab-scroller" role="tablist">
                {categories.filter(cat => !excludeCategories.includes(cat.id)).map(cat => (
                    <button
                        key={cat.id}
                        className={`venue-tab-item ${activeCategory === cat.id ? 'active' : ''}`}
                        onClick={() => onCategoryChange(cat.id as VenueCategory)}
                        role="tab"
                        draggable={false}
                        aria-selected={activeCategory === cat.id}
                    >
                        <i className={`${cat.icon} venue-tab-icon`}></i>
                        <span className="venue-tab-label">{cat.label}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}
