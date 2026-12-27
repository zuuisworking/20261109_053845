import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ModalTambahEditTrafo from '../src/components/modals/ModalTambahEditTrafo';
import { api } from '../src/services/api';
import type { Transformer } from '../src/types';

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
};

function envelope<T>(data: T) {
  return { success: true, status: 'success', message: '', data };
}

function photoFile(
  name = 'foto trafo.png',
  type = 'image/png',
  size = 8,
): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe('Dialog Tambah / Edit Data Trafo sesuai ground truth', () => {
  it('menampilkan field dan tombol ground truth pada mode tambah', async () => {
    render(
      <ModalTambahEditTrafo mode="tambah" onClose={vi.fn()} onSaved={vi.fn()} />,
    );

    expect(screen.getByRole('heading', { name: 'Tambah Data Trafo' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nama / Label Trafo')).toBeInTheDocument();
    expect(screen.getByLabelText('Kode Penyulang')).toBeInTheDocument();
    expect(screen.getByLabelText('Titik Koordinat (Lat, Long)')).toBeInTheDocument();
    expect(screen.getByLabelText('Kapasitas')).toBeInTheDocument();
    // Field yang tidak ada di ground truth tidak ditampilkan.
    expect(screen.queryByLabelText('Merek')).toBeNull();
    expect(screen.queryByLabelText('Pentanahan')).toBeNull();
    expect(screen.getByRole('button', { name: 'Batal' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Simpan Data Trafo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tutup form trafo' })).toBeInTheDocument();
  });

  it('menampilkan field dan tombol ground truth pada mode edit', () => {
    render(
      <ModalTambahEditTrafo
        mode="edit"
        trafo={transformer}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Edit Data Trafo' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nama / Label Trafo')).toHaveValue('ML.255 KM.2');
    expect(screen.getByLabelText('Kode Penyulang')).toHaveValue('KM.2');
    expect(screen.getByLabelText('Kapasitas')).toHaveValue('160 kVA');
    expect(screen.getByLabelText('Titik Koordinat (Lat, Long)')).toHaveValue(
      '3.65562, 98.675804',
    );
    expect(screen.getByRole('button', { name: 'Simpan Perubahan' })).toBeInTheDocument();
  });

  it('mengirim payload kanonik dan mempertahankan merek serta pentanahan', async () => {
    const user = userEvent.setup();
    const updateTransformer = vi.spyOn(api, 'updateTransformer').mockResolvedValue({
      success: true,
      status: 'success',
      message: '',
      data: transformer,
    });

    render(
      <ModalTambahEditTrafo
        mode="edit"
        trafo={transformer}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => expect(updateTransformer).toHaveBeenCalledTimes(1));
    expect(updateTransformer).toHaveBeenCalledWith('transformer-1', {
      name: 'ML.255 KM.2',
      feeder: 'KM.2',
      capacity: '160 kVA',
      capacityKva: 160,
      brand: 'Siemens',
      grounding: 'Pentanahan langsung',
      location: { type: 'Point', coordinates: [98.675804, 3.65562] },
      rawCoordinates: '3,655620, 98,675804',
    });
  });

  it('menolak penyimpanan tanpa koordinat yang valid', async () => {
    const user = userEvent.setup();
    const createTransformer = vi.spyOn(api, 'createTransformer');

    render(
      <ModalTambahEditTrafo mode="tambah" onClose={vi.fn()} onSaved={vi.fn()} />,
    );

    await user.type(screen.getByLabelText('Nama / Label Trafo'), 'ML.999');
    await user.type(screen.getByLabelText('Kapasitas'), '100 kVA');
    await user.type(screen.getByLabelText('Titik Koordinat (Lat, Long)'), 'bukan-koordinat');
    await user.click(screen.getByRole('button', { name: 'Simpan Data Trafo' }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Format koordinat tidak valid.'),
    );
    expect(createTransformer).not.toHaveBeenCalled();
  });

  it('membuat trafo terlebih dahulu lalu mengunggah foto ke id hasil pembuatan', async () => {
    const user = userEvent.setup();
    const callOrder: string[] = [];
    const onSaved = vi.fn();
    const file = photoFile();

    vi.spyOn(api, 'createTransformer').mockImplementation(async () => {
      callOrder.push('create');
      return envelope({ ...transformer, id: 'transformer-new' });
    });
    const uploadTransformerImage = vi
      .spyOn(api, 'uploadTransformerImage')
      .mockImplementation(async () => {
        callOrder.push('upload');
        return envelope({
          ...transformer,
          id: 'transformer-new',
          hasImage: true,
          imageUrl: '/api/v1/transformers/transformer-new/image',
        });
      });

    render(
      <ModalTambahEditTrafo mode="tambah" onClose={vi.fn()} onSaved={onSaved} />,
    );

    await user.type(screen.getByLabelText('Nama / Label Trafo'), 'ML.999');
    await user.type(screen.getByLabelText('Kapasitas'), '100 kVA');
    await user.type(screen.getByLabelText('Titik Koordinat (Lat, Long)'), '3.65562, 98.675804');
    await user.upload(screen.getByLabelText('Foto Trafo (opsional)'), file);
    await user.click(screen.getByRole('button', { name: 'Simpan Data Trafo' }));

    await waitFor(() => expect(uploadTransformerImage).toHaveBeenCalledTimes(1));
    expect(callOrder).toEqual(['create', 'upload']);
    expect(uploadTransformerImage).toHaveBeenCalledWith('transformer-new', file);
    expect(onSaved).toHaveBeenCalledWith({ photoError: undefined });
  });

  it('menyimpan hasil pembuatan lalu melaporkan kegagalan unggah foto tanpa membatalkan data', async () => {
    const user = userEvent.setup();
    const callOrder: string[] = [];
    const onSaved = vi.fn();

    vi.spyOn(api, 'createTransformer').mockImplementation(async () => {
      callOrder.push('create');
      return envelope({ ...transformer, id: 'transformer-new' });
    });
    vi.spyOn(api, 'uploadTransformerImage').mockImplementation(async () => {
      callOrder.push('upload');
      throw new Error('Foto gagal diunggah.');
    });

    render(
      <ModalTambahEditTrafo mode="tambah" onClose={vi.fn()} onSaved={onSaved} />,
    );

    await user.type(screen.getByLabelText('Nama / Label Trafo'), 'ML.999');
    await user.type(screen.getByLabelText('Kapasitas'), '100 kVA');
    await user.type(screen.getByLabelText('Titik Koordinat (Lat, Long)'), '3.65562, 98.675804');
    await user.upload(screen.getByLabelText('Foto Trafo (opsional)'), photoFile());
    await user.click(screen.getByRole('button', { name: 'Simpan Data Trafo' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(callOrder).toEqual(['create', 'upload']);
    expect(onSaved).toHaveBeenCalledWith({ photoError: 'Foto gagal diunggah.' });
  });

  it('menolak tipe foto yang tidak didukung dan foto yang melebihi 5 MB', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const uploadTransformerImage = vi.spyOn(api, 'uploadTransformerImage');

    render(
      <ModalTambahEditTrafo mode="tambah" onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    const input = screen.getByLabelText('Foto Trafo (opsional)');

    await user.upload(input, photoFile('dokumen.txt', 'text/plain', 4));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Format foto harus JPEG, PNG, atau WebP.',
    );

    await user.upload(input, photoFile('besar.png', 'image/png', 5 * 1024 * 1024 + 1));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ukuran foto maksimal 5 MB.',
    );
    expect(uploadTransformerImage).not.toHaveBeenCalled();
  });

  it('membersihkan foto dan pilihan hapus yang basi ketika data trafo yang diedit berubah', async () => {
    const user = userEvent.setup();
    const updateTransformer = vi
      .spyOn(api, 'updateTransformer')
      .mockResolvedValue(envelope(transformer));
    const uploadTransformerImage = vi.spyOn(api, 'uploadTransformerImage');
    const withPhoto: Transformer = {
      ...transformer,
      hasImage: true,
      imageUrl: '/api/v1/transformers/transformer-1/image',
    };
    const nextTransformer: Transformer = {
      ...transformer,
      id: 'transformer-2',
      name: 'ML.256',
      hasImage: true,
      imageUrl: '/api/v1/transformers/transformer-2/image',
    };
    const finalTransformer: Transformer = {
      ...transformer,
      id: 'transformer-3',
      name: 'ML.257',
      hasImage: true,
      imageUrl: '/api/v1/transformers/transformer-3/image',
    };

    const { rerender } = render(
      <ModalTambahEditTrafo
        mode="edit"
        trafo={withPhoto}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const removePhoto = screen.getByLabelText(
      'Hapus foto lama saat perubahan disimpan',
    ) as HTMLInputElement;
    await user.click(removePhoto);
    expect(removePhoto).toBeChecked();

    rerender(
      <ModalTambahEditTrafo
        mode="edit"
        trafo={nextTransformer}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(
        screen.getByLabelText('Hapus foto lama saat perubahan disimpan'),
      ).not.toBeChecked(),
    );
    await user.upload(screen.getByLabelText('Foto Trafo (opsional)'), photoFile());
    expect(
      screen.getByAltText('Pratinjau foto trafo ML.256'),
    ).toBeInTheDocument();

    rerender(
      <ModalTambahEditTrafo
        mode="edit"
        trafo={finalTransformer}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(screen.queryByAltText('Pratinjau foto trafo ML.256')).toBeNull(),
    );
    await user.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => expect(updateTransformer).toHaveBeenCalledWith(
      'transformer-3',
      expect.any(Object),
    ));
    expect(uploadTransformerImage).not.toHaveBeenCalled();
  });
});
