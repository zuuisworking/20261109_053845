import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ModalDetailTrafo } from '../src/components/modals/ModalDetailTrafo';
import { MODAL_OVERLAY_Z_INDEX } from '../src/components/ModalOverlay';
import { api } from '../src/services/api';
import type { Transformer } from '../src/types';

const transformerId = 'trafo-1';

const transformer: Transformer = {
  id: transformerId,
  name: 'ML.255 KM.2',
  feeder: 'KM.2',
  capacity: '100 kVA',
  capacityKva: 100,
  brand: 'Voltra',
  grounding: 'Ada',
  rawCoordinates: '3.666200, 98.666500',
  location: { type: 'Point', coordinates: [98.6665, 3.6662] },
};

function photoFile(
  name = 'foto trafo.png',
  type = 'image/png',
  size = 8,
): File {
  return new File([new Uint8Array(size)], name, { type });
}

function envelope<T>(data: T) {
  return { success: true, status: 'success', message: '', data };
}

function mockTransformer(overrides: Partial<Transformer> = {}) {
  return vi
    .spyOn(api, 'getTransformerById')
    .mockResolvedValue(envelope({ ...transformer, ...overrides }));
}

describe('Dialog Detail Gardu & Foto Trafo', () => {
  it('merender dialog melalui portal di luar container aplikasi', async () => {
    mockTransformer();
    const { container } = render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={vi.fn()}
        onOpenUkurBeban={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('menaruh dialog di atas seluruh layer Leaflet', async () => {
    mockTransformer();
    render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={vi.fn()}
        onOpenUkurBeban={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    const overlay = screen.getByTestId('modal-overlay');

    // Leaflet tertinggi: control container (zoom + atribusi) = 1000.
    expect(Number.parseInt(getComputedStyle(overlay).zIndex, 10)).toBeGreaterThan(1000);
    expect(Number.parseInt(getComputedStyle(overlay).zIndex, 10)).toBe(
      MODAL_OVERLAY_Z_INDEX,
    );
  });

  it('memakai struktur dan urutan ground truth HTML', async () => {
    mockTransformer();
    render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={vi.fn()}
        onOpenUkurBeban={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /ML\.255 KM\.2 \(100 kVA\)/ })).toBeInTheDocument(),
    );

    // 1. Header: judul + subjudul + tombol tutup. Koordinat tampil `long, lat`.
    expect(
      screen.getByText('Penyulang/Kode: KM.2 | Koordinat: 98.6665, 3.6662'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tutup detail trafo' })).toBeInTheDocument();

    // 2. Body: kartu foto dengan dokumentasi ULP Labuhan.
    expect(screen.getByText('Foto Fisik Trafo di Lapangan')).toBeInTheDocument();
    expect(screen.getByAltText(/Dokumentasi gardu trafo/)).toBeInTheDocument();
    expect(screen.getByText('Dokumentasi ULP Labuhan')).toBeInTheDocument();

    // 3. Info bar: koordinat GPS (tautan Google Maps) dan tautan Google My Maps.
    expect(screen.getByText(/Titik Koordinat GPS GIS:/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /98\.6665, 3\.6662/ }),
    ).toHaveAttribute('href', 'https://www.google.com/maps?q=3.6662,98.6665');
    expect(screen.getByRole('link', { name: /Buka Google My Maps/ })).toHaveAttribute(
      'href',
      'https://www.google.com/maps/d/edit?mid=1W2Q_OM3XcDTQjAtgMl-FoEE9HZPTuTM&usp=sharing',
    );

    // 4. Footer: aksi pengukuran dan tombol tutup.
    expect(screen.getByRole('button', { name: 'Input Ukur Beban' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tutup' })).toBeInTheDocument();
  });

  it('menampilkan nilai cadangan "-" untuk data yang kosong', async () => {
    mockTransformer({
      feeder: null,
      capacity: null,
      capacityKva: null,
      rawCoordinates: null,
      location: null,
    });
    render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={vi.fn()}
        onOpenUkurBeban={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(screen.getByText('Penyulang/Kode: - | Koordinat: -')).toBeInTheDocument(),
    );
    expect(screen.getByRole('heading', { name: /ML\.255 KM\.2 \(-\)/ })).toBeInTheDocument();
  });

  it('menutup dialog dengan tombol Escape', async () => {
    const user = userEvent.setup();
    mockTransformer();
    const onClose = vi.fn();

    render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={onClose}
        onOpenUkurBeban={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('menjebak fokus di dalam dialog', async () => {
    const user = userEvent.setup();
    mockTransformer();

    render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={vi.fn()}
        onOpenUkurBeban={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());

    const first = screen.getByRole('button', { name: 'Tutup detail trafo' });
    const last = screen.getByRole('button', { name: 'Tutup' });

    expect(first).toHaveFocus();

    last.focus();
    await user.tab();
    expect(first).toHaveFocus();

    first.focus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
  });

  it('mengembalikan fokus ke pemicu saat dialog ditutup', async () => {
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();

    mockTransformer();
    const { unmount } = render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={vi.fn()}
        onOpenUkurBeban={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    unmount();

    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it('mengunci scroll halaman selama dialog terbuka', async () => {
    mockTransformer();
    const { unmount } = render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={vi.fn()}
        onOpenUkurBeban={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    expect(document.body.style.overflow).toBe('hidden');

    unmount();
    expect(document.body.style.overflow).not.toBe('hidden');
  });

  it('membuka modal pengukuran beban dari dialog detail', async () => {
    const user = userEvent.setup();
    mockTransformer();
    const onClose = vi.fn();
    const onOpenUkurBeban = vi.fn();

    render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={onClose}
        onOpenUkurBeban={onOpenUkurBeban}
      />,
    );

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Input Ukur Beban' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenUkurBeban).toHaveBeenCalledWith(transformerId);
  });

  it('menampilkan pesan error ketika data trafo gagal dimuat', async () => {
    vi.spyOn(api, 'getTransformerById').mockRejectedValue(new Error('Trafo tidak ditemukan.'));

    render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={vi.fn()}
        onOpenUkurBeban={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Trafo tidak ditemukan.'));
    expect(screen.getByRole('button', { name: 'Input Ukur Beban' })).toBeDisabled();
  });

  it('mengganti foto lama melalui aksi Ganti Foto dan menyegarkan data detail', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    mockTransformer({
      hasImage: true,
      imageUrl: '/api/v1/transformers/trafo-1/image/old',
    });
    const uploadTransformerImage = vi
      .spyOn(api, 'uploadTransformerImage')
      .mockResolvedValue(
        envelope({
          ...transformer,
          hasImage: true,
          imageUrl: '/api/v1/transformers/trafo-1/image/new',
        }),
      );

    render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={vi.fn()}
        onOpenUkurBeban={vi.fn()}
        onChanged={onChanged}
      />,
    );

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    const file = photoFile();
    const input = document.getElementById('detail-trafo-photo-input');
    expect(input).not.toBeNull();
    await user.upload(input as HTMLInputElement, file);

    await waitFor(() => expect(uploadTransformerImage).toHaveBeenCalledTimes(1));
    expect(uploadTransformerImage).toHaveBeenCalledWith(transformerId, file);
    expect(
      screen.getByRole('img', { name: 'Dokumentasi gardu trafo ML.255 KM.2' }),
    ).toHaveAttribute('src', '/api/v1/transformers/trafo-1/image/new');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('meminta konfirmasi sebelum menghapus foto dan baru menghapus setelah konfirmasi', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    mockTransformer({
      hasImage: true,
      imageUrl: '/api/v1/transformers/trafo-1/image',
    });
    const deleteTransformerImage = vi
      .spyOn(api, 'deleteTransformerImage')
      .mockResolvedValue(envelope({ id: transformerId, deleted: true }));

    render(
      <ModalDetailTrafo
        trafoId={transformerId}
        onClose={vi.fn()}
        onOpenUkurBeban={vi.fn()}
        onChanged={onChanged}
      />,
    );

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Hapus Foto' }));

    expect(deleteTransformerImage).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Konfirmasi Hapus Foto' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Konfirmasi Hapus Foto' }));

    await waitFor(() => expect(deleteTransformerImage).toHaveBeenCalledWith(transformerId));
    expect(onChanged).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Hapus Foto' })).toBeNull(),
    );
    expect(screen.getByText('Dokumentasi ULP Labuhan')).toBeInTheDocument();
  });
});
