import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ShopCard from './ShopCard';
import ShopDetailModal from './ShopDetailModal';
import type { Shop } from '../page';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null, isAdmin: false }) }));
vi.mock('../../../hooks/useModalHistory', () => ({ useModalHistory: vi.fn() }));
vi.mock('./ShopEditModal', () => ({ default: () => null }));

const shop: Shop = {
  id: 5,
  name: '스윙 가게',
  logo_url: '/logo.webp',
  website_url: 'https://shop.example.com/',
  featured_items: [{
    id: 7, shop_id: 5, item_name: '댄스화', item_image_url: '/shoes.webp',
    item_price: 12000, item_link: 'https://shop.example.com/shoes',
  }],
};

afterEach(cleanup);

describe('shop card controls', () => {
  it('keeps keyboard favorites and external visits separate from opening details', async () => {
    const user = userEvent.setup();
    const favorite = vi.fn();
    render(<ShopCard shop={shop} onUpdate={vi.fn()} onToggleFavorite={favorite} />);
    const star = screen.getByRole('button', { name: '스윙 가게 찜' });
    star.focus();
    await user.keyboard(' ');
    expect(favorite).toHaveBeenCalledTimes(1);
    const visit = screen.getByRole('link', { name: '스윙 가게 방문' });
    const track = vi.fn((event: Event) => event.preventDefault());
    visit.addEventListener('click', track);
    visit.focus();
    await user.keyboard('{Enter}');
    expect(track).toHaveBeenCalledTimes(1);
    expect(visit).toHaveAttribute('href', shop.website_url);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the full item photo and original link, then restores focus on Escape', async () => {
    const user = userEvent.setup();
    render(<ShopCard shop={shop} onUpdate={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: '스윙 가게 상세 보기' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const modal = within(screen.getByRole('dialog'));
    const close = modal.getByRole('button', { name: '닫기' });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    const product = modal.getByRole('link', { name: /댄스화/ });
    expect(product).toHaveFocus();
    expect(product).toHaveAttribute('href', shop.featured_items[0].item_link);
    expect(product.querySelector('img')).toHaveAttribute('draggable', 'false');
    await user.tab();
    expect(close).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('renders store-only detail from a search result without entry-specific controls', () => {
    render(<ShopDetailModal shop={{ ...shop, featured_items: [] }} isOpen onClose={vi.fn()} onUpdate={vi.fn()} />);
    expect(screen.getByRole('link')).toHaveAttribute('href', shop.website_url);
    expect(screen.getByRole('button', { name: '닫기' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /찜|수정/ })).toBeNull();
  });
});
