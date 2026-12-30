import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MediaArchivePage from './MediaArchivePage';

const { openModal, readItems } = vi.hoisted(() => ({ openModal: vi.fn(), readItems: vi.fn() }));

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null, isAdmin: false }) }));
vi.mock('../../../contexts/ModalContext', () => ({ useModalContext: () => ({ openModal }) }));
vi.mock('../../../hooks/useViewTracking', () => ({ incrementTrackedView: vi.fn() }));
vi.mock('../../../lib/cafe24Client', () => ({
  cafe24: {
    from: (table: string) => ({
      select: () => ({
        is: () => ({
          order: () => table === 'sns_media_playlists'
            ? Promise.resolve({ data: [{ id: 'public', name: '공개 폴더' }] })
            : { range: (_from: number, to: number) => to === 199 ? { data: [] } : readItems() },
        }),
      }),
    }),
  },
}));

function renderArchive() {
  return render(<MemoryRouter initialEntries={['/forum/media?analytics=internal']}><MediaArchivePage /></MemoryRouter>);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe('SNS archive', () => {
  it('allows empty playlists to open and asks the visitor to choose a login method before accessing trash', async () => {
    readItems.mockResolvedValue({ data: [] });
    renderArchive();
    await screen.findByText('공개 폴더');
    fireEvent.click(screen.getByRole('button', { name: '휴지통' }));
    expect(openModal).toHaveBeenCalledWith('login', expect.any(Object));
    expect(screen.queryByText('휴지통이 비었습니다')).toBeNull();
  });

  it('distinguishes a failed query from an empty archive and retries the failed read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    readItems.mockResolvedValueOnce({ error: new Error('offline') }).mockResolvedValue({ data: [] });
    renderArchive();
    const retry = await screen.findByRole('button', { name: '다시 시도' });
    expect(screen.queryByText('아직 저장된 영상이 없습니다')).toBeNull();
    fireEvent.click(retry);
    await waitFor(() => expect(readItems).toHaveBeenCalledTimes(2));
    await screen.findByText('공개 폴더');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
