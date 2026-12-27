import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Sidebar } from '../src/components/layout/Sidebar';

describe('Navigasi sidebar SIGAP', () => {
  it('menampilkan Manajemen Trafo sebagai satu entri tanpa submenu', () => {
    render(
      <Sidebar collapsed={false} activePage="dashboard" onNavigatePage={vi.fn()} />,
    );

    expect(screen.getAllByRole('link', { name: 'Manajemen Trafo' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /submenu/i })).toBeNull();
    expect(screen.queryByText('Semua Data Trafo')).toBeNull();
    expect(screen.queryByText('Data Trafo Pincang')).toBeNull();
    expect(screen.queryByText('Data Trafo Overload')).toBeNull();
  });

  it('menampilkan Data Pelanggan dan Daftar Tamu sebagai menu terpisah', async () => {
    const user = userEvent.setup();
    const onNavigatePage = vi.fn();

    render(
      <Sidebar collapsed={false} activePage="dashboard" onNavigatePage={onNavigatePage} />,
    );

    const pelanggan = screen.getByRole('link', { name: 'Data Pelanggan' });
    const tamu = screen.getByRole('link', { name: 'Daftar Tamu' });

    expect(pelanggan).toBeInTheDocument();
    expect(tamu).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Data Pelanggan & Tamu' })).toBeNull();

    await user.click(pelanggan);
    expect(onNavigatePage).toHaveBeenCalledWith('pelanggan');

    await user.click(tamu);
    expect(onNavigatePage).toHaveBeenCalledWith('tamu');
  });

  it('menandai hanya halaman aktif dengan aria-current', () => {
    render(
      <Sidebar collapsed={false} activePage="tamu" onNavigatePage={vi.fn()} />,
    );

    expect(screen.getByRole('link', { name: 'Daftar Tamu' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Manajemen Trafo' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('memakai sidebar ringkas pada mobile dan penuh mulai breakpoint sm', () => {
    render(
      <Sidebar collapsed={false} activePage="dashboard" onNavigatePage={vi.fn()} />,
    );

    const sidebar = screen.getByRole('navigation').closest('aside');
    expect(sidebar).toHaveClass('w-20', 'sm:w-64');
    expect(screen.getByText('Data Pelanggan')).toHaveClass('hidden', 'sm:inline');
  });

  it('tetap dapat dipakai saat sidebar dikecilkan', () => {
    render(
      <Sidebar collapsed activePage="dashboard" onNavigatePage={vi.fn()} />,
    );

    expect(screen.getByRole('link', { name: 'Dashboard SIGAP' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manajemen Trafo' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Data Pelanggan' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Daftar Tamu' })).toBeInTheDocument();
  });
});
