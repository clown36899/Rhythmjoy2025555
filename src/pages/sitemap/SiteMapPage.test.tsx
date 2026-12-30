import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { SITE_MENU_SECTIONS } from '../../config/menuConfig';
import SiteMapPage from './SiteMapPage';

const state = vi.hoisted(() => ({
    user: null as { id: string } | null,
    isAdmin: false,
    isAuthCheckComplete: true,
    isLoading: false,
    hiddenItemIds: [] as string[],
}));

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => state }));
vi.mock('../../hooks/useTempoToolVisibilitySettings', async importOriginal => ({
    ...await importOriginal<typeof import('../../hooks/useTempoToolVisibilitySettings')>(),
    useTempoToolVisibilitySettings: () => ({ settings: state, isLoading: state.isLoading }),
}));

describe('SiteMapPage', () => {
    beforeEach(() => {
        state.user = null;
        state.isAdmin = false;
        state.isLoading = false;
        state.hiddenItemIds = [];
    });
    afterEach(cleanup);

    it('opens the existing login prompt for a guest instead of redirecting an activity visit home', async () => {
        const onLogin = vi.fn();
        window.addEventListener('openLoginModal', onLogin, { once: true });
        render(<MemoryRouter><SiteMapPage /></MemoryRouter>);
        const activity = screen.getByRole('button', { name: /내 활동/ });
        activity.focus();
        await userEvent.setup().keyboard('{Enter}');
        expect(onLogin).toHaveBeenCalledOnce();
        expect(screen.queryByRole('link', { name: '등록한 강습' })).toBeNull();
        expect(screen.getByRole('link', { name: /내 즐겨찾기/ })).toHaveAttribute('href', '/?view=favorites');
    });

    it('uses the menu destinations and the registered child routes for a signed-in visitor', () => {
        state.user = { id: 'visitor' };
        render(<MemoryRouter><SiteMapPage /></MemoryRouter>);
        const links = screen.getAllByRole('link');
        const knownPaths = SITE_MENU_SECTIONS.flatMap(section => section.items.flatMap(item =>
            [item.path, ...(item.children || []).map(child => child.path)]));
        expect(links.map(link => link.getAttribute('href')).sort()).toEqual(knownPaths.sort());
        expect(links.every(link => link.draggable === false)).toBe(true);
    });

    it('keeps hidden menu items out of the public index and retains administrator access', () => {
        state.isLoading = true;
        const element = () => <MemoryRouter><SiteMapPage /></MemoryRouter>;
        const { rerender } = render(element());
        expect(screen.queryByRole('link', { name: /쇼핑/ })).toBeNull();
        state.isLoading = false;
        state.hiddenItemIds = ['shopping'];
        rerender(element());
        expect(screen.queryByRole('link', { name: /쇼핑/ })).toBeNull();
        expect(screen.getByRole('link', { name: /안내/ })).toHaveAttribute('href', '/guide');
        state.isAdmin = true;
        rerender(element());
        expect(screen.getByRole('link', { name: /쇼핑/ })).toHaveAttribute('href', '/shopping');
    });
});
