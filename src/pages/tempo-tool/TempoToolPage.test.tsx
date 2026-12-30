import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TempoToolPage from './TempoToolPage';

vi.mock('../../contexts/AuthContext', () => ({
    useAuth: () => ({ isAuthCheckComplete: true, isAdmin: false }),
}));

vi.mock('../../hooks/useTempoToolVisibilitySettings', () => ({
    useTempoToolVisibilitySettings: () => ({ settings: {}, isLoading: false }),
    isTempoToolItemHidden: () => false,
}));

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.removeItem('tempo_tool_volume');
});

describe('TempoToolPage playback', () => {
    it.each([false, true])('stops playback at zero BPM even while audio resume is pending (%s)', async (suspended) => {
        vi.useFakeTimers();
        let resume!: () => void;
        const pending = new Promise<void>((resolve) => { resume = resolve; });
        vi.stubGlobal('AudioContext', class {
            state = suspended ? 'suspended' : 'running';
            currentTime = 0;
            async resume() { await pending; this.state = 'running'; }
            close() {}
        });
        localStorage.setItem('tempo_tool_volume', '0');
        render(<TempoToolPage />);
        const bpm = screen.getByRole('slider', { name: 'BPM' });
        const play = screen.getByRole('button', { name: '시작' });
        const initialTimers = vi.getTimerCount();
        fireEvent.change(bpm, { target: { value: '120' } });
        await act(async () => { fireEvent.click(play); });
        if (!suspended) expect(play).toHaveTextContent('정지');

        fireEvent.change(bpm, { target: { value: '0' } });
        await act(async () => { resume(); });
        expect(play).toHaveTextContent('시작');
        expect(play).toBeDisabled();
        expect(vi.getTimerCount()).toBe(initialTimers);
        expect(screen.getByRole('slider', { name: '소리 볼륨 0%' })).toHaveValue('0');

        fireEvent.change(bpm, { target: { value: '110' } });
        await act(async () => { fireEvent.click(play); });
        expect(play).toHaveTextContent('정지');
        fireEvent.click(play);
        expect(vi.getTimerCount()).toBe(initialTimers);
    });
});
