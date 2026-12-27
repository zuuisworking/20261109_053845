import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomerManagementView } from '../src/features/customers/CustomerManagementView';
import { NotificationProvider } from '../src/context/NotificationContext';
import { api } from '../src/services/api';
import type { Customer } from '../src/types';

const { useAuthMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
}));

vi.mock('../src/context/AuthContext', () => ({
  useAuth: useAuthMock,
}));

const customer: Customer = {
  id: 'customer-1',
  customerId: '512300001234',
  name: 'SITI AMINAH',
  tariff: 'B1',
  jenis: 'Pascabayar',
  power: '1.300',
  powerVa: 1300,
  address: 'Jl. Dermaga No. 1',
  feeder: 'KM.2',
};

function customerList(totalItems = 1, page = 1, totalPages = 1) {
  return {
    success: true as const,
    status: 'success' as const,
    message: '',
    data: {
      items: [customer],
      pagination: { page, limit: 10, totalItems, totalPages },
      counts: { total: totalItems, prabayar: 0, pascabayar: totalItems },
    },
  };
}

function renderView(overrides: Partial<React.ComponentProps<typeof CustomerManagementView>> = {}) {
  return render(
    <NotificationProvider>
      <CustomerManagementView
        onOpenTambahModal={vi.fn()}
        onOpenEditModal={vi.fn()}
        onOpenImportModal={vi.fn()}
        onOpenExportModal={vi.fn()}
        {...overrides}
      />
    </NotificationProvider>,
  );
}

describe('Halaman Data Pelanggan', () => {
  beforeEach(() => {
    useAuthMock.mockReturnValue({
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
    });
  });

  it('memuat pelanggan dengan pagination dan pencarian dari server', async () => {
    const user = userEvent.setup();
    const getCustomers = vi
      .spyOn(api, 'getCustomers')
      .mockResolvedValue(customerList(25, 1, 3));

    renderView();

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());
    expect(screen.getByTestId('customer-total')).toHaveTextContent('25');
    expect(getCustomers).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, pageSize: 10, q: '' }),
      expect.any(AbortSignal),
    );

    await user.click(screen.getByRole('button', { name: /Berikutnya/ }));
    await waitFor(() =>
      expect(getCustomers).toHaveBeenCalledWith(
        expect.objectContaining({ page: 2, pageSize: 10, q: '' }),
        expect.any(AbortSignal),
      ),
    );

    await user.type(screen.getByLabelText('Cari ID / nama / alamat pelanggan'), 'SITI');
    await waitFor(
      () =>
        expect(getCustomers).toHaveBeenCalledWith(
          expect.objectContaining({ page: 1, pageSize: 10, q: 'SITI' }),
          expect.any(AbortSignal),
        ),
      { timeout: 1500 },
    );
  });

  it('menampilkan tab kategori, kolom Jenis, Tarif/Daya gabungan, dan tanpa kolom Feeder', async () => {
    const user = userEvent.setup();
    const getCustomers = vi
      .spyOn(api, 'getCustomers')
      .mockResolvedValue(customerList(3, 1, 1));

    renderView();

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());

    // Tab kategori tersedia.
    expect(
      screen.getByRole('button', { name: /Semua Pelanggan/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Pelanggan Prabayar/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Pelanggan Pascabayar/i }),
    ).toBeInTheDocument();

    // Kolom Jenis dan Tarif/Daya.
    expect(screen.getByRole('columnheader', { name: 'Jenis' })).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'Tarif / Daya' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Nama Pemilik' })).toBeInTheDocument();
    expect(screen.getByText('Pascabayar')).toBeInTheDocument();
    expect(screen.getByText('B1 / 1.300 VA')).toBeInTheDocument();

    // Kolom Feeder tidak lagi ditampilkan.
    expect(screen.queryByRole('columnheader', { name: 'Feeder' })).toBeNull();
    expect(screen.queryByText('KM.2')).toBeNull();

    // Mengganti tab memanggil API dengan jenis terkait.
    await user.click(screen.getByRole('button', { name: /Pelanggan Prabayar/i }));
    await waitFor(() =>
      expect(getCustomers).toHaveBeenCalledWith(
        expect.objectContaining({ page: 1, pageSize: 10, q: '', jenis: 'prabayar' }),
        expect.any(AbortSignal),
      ),
    );
  });

  it('menyediakan aksi tambah, impor, ekspor, dan edit', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getCustomers').mockResolvedValue(customerList());
    const onOpenTambahModal = vi.fn();
    const onOpenEditModal = vi.fn();
    const onOpenImportModal = vi.fn();
    const onOpenExportModal = vi.fn();

    renderView({
      onOpenTambahModal,
      onOpenEditModal,
      onOpenImportModal,
      onOpenExportModal,
    });

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Tambah/ }));
    await user.click(screen.getByRole('button', { name: /Impor File/ }));
    await user.click(screen.getByRole('button', { name: /Unduh File/ }));
    await user.click(screen.getByRole('button', { name: 'Edit SITI AMINAH' }));

    expect(onOpenTambahModal).toHaveBeenCalledTimes(1);
    expect(onOpenImportModal).toHaveBeenCalledTimes(1);
    expect(onOpenExportModal).toHaveBeenCalledTimes(1);
    expect(onOpenEditModal).toHaveBeenCalledWith(customer);
  });

  it('menyembunyikan aksi hapus untuk admin', async () => {
    vi.spyOn(api, 'getCustomers').mockResolvedValue(customerList());

    renderView();

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Hapus SITI AMINAH' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit SITI AMINAH' })).toBeInTheDocument();
  });

  it('hanya mengizinkan superadmin menghapus pelanggan', async () => {
    const user = userEvent.setup();
    useAuthMock.mockReturnValue({
      ...useAuthMock(),
      user: {
        id: 'superadmin-1',
        adminId: 'SA001',
        username: 'superadmin',
        fullName: null,
        email: null,
        avatar: '',
        role: 'superadmin',
      },
    });
    vi.spyOn(api, 'getCustomers').mockResolvedValue(customerList());
    const deleteCustomer = vi.spyOn(api, 'deleteCustomer').mockResolvedValue({
      success: true,
      status: 'success',
      message: '',
      data: null,
    });

    renderView();

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Hapus SITI AMINAH' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent('SITI AMINAH');
    await user.click(screen.getByRole('button', { name: 'Ya, Hapus' }));

    await waitFor(() => expect(deleteCustomer).toHaveBeenCalledWith('customer-1'));
  });
});
