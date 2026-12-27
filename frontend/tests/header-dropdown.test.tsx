import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Header } from '../src/components/layout/Header';

vi.mock('../src/context/AuthContext', () => ({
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
    logout: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('../src/context/NotificationContext', () => ({
  useNotification: () => ({ showNotif: vi.fn() }),
}));

function renderHeader() {
  return render(
    <Header
      pageTitle="Dashboard"
      sidebarCollapsed={false}
      onToggleSidebar={vi.fn()}
      onOpenProfileModal={vi.fn()}
      onOpenUsernameModal={vi.fn()}
      onOpenPasswordModal={vi.fn()}
      onOpenRegisterModal={vi.fn()}
    />,
  );
}

describe('Header aplikasi dan dropdown profil', () => {
  it('tidak menampilkan badge Live Monitoring', () => {
    renderHeader();

    expect(screen.queryByText('Live Monitoring')).toBeNull();
    expect(document.querySelector('.pulse-dot')).toBeNull();
  });

  it('menaruh header dan dropdown di atas header tabel lengket', () => {
    render(
      <div>
        <Header
          pageTitle="Manajemen Trafo"
          sidebarCollapsed={false}
          onToggleSidebar={vi.fn()}
          onOpenProfileModal={vi.fn()}
          onOpenUsernameModal={vi.fn()}
          onOpenPasswordModal={vi.fn()}
          onOpenRegisterModal={vi.fn()}
        />
        <table>
          <thead className="sticky top-0 z-10">
            <tr>
              <th>Nama Trafo</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>ML.255 KM.2</td>
            </tr>
          </tbody>
        </table>
      </div>,
    );

    const header = screen.getByRole('banner');
    const stickyHeader = document.querySelector('thead');

    const headerLayer = Number.parseInt(
      (header.className.match(/z-(\d+)/) ?? [])[1] ?? '0',
      10,
    );
    const stickyLayer = Number.parseInt(
      (stickyHeader?.className.match(/z-(\d+)/) ?? [])[1] ?? '0',
      10,
    );

    expect(stickyLayer).toBe(10);
    expect(headerLayer).toBeGreaterThan(stickyLayer);
  });

  it('membuka dan menutup dropdown profil', async () => {
    const user = userEvent.setup();
    renderHeader();

    const trigger = screen.getByRole('button', { name: 'Buka menu profil' });
    await user.click(trigger);

    const menu = screen.getByRole('menu', { name: 'Menu profil' });
    expect(menu).toBeInTheDocument();
    expect(within(menu).getAllByRole('menuitem').length).toBeGreaterThan(0);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    await user.click(document.body);
    expect(screen.queryByRole('menu', { name: 'Menu profil' })).toBeNull();
  });

  it('menutup dropdown dengan Escape dan mengembalikan fokus ke pemicu', async () => {
    const user = userEvent.setup();
    renderHeader();

    const trigger = screen.getByRole('button', { name: 'Buka menu profil' });
    await user.click(trigger);
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('menu', { name: 'Menu profil' })).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('mendukung navigasi keyboard ArrowUp, ArrowDown, Home, dan End', async () => {
    const user = userEvent.setup();
    renderHeader();

    const trigger = screen.getByRole('button', { name: 'Buka menu profil' });
    await user.click(trigger);

    const menu = screen.getByRole('menu', { name: 'Menu profil' });
    const items = within(menu).getAllByRole('menuitem');
    expect(items.length).toBeGreaterThan(3);

    expect(items[0]).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(items[1]).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(items[2]).toHaveFocus();

    await user.keyboard('{ArrowUp}');
    expect(items[1]).toHaveFocus();

    await user.keyboard('{End}');
    expect(items[items.length - 1]).toHaveFocus();

    await user.keyboard('{Home}');
    expect(items[0]).toHaveFocus();
  });
});
