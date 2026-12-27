import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ModalBebanTrafo } from '../src/components/modals/ModalBebanTrafo';
import { NotificationProvider } from '../src/context/NotificationContext';
import { api } from '../src/services/api';
import type {
  ApiEnvelope,
  Measurement,
  Transformer,
  TransformerMeasurements,
} from '../src/types';

const transformerId = 'trafo-1';

const transformer: Transformer = {
  id: transformerId,
  name: 'ML.391',
  feeder: 'PY.2',
  capacity: '50 kVA',
  capacityKva: 50,
  brand: 'Voltra',
  grounding: 'Ada',
  rawCoordinates: '3.694588, 98.676552',
};

const measurement: Measurement = {
  id: 'measurement-1',
  transformerId,
  period: 'wbp',
  voltage: { r: 231, s: 233, t: 230 },
  incoming: { r: 9, s: 0, t: 8, n: 6 },
  branches: [],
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

function mockLoads() {
  vi.spyOn(api, 'getTransformerById').mockResolvedValue(envelope(transformer));
  vi.spyOn(api, 'getMeasurements').mockResolvedValue(
    envelope<TransformerMeasurements>({
      transformerId,
      wbp: measurement,
      lwbp: null,
    }),
  );
}

function renderModal(onClose = vi.fn()) {
  render(
    <NotificationProvider>
      <ModalBebanTrafo trafoId={transformerId} onClose={onClose} onSaved={vi.fn()} />
    </NotificationProvider>,
  );
  return { onClose };
}

describe('Layout dialog pengukuran beban', () => {
  it('memakai susunan header, ringkasan, metrik, tabel, dan form ground truth', async () => {
    mockLoads();
    renderModal();

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Pengukuran Beban: ML.391 (Voltra)' }),
      ).toBeInTheDocument(),
    );

    expect(
      screen.getByText(
        'Penyulang: PY.2 | Kapasitas: 50 kVA | Koordinat: 3.694588, 98.676552',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /WBP \(Beban Puncak\)/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      screen.getByRole('button', { name: /LWBP \(Luar Beban Puncak\)/ }),
    ).toHaveAttribute('aria-pressed', 'false');

    expect(screen.getByText('Incoming WBP (17.00 - 22.00)')).toBeInTheDocument();
    expect(screen.getByText('Incoming LWBP (22.00 - 17.00)')).toBeInTheDocument();
    expect(screen.getByText('Tegangan Pangkal (R/S/T)')).toBeInTheDocument();
    expect(screen.getByText('Arus Netral Incoming (IN)')).toBeInTheDocument();
    expect(screen.getByText('% Pembebanan (Incoming)')).toBeInTheDocument();
    expect(screen.getByText('Ketidakseimbangan (Incoming)')).toBeInTheDocument();
    expect(
      screen.getByText('Keseimbangan Arus Antar Fasa (Incoming Trafo — WBP)'),
    ).toBeInTheDocument();

    expect(screen.getByText('231 / 233 / 230 V')).toBeInTheDocument();
    expect(screen.getByText('7.9% (Aman)')).toBeInTheDocument();
    expect(screen.getByText('100.0% (Pincang Kritis)')).toBeInTheDocument();
    expect(screen.getByText('Kapasitas Maks: 72 A')).toBeInTheDocument();

    expect(screen.getByText(/Peringatan Trafo Pincang Kritis \(WBP\)/)).toBeInTheDocument();
    expect(screen.getByText('R:9 | S:0 | T:8 | N:6 A')).toBeInTheDocument();
    expect(screen.getByText('Beban: 7.9% | Pincang: 100.0%')).toBeInTheDocument();

    expect(screen.getByRole('columnheader', { name: 'Uraian Pengukuran' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Beban Arus (Ampere)' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Kapasitas Fuse' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Keterangan' })).toBeInTheDocument();

    expect(screen.getByText('Input Manual Data Beban RST (WBP & LWBP)')).toBeInTheDocument();
    expect(
      screen.getByText('Hitungan Pincang & Overload menggunakan data Incoming'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tutup Jendela' })).toBeInTheDocument();

    expect(screen.queryByText('Merek Trafo')).not.toBeInTheDocument();
    expect(screen.queryByText('Jam Pengukuran')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Simpan Pengukuran' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Tambah Jurusan')).not.toBeInTheDocument();
  });

  it('mengganti periode aktif ke LWBP dan mengosongkan form yang belum diukur', async () => {
    const user = userEvent.setup();
    mockLoads();
    renderModal();

    await waitFor(() =>
      expect(screen.getByLabelText('Arus R (A)')).toHaveValue(9),
    );
    await user.click(screen.getByRole('button', { name: /LWBP \(Luar Beban Puncak\)/ }));

    expect(
      screen.getByText('Keseimbangan Arus Antar Fasa (Incoming Trafo — LWBP)'),
    ).toBeInTheDocument();
    expect(screen.getByText('Kondisi Seimbang & Aman (LWBP):')).toBeInTheDocument();
    expect(screen.getByText('Belum ada update manual')).toBeInTheDocument();
    expect(screen.getByLabelText('Periode Pengukuran')).toHaveValue('lwbp');
    expect(screen.getByLabelText('Arus R (A)')).toHaveValue(0);
    expect(screen.getByLabelText('Teg. R-N (V)')).toHaveValue(220);
  });

  it('menutup dialog dari tombol Tutup Jendela', async () => {
    const user = userEvent.setup();
    mockLoads();
    const { onClose } = renderModal();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Tutup Jendela' })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: 'Tutup Jendela' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
