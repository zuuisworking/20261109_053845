import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ModalBebanTrafo } from '../src/components/modals/ModalBebanTrafo';
import { NotificationProvider } from '../src/context/NotificationContext';
import { api } from '../src/services/api';
import type {
  ApiEnvelope,
  Measurement,
  SaveMeasurementRequest,
  Transformer,
  TransformerMeasurements,
} from '../src/types';

const transformerId = 'trafo-1';

const transformer: Transformer = {
  id: transformerId,
  name: 'Trafo Pengukuran',
  feeder: 'FEEDER-01',
  capacity: '100 kVA',
  capacityKva: 100,
  brand: 'Voltra',
  grounding: 'Ada',
};

const measurement: Measurement = {
  id: 'measurement-1',
  transformerId,
  period: 'wbp',
  voltage: { r: 220, s: 221, t: 222 },
  incoming: { r: 10, s: 11, t: 12, n: 1 },
  branches: [
    {
      name: 'Jurusan A',
      r: 1,
      s: 2,
      t: 3,
      n: 1,
      fuse: '10 A',
      note: 'Hasil Ukur Lapangan',
    },
  ],
  measurementDate: '2026-11-26',
  measurementTime: '08:30',
  source: 'manual',
  sourceRecordKey: null,
  createdAt: '2026-11-26T01:30:00.000Z',
  updatedAt: '2026-11-26T01:30:00.000Z',
};

function envelope<T>(data: T): ApiEnvelope<T> {
  return {
    success: true,
    status: 'success',
    message: '',
    data,
  };
}

function mockMeasurementLoads() {
  const getTransformerById = vi
    .spyOn(api, 'getTransformerById')
    .mockResolvedValue(envelope(transformer));
  const getMeasurements = vi
    .spyOn(api, 'getMeasurements')
    .mockResolvedValue(
      envelope<TransformerMeasurements>({
        transformerId,
        wbp: measurement,
        lwbp: null,
      }),
    );
  return { getTransformerById, getMeasurements };
}

function renderBebanModal(onClose = vi.fn(), onSaved = vi.fn()) {
  render(
    <NotificationProvider>
      <ModalBebanTrafo trafoId={transformerId} onClose={onClose} onSaved={onSaved} />
    </NotificationProvider>,
  );
  return { onClose, onSaved };
}

describe('Kontrak pengukuran trafo frontend', () => {
  it('menghidrasi panel analisis dan form dari GET pengukuran kanonis serta metadata trafo', async () => {
    const { getMeasurements } = mockMeasurementLoads();
    renderBebanModal();

    await waitFor(() => expect(getMeasurements).toHaveBeenCalledWith(transformerId));
    await waitFor(() =>
      expect(
        screen.getByRole('heading', {
          name: 'Pengukuran Beban: Trafo Pengukuran (Voltra)',
        }),
      ).toBeInTheDocument(),
    );

    expect(
      screen.getByText(
        'Penyulang: FEEDER-01 | Kapasitas: 100 kVA | Koordinat: -',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('220 / 221 / 222 V')).toBeInTheDocument();
    expect(screen.getByText('Pentanahan: Tersambung (Baik)')).toBeInTheDocument();
    expect(screen.getByText('7.6% (Aman)')).toBeInTheDocument();
    expect(screen.getByText('9.1% (Seimbang)')).toBeInTheDocument();
    expect(screen.getByText('Kapasitas Maks: 144 A')).toBeInTheDocument();
    expect(screen.getByText('1 A')).toBeInTheDocument();
    expect(
      screen.getByText('R:10 | S:11 | T:12 | N:1 A'),
    ).toBeInTheDocument();
    expect(screen.getByText('Beban: 7.6% | Pincang: 9.1%')).toBeInTheDocument();
    expect(screen.getByText('Belum diupdate')).toBeInTheDocument();

    expect(screen.getByLabelText('Periode Pengukuran')).toHaveValue('wbp');
    expect(screen.getByLabelText('Tanggal Update (Tgl / Bln / Thn)')).toHaveValue(
      '2026-11-26',
    );
    expect(screen.getByLabelText('Kondisi Pentanahan')).toHaveValue('Ada');
    expect(screen.getByLabelText('Arus R (A)')).toHaveValue(10);
    expect(screen.getByLabelText('Arus S (A)')).toHaveValue(11);
    expect(screen.getByLabelText('Arus T (A)')).toHaveValue(12);
    expect(screen.getByLabelText('Arus N (A)')).toHaveValue(1);
    expect(screen.getByLabelText('Teg. R-N (V)')).toHaveValue(220);
    expect(screen.getByLabelText('Teg. S-N (V)')).toHaveValue(221);
    expect(screen.getByLabelText('Teg. T-N (V)')).toHaveValue(222);

    expect(screen.getByText('Jurusan A')).toBeInTheDocument();
    expect(screen.getByText('Hasil Ukur Lapangan')).toBeInTheDocument();
    expect(screen.getAllByText('10 A').length).toBeGreaterThan(0);
  });

  it('menulis metadata hanya ketika pentanahan berubah dan mengirim payload PUT kanonis', async () => {
    const user = userEvent.setup();
    mockMeasurementLoads();
    const updateTransformer = vi
      .spyOn(api, 'updateTransformer')
      .mockResolvedValue(envelope({ ...transformer, grounding: 'Putus' }));
    const saveMeasurement = vi
      .spyOn(api, 'saveMeasurement')
      .mockResolvedValue(envelope(measurement));
    const { onClose, onSaved } = renderBebanModal();

    await waitFor(() =>
      expect(screen.getByLabelText('Kondisi Pentanahan')).toHaveValue('Ada'),
    );
    await user.selectOptions(screen.getByLabelText('Kondisi Pentanahan'), 'Putus');
    await user.clear(screen.getByLabelText('Arus R (A)'));
    await user.type(screen.getByLabelText('Arus R (A)'), '20');
    await user.clear(screen.getByLabelText('Teg. R-N (V)'));
    await user.type(screen.getByLabelText('Teg. R-N (V)'), '230');
    await user.click(screen.getByRole('button', { name: 'Simpan' }));

    await waitFor(() => {
      expect(updateTransformer).toHaveBeenCalledWith(transformerId, {
        name: 'Trafo Pengukuran',
        feeder: 'FEEDER-01',
        capacity: '100 kVA',
        capacityKva: 100,
        brand: 'Voltra',
        grounding: 'Putus',
        location: null,
        rawCoordinates: null,
      });
      expect(saveMeasurement).toHaveBeenCalledTimes(1);
    });

    const expectedPayload: SaveMeasurementRequest = {
      period: 'wbp',
      voltage: { r: 230, s: 221, t: 222 },
      incoming: { r: 20, s: 11, t: 12, n: 1 },
      branches: [
        {
          name: 'Jurusan A',
          r: 1,
          s: 2,
          t: 3,
          n: 1,
          fuse: '10 A',
          note: 'Hasil Ukur Lapangan',
        },
      ],
      measurementDate: '2026-11-26',
      measurementTime: '08:30',
    };
    expect(saveMeasurement).toHaveBeenCalledWith(transformerId, expectedPayload);
    expect(saveMeasurement.mock.calls[0][1]).not.toHaveProperty('brand');
    expect(saveMeasurement.mock.calls[0][1]).not.toHaveProperty('grounding');
    expect(saveMeasurement.mock.calls[0][1].branches?.[0]).not.toHaveProperty('nama');
    expect(saveMeasurement.mock.calls[0][1].branches?.[0]).not.toHaveProperty('ket');
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('tidak menulis metadata yang tidak berubah dan tetap menyimpan pengukuran', async () => {
    const user = userEvent.setup();
    mockMeasurementLoads();
    const updateTransformer = vi
      .spyOn(api, 'updateTransformer')
      .mockResolvedValue(envelope(transformer));
    const saveMeasurement = vi
      .spyOn(api, 'saveMeasurement')
      .mockResolvedValue(envelope(measurement));
    renderBebanModal();

    await waitFor(() => expect(screen.getByLabelText('Arus N (A)')).toHaveValue(1));
    await user.click(screen.getByRole('button', { name: 'Simpan' }));

    await waitFor(() => expect(saveMeasurement).toHaveBeenCalledTimes(1));
    expect(updateTransformer).not.toHaveBeenCalled();
  });

  it('menjaga modal terbuka dan melaporkan penyimpanan sebagian jika metadata berhasil tetapi pengukuran gagal', async () => {
    const user = userEvent.setup();
    mockMeasurementLoads();
    vi.spyOn(api, 'updateTransformer').mockResolvedValue(
      envelope({ ...transformer, grounding: 'Putus' }),
    );
    vi.spyOn(api, 'saveMeasurement').mockRejectedValue(
      new Error('Server pengukuran sedang tidak tersedia.'),
    );
    const { onClose, onSaved } = renderBebanModal();

    await waitFor(() =>
      expect(screen.getByLabelText('Kondisi Pentanahan')).toHaveValue('Ada'),
    );
    await user.selectOptions(screen.getByLabelText('Kondisi Pentanahan'), 'Putus');
    await user.click(screen.getByRole('button', { name: 'Simpan' }));

    const warning = await screen.findByRole('alert');
    expect(warning).toHaveTextContent('Penyimpanan sebagian berhasil');
    expect(warning).toHaveTextContent('metadata trafo telah disimpan');
    expect(warning).toHaveTextContent('data pengukuran belum berhasil disimpan');
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Tersimpan' })).not.toBeInTheDocument();
  });

  it('menampilkan detail kanonis dari GET pengukuran tanpa memakai branch legacy', async () => {
    const { getMeasurements } = mockMeasurementLoads();
    renderBebanModal();

    await waitFor(() => expect(getMeasurements).toHaveBeenCalledWith(transformerId));
    await waitFor(() => expect(screen.getByText('Jurusan A')).toBeInTheDocument());
    expect(screen.getByText('Hasil Ukur Lapangan')).toBeInTheDocument();
    expect(screen.getByText('220 / 221 / 222 V')).toBeInTheDocument();
    expect(screen.getAllByText('10 A').length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'Beban Arus (Ampere)' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Uraian Pengukuran' })).toBeInTheDocument();
  });
});
