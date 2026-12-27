import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { NotificationProvider } from '../src/context/NotificationContext';
import { TransformerManagementView } from '../src/features/transformers/TransformerManagementView';
import { api } from '../src/services/api';
import type { Transformer } from '../src/types';

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'admin' } }),
}));

const transformer: Transformer = {
  id: 'transformer-1',
  name: 'ML.255 KM.2',
  feeder: 'KM.2',
  capacity: '160 kVA',
  capacityKva: 160,
  brand: 'Siemens',
  grounding: 'Pentanahan langsung',
  location: { type: 'Point', coordinates: [98.675804, 3.65562] },
  rawCoordinates: '3,655620, 98,675804',
  updatedAtDate: '2026-11-27',
  updatedTimeStr: '09:00',
};

function listResponse(items: Transformer[], totalItems = items.length) {
  return {
    success: true as const,
    status: 'success' as const,
    message: '',
    data: {
      items,
      pagination: {
        page: 1,
        limit: 100,
        totalItems,
        totalPages: 1,
      },
      counts: {
        total: 1238,
        analyzable: 1200,
        notAnalyzable: 38,
        pincang: 42,
        overload: 17,
      },
    },
  };
}

function renderView(props: Partial<React.ComponentProps<typeof TransformerManagementView>> = {}) {
  const defaultProps: React.ComponentProps<typeof TransformerManagementView> = {
    currentView: 'semua',
    period: 'wbp',
    onChangeView: vi.fn(),
    onChangePeriod: vi.fn(),
    onOpenDetailModal: vi.fn(),
    onOpenBebanModal: vi.fn(),
    onOpenTambahModal: vi.fn(),
    onOpenEditModal: vi.fn(),
    onOpenImportModal: vi.fn(),
    onOpenExportModal: vi.fn(),
  };

  return render(
    <NotificationProvider>
      <TransformerManagementView {...defaultProps} {...props} />
    </NotificationProvider>,
  );
}

describe('Layout Manajemen Trafo sesuai ground truth', () => {
  it('menampilkan judul, pencarian, dan tombol aksi dalam satu kartu', async () => {
    vi.spyOn(api, 'getTransformers').mockResolvedValue(listResponse([transformer]));

    renderView();

    await waitFor(() => expect(screen.getByText('ML.255 KM.2')).toBeInTheDocument());
    expect(
      screen.getByRole('heading', {
        name: /Manajemen Titik Trafo & Kapasitas ULP Labuhan \(1 Data\)/,
      }),
    ).toBeInTheDocument();
    // Deskripsi/subtitle dihapus sesuai permintaan customer.
    expect(
      screen.queryByText('Data sinkronisasi lengkap dari Google My Maps dan file Excel/CSV.'),
    ).toBeNull();
    expect(screen.getByPlaceholderText('Cari nama trafo / kapasitas...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Unduh File/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Impor File/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Tambah$/ })).toBeInTheDocument();
  });

  it('menampilkan tiga tab filter beserta jumlah data', async () => {
    vi.spyOn(api, 'getTransformers').mockResolvedValue(listResponse([transformer]));

    renderView();

    await waitFor(() => expect(screen.getByText('ML.255 KM.2')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Semua Data Trafo/ })).toHaveTextContent('1.238');
    expect(screen.getByRole('button', { name: /Data Trafo Pincang/ })).toHaveTextContent('42');
    expect(screen.getByRole('button', { name: /Data Trafo Overload/ })).toHaveTextContent('17');
  });

  it('menampilkan header tabel enam kolom untuk view Semua', async () => {
    vi.spyOn(api, 'getTransformers').mockResolvedValue(listResponse([transformer]));

    renderView();

    await waitFor(() => expect(screen.getByText('ML.255 KM.2')).toBeInTheDocument());
    expect(screen.getByRole('columnheader', { name: 'No' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Label / Nama Trafo' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Kode Penyulang' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Kapasitas' })).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'Titik Koordinat (Long, Lat)' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'Aksi Teknis (Foto & Beban)' }),
    ).toBeInTheDocument();
  });

  it('menampilkan koordinat sebagai long, lat yang ditautkan ke Google Maps', async () => {
    vi.spyOn(api, 'getTransformers').mockResolvedValue(listResponse([transformer]));

    renderView();

    await waitFor(() => expect(screen.getByText('ML.255 KM.2')).toBeInTheDocument());
    const link = screen.getByRole('link', { name: /98\.675804, 3\.65562/ });
    expect(link).toHaveAttribute(
      'href',
      'https://www.google.com/maps?q=3.65562,98.675804',
    );
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('menampilkan aksi teknis berupa tombol teks seperti ground truth', async () => {
    const onOpenDetailModal = vi.fn();
    const onOpenBebanModal = vi.fn();
    const onOpenEditModal = vi.fn();
    vi.spyOn(api, 'getTransformers').mockResolvedValue(listResponse([transformer]));

    renderView({ onOpenDetailModal, onOpenBebanModal, onOpenEditModal });

    await waitFor(() => expect(screen.getByText('ML.255 KM.2')).toBeInTheDocument());
    const foto = screen.getByRole('button', { name: 'Foto Trafo ML.255 KM.2' });
    const beban = screen.getByRole('button', { name: 'Beban RST ML.255 KM.2' });
    const edit = screen.getByRole('button', { name: 'Edit ML.255 KM.2' });

    expect(foto).toHaveTextContent('Foto Trafo');
    expect(beban).toHaveTextContent('Beban RST');
    expect(edit).toHaveTextContent('Edit');
    // Hapus hanya untuk superadmin.
    expect(screen.queryByRole('button', { name: 'Hapus ML.255 KM.2' })).toBeNull();

    await userEvent.setup().click(foto);
    expect(onOpenDetailModal).toHaveBeenCalledWith('transformer-1');
    await userEvent.setup().click(beban);
    expect(onOpenBebanModal).toHaveBeenCalledWith('transformer-1');
    await userEvent.setup().click(edit);
    expect(onOpenEditModal).toHaveBeenCalledWith(transformer);
  });

  it('menampilkan banner analisis dan delapan kolom untuk view Pincang', async () => {
    vi.spyOn(api, 'getTransformerAnomalies').mockResolvedValue(
      listResponse([
        {
          ...transformer,
          analysis: {
            period: 'wbp',
            ir: 84,
            is: 75,
            it: 114,
            inVal: 44,
            iAvg: 91,
            nominalA: 230.9,
            kva: 160,
            unbalance: 22.7,
            loadingPercent: 118.5,
            isPincang: true,
            isOverload: true,
            labelStatus: 'Kritis',
            badgeClass: '',
            rekomendasi: '',
          },
        },
      ]),
    );

    renderView({ currentView: 'pincang' });

    await waitFor(() => expect(screen.getByText('ML.255 KM.2')).toBeInTheDocument());
    expect(screen.getByText(/Filter Aktif: Data Trafo Pincang/)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Incoming WBP \(R \/ S \/ T \/ N\)/ })).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'Ketidakseimbangan (Incoming)' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Update Terbaru' })).toBeInTheDocument();
    expect(screen.getByText('22.7% (Pincang Kritis)')).toBeInTheDocument();
    expect(screen.getByText('27 November 2026')).toBeInTheDocument();
    // Pada view anomali ground truth hanya menyediakan Beban RST dan Foto.
    expect(screen.queryByRole('button', { name: 'Edit ML.255 KM.2' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Foto Trafo ML.255 KM.2' })).toBeInTheDocument();
  });

  it('menampilkan footer pagination dengan pilihan jumlah baris 50 dan 100', async () => {
    vi.spyOn(api, 'getTransformers').mockResolvedValue(listResponse([transformer], 1238));

    renderView();

    await waitFor(() => expect(screen.getByText('ML.255 KM.2')).toBeInTheDocument());
    expect(screen.getByText('Menampilkan 1 - 100 dari 1.238 data')).toBeInTheDocument();
    expect(screen.getByText('Hal 1 / 1')).toBeInTheDocument();
    const pageSize = screen.getByLabelText('Baris:') as HTMLSelectElement;
    expect(pageSize.value).toBe('100');
    expect(
      Array.from(pageSize.options).map((option) => option.value),
    ).toEqual(['50', '100']);
  });

  it('meminta 100 baris per halaman ke API kanonik', async () => {
    const user = userEvent.setup();
    const getTransformers = vi.spyOn(api, 'getTransformers').mockResolvedValue(
      listResponse([transformer]),
    );

    renderView();

    await waitFor(() => expect(getTransformers).toHaveBeenCalledTimes(1));
    expect(getTransformers.mock.calls[0][0]).toMatchObject({ pageSize: 100, view: 'semua' });

    await user.selectOptions(screen.getByLabelText('Baris:'), '50');
    await waitFor(() => expect(getTransformers).toHaveBeenCalledTimes(2));
    expect(getTransformers.mock.calls[1][0]).toMatchObject({ pageSize: 50, page: 1 });
  });
});
