import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { GuestView } from '../src/features/guests/GuestView';
import { NotificationProvider } from '../src/context/NotificationContext';
import { api } from '../src/services/api';
import type { GuestSyncSummary, GuestVisit } from '../src/types';

const guest: GuestVisit = {
  id: 'guest-1',
  syncFingerprint: 'fingerprint-1',
  timestamp: '2026-11-27T09:00:00.000Z',
  timestampRaw: '27/11/2026 09:00',
  guestName: 'SITI AMINAH',
  officerName: 'Petugas ULP',
  phone: '08123456789',
  customerId: '512300001234',
  purpose: 'Keluhan token meteran',
  source: 'google_form',
};

const guestSyncSummary: GuestSyncSummary = {
  totalFetched: 0,
  fetchedCount: 0,
  insertedCount: 0,
  duplicateCount: 0,
  duplicateSkipped: 0,
  duplicatesInFile: 0,
  existingDuplicateCount: 0,
  invalidCount: 0,
  rejectedCount: 0,
  invalidRows: [],
  invalidRowsTruncated: false,
  imageFetchedCount: 0,
  imageStoredCount: 0,
  imageFailedCount: 0,
  imageSkippedCount: 0,
  imageDeferredCount: 0,
  lastSyncTime: '2026-11-27T09:00:00.000Z',
};

function guestList(items: GuestVisit[] = [guest]) {
  return {
    success: true as const,
    status: 'success' as const,
    message: '',
    data: {
      items,
      pagination: {
        page: 1,
        limit: 10,
        totalItems: items.length,
        totalPages: 1,
      },
    },
  };
}

describe('Halaman Daftar Tamu', () => {
  it('menampilkan satu daftar tamu dengan kolom sesuai ground truth', async () => {
    vi.spyOn(api, 'getGuests').mockResolvedValue(guestList());

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={vi.fn()} />
      </NotificationProvider>,
    );

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());
    expect(
      screen.getByRole('heading', { name: /Daftar Tamu ULP Labuhan \(1 Data\)/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sinkronkan GForm/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Unduh File/ })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Waktu Kunjungan' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Nama Tamu' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Nama Petugas' })).toBeInTheDocument();
    expect(screen.getByText('Petugas ULP')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'No. HP' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'ID Pelanggan' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Keperluan / Keluhan' })).toBeInTheDocument();
  });

  it('menampilkan tanda hubung untuk data lama yang belum memiliki nama petugas', async () => {
    vi.spyOn(api, 'getGuests').mockResolvedValue(
      guestList([{ ...guest, officerName: null }]),
    );

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={vi.fn()} />
      </NotificationProvider>,
    );

    const guestRow = await screen.findByRole('row', { name: /SITI AMINAH/ });
    expect(within(guestRow).getAllByRole('cell')[3]).toHaveTextContent('-');
  });

  it('menampilkan waktu kunjungan sesuai format Google Form, bukan ISO mentah', async () => {
    vi.spyOn(api, 'getGuests').mockResolvedValue(guestList());

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={vi.fn()} />
      </NotificationProvider>,
    );

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());
    expect(screen.getByText('27/11/2026 09:00')).toBeInTheDocument();
    expect(screen.queryByText('2026-11-27T09:00:00.000Z')).toBeNull();
  });

  it('tetap read-only dan tidak memuat data pelanggan ke halaman tamu', async () => {
    vi.spyOn(api, 'getGuests').mockResolvedValue(guestList());
    const getCustomers = vi.spyOn(api, 'getCustomers').mockResolvedValue({
      success: true,
      status: 'success',
      message: '',
      data: {
        items: [],
        pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 },
      },
    });

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={vi.fn()} />
      </NotificationProvider>,
    );

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Impor File/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Tambah/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Hapus/ })).toBeNull();
    expect(screen.queryByText('Data Pelanggan')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(getCustomers).not.toHaveBeenCalled();
  });

  it('menyinkronkan data tamu hanya lewat endpoint sinkronisasi', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getGuests').mockResolvedValue(guestList());
    const syncGuests = vi.spyOn(api, 'syncGuests').mockResolvedValue({
      success: true,
      status: 'success',
      message: 'Data tamu berhasil disinkronkan.',
      data: guestSyncSummary,
    });

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={vi.fn()} />
      </NotificationProvider>,
    );

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Sinkronkan GForm/ }));

    await waitFor(() => expect(syncGuests).toHaveBeenCalledTimes(1));
  });

  it('menampilkan jumlah foto gagal dan ditunda tanpa membocorkan kode internal', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getGuests').mockResolvedValue(guestList());
    const summaryWithInternalCode = {
      ...guestSyncSummary,
      totalFetched: 7,
      insertedCount: 2,
      duplicateSkipped: 4,
      rejectedCount: 1,
      imageFetchedCount: 4,
      imageStoredCount: 1,
      imageFailedCount: 2,
      imageDeferredCount: 1,
      imageErrorCode: 'IMAGE_STORAGE_ERROR',
    };
    vi.spyOn(api, 'syncGuests').mockResolvedValue({
      success: true,
      status: 'success',
      message: 'Data tamu berhasil disinkronkan.',
      data: summaryWithInternalCode,
    });

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={vi.fn()} />
      </NotificationProvider>,
    );

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Sinkronkan GForm/ }));

    expect(
      await screen.findByRole('region', { name: 'Ringkasan Sinkronisasi Tamu' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('guest-record-fetched-count')).toHaveTextContent('7');
    expect(screen.getByTestId('guest-record-inserted-count')).toHaveTextContent('2');
    expect(screen.getByTestId('guest-record-duplicate-count')).toHaveTextContent('4');
    expect(screen.getByTestId('guest-record-rejected-count')).toHaveTextContent('1');
    expect(screen.getByTestId('guest-image-failed-count')).toHaveTextContent('2');
    expect(screen.getByTestId('guest-image-deferred-count')).toHaveTextContent('1');
    expect(screen.getByText('Foto gagal: 2.')).toBeInTheDocument();
    expect(screen.getByText('Foto ditunda: 1.')).toBeInTheDocument();
    expect(screen.queryByText('IMAGE_STORAGE_ERROR')).toBeNull();
    expect(document.body).not.toHaveTextContent('IMAGE_STORAGE_ERROR');
  });

  it('mengekspor data tamu lewat endpoint ekspor tamu', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getGuests').mockResolvedValue(guestList());
    const exportGuests = vi.spyOn(api, 'exportGuests').mockResolvedValue();
    const onOpenExportModal = vi.fn();

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={onOpenExportModal} />
      </NotificationProvider>,
    );

    await waitFor(() => expect(screen.getByText('SITI AMINAH')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Unduh File/ }));

    expect(onOpenExportModal).toHaveBeenCalledWith('tamu');
    expect(exportGuests).not.toHaveBeenCalled();
  });

  it('menampilkan foto privat sebagai thumbnail dan membuka lalu menutup pratinjaunya', async () => {
    const user = userEvent.setup();
    const guestWithImage: GuestVisit = {
      ...guest,
      hasImage: true,
      imageCount: 1,
      images: [
        {
          url: '/api/v1/guests/guest-1/image/0',
          name: 'dokumentasi.png',
          mimeType: 'image/png',
          size: 8,
        },
      ],
      imageStatus: 'available',
    };
    vi.spyOn(api, 'getGuests').mockResolvedValue(guestList([guestWithImage]));

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={vi.fn()} />
      </NotificationProvider>,
    );

    const thumbnail = await screen.findByRole('img', {
      name: 'Foto dokumentasi SITI AMINAH',
    });
    expect(thumbnail).toHaveAttribute('src', guestWithImage.images?.[0]?.url ?? '');

    await user.click(
      screen.getByRole('button', {
        name: 'Lihat 1 foto dokumentasi SITI AMINAH',
      }),
    );
    expect(
      screen.getByRole('dialog', { name: /Foto Dokumentasi — SITI AMINAH/ }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Tutup pratinjau foto tamu' }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: /Foto Dokumentasi — SITI AMINAH/ }),
      ).toBeNull(),
    );
  });

  it('menampilkan badge jumlah dan navigasi untuk tamu dengan beberapa foto', async () => {
    const user = userEvent.setup();
    const guestWithImages: GuestVisit = {
      ...guest,
      hasImage: true,
      imageCount: 2,
      images: [
        { url: '/api/v1/guests/guest-1/image/0', name: 'satu.png' },
        { url: '/api/v1/guests/guest-1/image/1', name: 'dua.png' },
      ],
      imageStatus: 'available',
    };
    vi.spyOn(api, 'getGuests').mockResolvedValue(guestList([guestWithImages]));

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={vi.fn()} />
      </NotificationProvider>,
    );

    await screen.findByRole('img', { name: 'Foto dokumentasi SITI AMINAH' });
    // Badge jumlah foto tampil pada thumbnail.
    expect(screen.getByText('2')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: 'Lihat 2 foto dokumentasi SITI AMINAH',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: /Foto Dokumentasi — SITI AMINAH/,
    });
    expect(dialog).toHaveTextContent('(1/2)');

    await user.click(
      screen.getByRole('button', { name: 'Foto dokumentasi berikutnya' }),
    );
    const preview = screen.getByRole('img', {
      name: /Foto dokumentasi SITI AMINAH 2/,
    });
    expect(preview).toHaveAttribute('src', '/api/v1/guests/guest-1/image/1');
  });

  it('menampilkan status Belum Ada Foto ketika tamu tidak membawa foto', async () => {
    vi.spyOn(api, 'getGuests').mockResolvedValue(
      guestList([{ ...guest, imageStatus: 'none' }]),
    );

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={vi.fn()} />
      </NotificationProvider>,
    );

    expect(await screen.findByText('Belum Ada Foto')).toBeInTheDocument();
    expect(screen.queryByText('Gagal Diambil')).toBeNull();
    expect(
      screen.queryByRole('img', { name: 'Foto dokumentasi SITI AMINAH' }),
    ).toBeNull();
  });

  it('menampilkan status Gagal Diambil ketika tidak ada foto yang tersimpan', async () => {
    vi.spyOn(api, 'getGuests').mockResolvedValue(
      guestList([
        {
          ...guest,
          hasImage: false,
          imageCount: 0,
          images: [],
          imageStatus: 'failed',
        },
      ]),
    );

    render(
      <NotificationProvider>
        <GuestView onOpenExportModal={vi.fn()} />
      </NotificationProvider>,
    );

    expect(await screen.findByText('Gagal Diambil')).toBeInTheDocument();
    expect(screen.queryByText('Belum Ada Foto')).toBeNull();
    expect(
      screen.queryByRole('img', { name: 'Foto dokumentasi SITI AMINAH' }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: /foto dokumentasi SITI AMINAH/ }),
    ).toBeNull();
    expect(
      screen.queryByRole('dialog', { name: /Foto Dokumentasi — SITI AMINAH/ }),
    ).toBeNull();
  });
});
