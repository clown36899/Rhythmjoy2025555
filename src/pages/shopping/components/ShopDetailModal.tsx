import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import type { Shop } from '../page';
import { useModalHistory } from '../../../hooks/useModalHistory';
import { useAuth } from '../../../contexts/AuthContext';
import ShopEditModal from './ShopEditModal';
import './shopdetailmodal.css';

interface ShopDetailModalProps {
    shop: Shop;
    isOpen: boolean;
    onClose: () => void;
    onUpdate: () => void;
    isFavorite?: boolean;
    onToggleFavorite?: (shopId: number, e?: React.MouseEvent) => void;
}

export default function ShopDetailModal({ shop, isOpen, onClose, onUpdate, isFavorite = false, onToggleFavorite }: ShopDetailModalProps) {
    const { user, isAdmin } = useAuth();
    const [showEditModal, setShowEditModal] = useState(false);

    // Enable mobile back gesture to close modal
    useModalHistory(isOpen, onClose);

    const closeButton = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!isOpen) return;
        const trigger = document.activeElement;
        closeButton.current?.focus({ preventScroll: true });
        return () => {
            if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
        };
    }, [isOpen]);

    if (!isOpen) return null;

    const featuredItems = (shop.featured_items || []).filter(item => item.item_name);

    const handleEdit = () => {
        setShowEditModal(true);
    };

    const handleEditSuccess = () => {
        setShowEditModal(false);
        onUpdate();
        onClose();
    };

    return createPortal(
        <>
            <div className="shop-modal-overlay" onClick={onClose}>
                <div className="shop-modal-content" role="dialog" aria-modal="true" aria-label={shop.name}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={event => {
                        if (showEditModal) return;
                        if (event.key === 'Escape') {
                            event.stopPropagation();
                            onClose();
                        }
                        if (event.key !== 'Tab') return;
                        const targets = event.currentTarget.querySelectorAll<HTMLElement>('button, a[href]');
                        const first = targets[0];
                        const last = targets[targets.length - 1];
                        if (event.target === (event.shiftKey ? first : last)) {
                            event.preventDefault();
                            (event.shiftKey ? last : first).focus();
                        }
                    }}>
                    <div className="shop-modal-actions">
                        {((shop.user_id && user && user.id === shop.user_id) || isAdmin) && (
                            <button onClick={handleEdit} className="shop-modal-edit" title="수정하기">
                                <i className="ri-pencil-line" aria-hidden="true" /> 수정
                            </button>
                        )}
                        {onToggleFavorite && (
                            <button
                                onClick={(e) => onToggleFavorite(shop.id, e)}
                                className="shop-modal-favorite"
                                aria-pressed={isFavorite}
                                aria-label={`${shop.name} 찜`}
                                title={isFavorite ? "즐겨찾기 해제" : "즐겨찾기 추가"}
                            >
                                <i className={isFavorite ? "ri-star-fill" : "ri-star-line"} aria-hidden="true" /> 찜
                            </button>
                        )}
                        <button ref={closeButton} type="button" onClick={onClose} className="shop-modal-close" aria-label="닫기">
                            <i className="ri-close-line" aria-hidden="true" />
                        </button>
                    </div>

                    {/* Shop Header */}
                    <div className="shop-modal-header">
                        {shop.logo_url && (
                            <img src={shop.logo_url} alt="" className="shop-modal-logo" draggable={false}
                                onError={event => { event.currentTarget.hidden = true; }} />
                        )}
                        <div className="shop-modal-header-text">
                            <h2 className="shop-modal-title">{shop.name}</h2>
                            {shop.description && (
                                <p className="shop-modal-description">{shop.description}</p>
                            )}
                        </div>
                    </div>

                    {/* Website Link */}
                    <a
                        href={shop.website_url} draggable={false}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shop-modal-website-btn"
                    >
                        <i className="ri-external-link-line"></i>
                        쇼핑몰 방문하기
                    </a>

                    {/* Featured Products Section */}
                    {featuredItems.length > 0 && (
                        <div className="shop-modal-product-section">
                            <div className={`shop-modal-products-grid ${featuredItems.length === 1 ? 'single' : 'multi'}`}>
                                {featuredItems.map((item, index) => {
                                    return (
                                        <a
                                            key={item.id || index}
                                            href={item.item_link || shop.website_url} draggable={false}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="shop-modal-product-card"
                                        >
                                            {item.item_image_url && (
                                                <img
                                                    src={item.item_image_url}
                                                    alt=""
                                                    draggable={false}
                                                    onError={event => { event.currentTarget.hidden = true; }}
                                                    className="shop-modal-product-image"
                                                />
                                            )}
                                            <div className="shop-modal-product-info">
                                                <h4 className="shop-modal-product-name">{item.item_name}</h4>
                                                {item.item_price != null && (
                                                    <p className="shop-modal-product-price">
                                                        {item.item_price.toLocaleString()}원
                                                    </p>
                                                )}
                                                <span className="shop-modal-product-link-text">
                                                    상품 보러가기 <i className="ri-arrow-right-line"></i>
                                                </span>
                                            </div>
                                        </a>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Edit Modal */}
            <ShopEditModal
                isOpen={showEditModal}
                onClose={() => setShowEditModal(false)}
                onSuccess={handleEditSuccess}
                shopId={shop.id}
            />
        </>,
        document.body
    );
}
