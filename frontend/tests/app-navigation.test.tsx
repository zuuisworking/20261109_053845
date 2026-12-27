import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { api } from '../src/services/api';

vi.mock('../src/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: {
      id: 'admin-1',
      adminId: 'A001',
      username: 'operator',
      fullName: null,
      email: null,
      avatar: '',
      role: 'admin',
    },
    loading: false,
    login: vi.fn(),
    logout: vi.fn(),
    clearSession: vi.fn(),
    updateUser: vi.fn(),
  }),
}));

vi.mock('../src/features/dashboard/DashboardView', () => ({
  DashboardView: () => <div data-testid="dashboard-view">Ringkasan dashboard</div>,
}));

function emptyList() {
  return {
    success: true as const,
    status: 'success' as const,
    message: '',
    data: {
      items: [],
      pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 },
    },
  };
}

describe('Navigasi halaman aplikasi', () => {
  it('membuka halaman Data Pelanggan dan Daftar Tamu secara terpisah', async () => {
    const user = userEvent.setup();
    const getGuests = vi.spyOn(api, 'getGuests').mockResolvedValue(emptyList());
    const getCustomers = vi.spyOn(api, 'getCustomers').mockResolvedValue(emptyList());

    render(<App />);

    await screen.findByRole('link', { name: 'Dashboard SIGAP' });

    expect(screen.getByRole('main')).toHaveClass('p-4', 'sm:p-6');

    await user.click(screen.getByRole('link', { name: 'Data Pelanggan' }));
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: /Data Pelanggan ULP Labuhan \(0 Data\)/ }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByRole('button', { name: /Semua Pelanggan/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Impor File/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Unduh File/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sinkronkan GForm/ })).toBeNull();
    expect(getCustomers).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('link', { name: 'Daftar Tamu' }));
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: /Daftar Tamu ULP Labuhan \(0 Data\)/ }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: /Sinkronkan GForm/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Impor File/ })).toBeNull();
    expect(getGuests).toHaveBeenCalledTimes(1);
  });

  it('menampilkan Manajemen Trafo sebagai satu halaman dengan tiga filter', async () => {
    const user = userEvent.setup();

    render(<App />);
    await screen.findByRole('link', { name: 'Dashboard SIGAP' });

    await user.click(screen.getByRole('link', { name: 'Manajemen Trafo' }));

    await waitFor(() =>
      expect(
        screen.getByRole('heading', {
          level: 3,
          name: /Manajemen Titik Trafo & Kapasitas ULP Labuhan/,
        }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: /Semua Data Trafo/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Data Trafo Pincang/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Data Trafo Overload/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /submenu/i })).toBeNull();
  });
});
