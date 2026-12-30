import { useState } from 'react';
import type { Shop } from '../page';
import ShopDetailModal from './ShopDetailModal';
import './shopcard.css';

interface ShopCardProps {
  shop: Shop;
  onUpdate: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: (shopId: number, e?: React.MouseEvent) => void;
}

export default function ShopCard({ shop, onUpdate, isFavorite = false, onToggleFavorite }: ShopCardProps) {
  const [showModal, setShowModal] = useState(false);
  const items = (shop.featured_items || []).filter(item => item.item_name);
  const photo = items.find(item => item.item_image_url)?.item_image_url;
  const shopHost = (() => {
    try {
      return new URL(shop.website_url).hostname.replace(/^www\./, '');
    } catch {
      return '외부 링크';
    }
  })();

  return (
    <>
      <article className="shopcard-banner">
        <button
          className="shopcard-open"
          type="button"
          onClick={() => setShowModal(true)}
          aria-label={`${shop.name} 상세 보기`}
          aria-haspopup="dialog"
          data-analytics-id={shop.id}
          data-analytics-type="shop"
          data-analytics-title={shop.name}
          data-analytics-section="shopping_list"
        >
          <span className="shopcard-image-section">
            <i className="ri-store-2-line" aria-hidden="true" />
            {shop.logo_url && (
              <img className="shopcard-banner-image" src={shop.logo_url} alt="" draggable={false}
                loading="lazy" onError={event => { event.currentTarget.hidden = true; }} />
            )}
            {photo && (
              <img className="shopcard-item-photo" src={photo} alt="" draggable={false}
                loading="lazy" onError={event => { event.currentTarget.hidden = true; }} />
            )}
          </span>
          <span className="shopcard-content-section">
            <strong className="shopcard-banner-title">{shop.name}</strong>
            <span className="shopcard-host">{shopHost}</span>
            {shop.description && <span className="shopcard-banner-desc">{shop.description}</span>}
          </span>
        </button>
        <div className="shopcard-footer">
          {onToggleFavorite && (
            <button type="button" className="shopcard-favorite-btn"
              onClick={(e) => onToggleFavorite(shop.id, e)}
              aria-label={`${shop.name} 찜`} aria-pressed={isFavorite}
              title={isFavorite ? "즐겨찾기 해제" : "즐겨찾기 추가"}>
              <i className={isFavorite ? "ri-star-fill" : "ri-star-line"} aria-hidden="true" />
            </button>
          )}
          <span className="shopcard-product-count">
            {items.length > 0 && <><i className="ri-price-tag-3-line" aria-hidden="true" /> 상품 {items.length}개</>}
          </span>
          <a className="shopcard-visit-link" href={shop.website_url} draggable={false}
            target="_blank" rel="noopener noreferrer" aria-label={`${shop.name} 방문`}>
            방문 <i className="ri-external-link-line" aria-hidden="true" />
          </a>
        </div>
      </article>

      <ShopDetailModal
        shop={shop}
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        onUpdate={onUpdate}
        isFavorite={isFavorite}
        onToggleFavorite={onToggleFavorite}
      />
    </>
  );
}
