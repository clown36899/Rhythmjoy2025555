import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    auth: {
        user: null as { id: string } | null,
        isAdmin: false,
    },
    defaultLayout: {
        pinnedMenuIds: ['home', 'calendar'],
        menuOrderIds: ['home', 'calendar', 'benefits', 'board'],
    },
    userLayout: null as { pinnedMenuIds: string[]; menuOrderIds: string[] } | null,
    markBenefitEventsSeen: vi.fn(),
    freeBoardUnreadCount: 0,
    translate: (value: string) => value,
    modalContext: {
        openModal: vi.fn(),
        closeModal: vi.fn(),
        modalStack: [] as unknown[],
    },
    eventsQuery: { data: [] as unknown[] },
    menuVisibility: {
        settings: { hidden: false, hiddenItemIds: [] as string[] },
        isLoading: false,
        saveSettings: vi.fn(),
    },
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: mocks.translate }),
}));

vi.mock('../../../contexts/AuthContext', () => ({
    useAuth: () => mocks.auth,
}));

vi.mock('../../../contexts/ModalContext', () => ({
    useModalContext: () => mocks.modalContext,
}));

vi.mock('../../../hooks/useHomeMenuLayoutSettings', () => ({
    areHomeMenuLayoutSettingsEqual: vi.fn((left, right) => (
        left?.pinnedMenuIds?.join('|') === right?.pinnedMenuIds?.join('|') &&
        left?.menuOrderIds?.join('|') === right?.menuOrderIds?.join('|')
    )),
    deleteUserHomeMenuLayoutSettings: vi.fn(),
    loadDefaultHomeMenuLayoutSettings: vi.fn(async () => mocks.defaultLayout),
    loadUserHomeMenuLayoutSettings: vi.fn(async () => mocks.userLayout),
    saveHomeMenuLayoutSettings: vi.fn(),
}));

vi.mock('../../../hooks/useBenefitEventsUnreadCount', () => ({
    useBenefitEventsUnreadState: () => ({
        count: 3,
        markAllSeen: mocks.markBenefitEventsSeen,
    }),
}));

vi.mock('../../../hooks/queries/useEventsQuery', () => ({
    useEventsQuery: () => mocks.eventsQuery,
}));

vi.mock('../../../hooks/useTempoToolVisibilitySettings', () => ({
    isTempoToolItemHidden: () => false,
    useTempoToolVisibilitySettings: () => mocks.menuVisibility,
}));

vi.mock('../../../hooks/useFreeBoardUnreadCount', () => ({
    useFreeBoardUnreadCount: () => mocks.freeBoardUnreadCount,
}));

vi.mock('../../../utils/analyticsEvents', () => ({
    trackActivitySuccess: vi.fn(),
}));

import { HomeV2MenuPanel } from './HomeV2MenuPanel';

describe('HomeV2MenuPanel configured quick items', () => {
    beforeEach(() => {
        mocks.auth.user = null;
        mocks.auth.isAdmin = false;
        mocks.defaultLayout.pinnedMenuIds = ['home', 'calendar'];
        mocks.defaultLayout.menuOrderIds = ['home', 'calendar', 'benefits', 'board'];
        mocks.userLayout = null;
        mocks.markBenefitEventsSeen.mockClear();
        mocks.freeBoardUnreadCount = 0;
    });

    it('closes the focused menu with Escape and restores focus without catching keys outside', async () => {
        const keyboard = userEvent.setup();
        render(<MemoryRouter><button>뒤쪽</button><HomeV2MenuPanel /></MemoryRouter>);
        const toggle = await screen.findByRole('button', { name: 'MENU' });
        toggle.focus();
        await keyboard.keyboard('{Enter}');
        const region = document.getElementById(toggle.getAttribute('aria-controls')!);
        expect(region).toHaveClass('home-v2-menu-expanded');
        screen.getByRole('button', { name: '뒤쪽' }).focus();
        await keyboard.keyboard('{Escape}');
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        region!.querySelector<HTMLButtonElement>('button')!.focus();
        await keyboard.keyboard('{Escape}');
        expect(toggle).toHaveFocus();
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(region).not.toBeInTheDocument();
    });

    it('leaves Escape for the top modal or active menu editor', async () => {
        mocks.auth.user = { id: 'editor' };
        const keyboard = userEvent.setup();
        const tree = () => <MemoryRouter><HomeV2MenuPanel /></MemoryRouter>;
        const { rerender } = render(tree());
        const toggle = await screen.findByRole('button', { name: 'MENU' });
        await keyboard.click(toggle);
        mocks.modalContext.modalStack = ['login'];
        try {
            rerender(tree());
            toggle.focus();
            await keyboard.keyboard('{Escape}');
            expect(toggle).toHaveAttribute('aria-expanded', 'true');
        } finally {
            mocks.modalContext.modalStack = [];
        }
        rerender(tree());
        await keyboard.click(screen.getByRole('button', { name: '메뉴 편집' }));
        await keyboard.keyboard('{Escape}');
        expect(screen.getByRole('button', { name: '메뉴 편집 완료' })).toBeVisible();
        expect(mocks.menuVisibility.saveSettings).not.toHaveBeenCalled();
    });

    it('shows a readable private post in the board badge and clears it when the read count changes', async () => {
        mocks.auth = { user: { id: 'admin-reader' }, isAdmin: true };
        mocks.defaultLayout.pinnedMenuIds = ['home', 'board'];
        mocks.freeBoardUnreadCount = 1;
        const { rerender } = render(<MemoryRouter><HomeV2MenuPanel /></MemoryRouter>);
        const boardButton = await screen.findByRole('button', { name: /새 글·댓글 1개/ });
        expect(boardButton.querySelector('.home-v2-menu-unread-badge')).toHaveTextContent('1');
        mocks.freeBoardUnreadCount = 0;
        rerender(<MemoryRouter><HomeV2MenuPanel /></MemoryRouter>);
        expect(boardButton.querySelector('.home-v2-menu-unread-badge')).toBeNull();
    });

    it('does not force an unpinned benefit item into the compact home menu', async () => {
        render(
            <MemoryRouter>
                <HomeV2MenuPanel />
            </MemoryRouter>,
        );

        expect(await screen.findByRole('button', { name: '홈' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /댄스이벤트/ })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /무료,\s*할인 이벤트/ })).not.toBeInTheDocument();
    });

    it('shows the benefit item and its unread count only when it is pinned', async () => {
        const user = userEvent.setup();
        mocks.defaultLayout.pinnedMenuIds = ['home', 'benefits'];
        mocks.defaultLayout.menuOrderIds = ['home', 'benefits', 'calendar', 'board'];

        function BenefitLocation() {
            const location = useLocation();
            return <output data-testid="benefit-location">{location.pathname}{location.search}</output>;
        }
        render(
            <MemoryRouter initialEntries={['/?dance=salsa']}>
                <BenefitLocation />
                <HomeV2MenuPanel />
            </MemoryRouter>,
        );

        const benefitButton = await screen.findByRole('button', {
            name: /무료,\s*할인 이벤트, 새 이벤트 3개/,
        });
        expect(benefitButton.querySelector('.home-v2-menu-unread-badge')).toHaveTextContent('3');

        await user.click(benefitButton);
        await waitFor(() => expect(mocks.markBenefitEventsSeen).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(screen.getByTestId('benefit-location')).toHaveTextContent('/benefit-events?dance=salsa'));
    });

    it('uses the admin default when an authenticated member has no personal layout', async () => {
        mocks.auth.user = { id: 'member-without-layout' };
        mocks.defaultLayout.pinnedMenuIds = ['home', 'benefits'];
        mocks.defaultLayout.menuOrderIds = ['home', 'benefits', 'calendar', 'board'];

        render(
            <MemoryRouter>
                <HomeV2MenuPanel />
            </MemoryRouter>,
        );

        expect(await screen.findByRole('button', {
            name: /무료,\s*할인 이벤트, 새 이벤트 3개/,
        })).toBeInTheDocument();
    });

    it('keeps a member personal layout even when it matches the local fallback layout', async () => {
        mocks.auth.user = { id: 'member-with-personal-layout' };
        mocks.defaultLayout.pinnedMenuIds = ['home', 'calendar', 'benefits'];
        mocks.defaultLayout.menuOrderIds = ['home', 'calendar', 'benefits', 'tempo-tool'];
        mocks.userLayout = {
            pinnedMenuIds: ['tempo-tool'],
            menuOrderIds: ['tempo-tool', 'home', 'calendar', 'benefits'],
        };

        render(
            <MemoryRouter>
                <HomeV2MenuPanel />
            </MemoryRouter>,
        );

        expect(await screen.findByRole('button', { name: 'BPM/메트로놈' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /무료,\s*할인 이벤트/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: '홈' })).not.toBeInTheDocument();
    });
});

function CurrentRoute() {
    const location = useLocation();
    return <output data-testid="genre-route">{location.pathname}{location.search}</output>;
}

it('keeps the selected genre when moving between the existing home and calendar menu items', async () => {
    mocks.auth.user = null;
    mocks.userLayout = null;
    mocks.defaultLayout.pinnedMenuIds = ['home', 'calendar'];
    render(<MemoryRouter initialEntries={['/?dance=salsa']}><HomeV2MenuPanel /><CurrentRoute /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: /댄스이벤트/ }));
    await waitFor(() => expect(screen.getByTestId('genre-route').textContent).toContain('/calendar?'));
    expect(screen.getByTestId('genre-route').textContent).toContain('dance=salsa');
    await userEvent.click(screen.getByRole('button', { name: '홈' }));
    await waitFor(() => expect(screen.getByTestId('genre-route').textContent).toBe('/?dance=salsa'));
});
