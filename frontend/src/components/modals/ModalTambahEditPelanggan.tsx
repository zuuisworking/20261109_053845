import React, { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../services/api';
import type { Customer, CustomerWritePayload } from '../../types';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';
import { ModalErrorAlert } from '../ModalErrorAlert';
import { ModalOverlay } from '../ModalOverlay';

interface Props {
  mode: 'tambah' | 'edit';
  pelanggan?: Customer | null;
  onClose: () => void;
  onSaved: () => void;
}

const TARIF_OPTIONS = [
  'R1',
  'R1M',
  'R2',
  'R3',
  'B1',
  'B2',
  'B3',
  'I1',
  'I2',
  'I3',
  'I4',
  'P1',
  'P2',
  'S1',
  'S2',
  'S3',
  'L',
];

const DAYA_OPTIONS = [
  450, 900, 1300, 2200, 3500, 4400, 5500, 6600, 7700, 10600, 11000, 13200,
  16500, 23000, 33000, 41500, 53000, 66000, 82500,
];

const JENIS_OPTIONS = [
  { value: 'Prabayar', label: 'Prabayar (Token)' },
  { value: 'Pascabayar', label: 'Pascabayar (Reguler)' },
];

const emptyForm = {
  customerId: '',
  name: '',
  tariff: '',
  jenis: '',
  power: '',
  address: '',
  feeder: '',
};

const inputClass =
  'w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-plnBlue/30 focus:border-plnBlue transition-all disabled:bg-gray-50 disabled:text-gray-400';
const labelClass = 'block text-sm font-medium text-gray-700 mb-1';

/**
 * Dialog tambah/edit pelanggan.
 *
 * `feeder` adalah field opsional pada kontrak pelanggan. Frontend mengirim
 * nilai kosong sebagai `null` agar operator juga dapat membersihkan feeder
 * lama ketika backend customer write sudah menerima field tersebut.
 */
export default function ModalTambahEditPelanggan({
  mode,
  pelanggan,
  onClose,
  onSaved,
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const tariffOptions =
    form.tariff && !TARIF_OPTIONS.includes(form.tariff)
      ? [form.tariff, ...TARIF_OPTIONS]
      : TARIF_OPTIONS;

  useModalAccessibility(dialogRef, onClose);

  useEffect(() => {
    if (mode === 'edit' && pelanggan) {
      setForm({
        customerId: pelanggan.customerId || '',
        name: pelanggan.name || '',
        tariff: pelanggan.tariff || '',
        jenis: pelanggan.jenis || '',
        power:
          pelanggan.power ||
          (pelanggan.powerVa !== null && pelanggan.powerVa !== undefined
            ? String(pelanggan.powerVa)
            : ''),
        address: pelanggan.address || '',
        feeder: pelanggan.feeder || '',
      });
    } else {
      setForm({ ...emptyForm });
    }
    setError('');
  }, [mode, pelanggan]);

  const handleChange = (
    event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) => {
    setForm((previous) => ({ ...previous, [event.target.name]: event.target.value }));
    setError('');
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    const customerId = form.customerId.trim();
    const name = form.name.trim();
    if (!customerId) {
      setError('ID Pelanggan wajib diisi.');
      return;
    }
    if (!/^\d{12}$/.test(customerId)) {
      setError('ID Pelanggan harus terdiri dari tepat 12 digit.');
      return;
    }
    if (!name) {
      setError('Nama pelanggan wajib diisi.');
      return;
    }

    const feeder = form.feeder.trim();
    const payload: CustomerWritePayload = {
      customerId,
      name,
      tariff: form.tariff.trim() || null,
      jenis: form.jenis === 'Prabayar' || form.jenis === 'Pascabayar' ? form.jenis : null,
      power: form.power.trim() || null,
      powerVa: null,
      address: form.address.trim() || null,
      feeder: feeder || null,
    };

    setLoading(true);
    try {
      if (mode === 'tambah') {
        await api.createCustomer(payload);
      } else if (pelanggan) {
        await api.updateCustomer(pelanggan.id, payload);
      }
      onSaved();
    } catch (caught: unknown) {
      if (feeder && caught instanceof ApiError && caught.status === 422) {
        setError(
          'Backend belum mendukung penyimpanan field feeder. Simpan tanpa feeder atau lengkapi kontrak backend.',
        );
      } else {
        setError(
          caught instanceof Error ? caught.message : 'Gagal menyimpan data pelanggan.',
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const isEdit = mode === 'edit';
  const title = isEdit ? 'Edit Data Pelanggan' : 'Tambah Pelanggan Baru';

  return (
    <ModalOverlay onBackdropClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="customer-form-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 fade-in border border-gray-100"
      >
        <div className="flex justify-between items-center mb-4 border-b pb-3">
          <h3 id="customer-form-title" className="text-lg font-bold text-gray-800">
            <i
              className={`fa-solid ${isEdit ? 'fa-pen-to-square' : 'fa-user-plus'} text-plnBlue mr-2`}
              aria-hidden="true"
            ></i>
            {title}
          </h3>
          <button
            type="button"
            aria-label="Tutup form pelanggan"
            className="text-gray-400 hover:text-gray-600 text-xl font-bold cursor-pointer"
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <ModalErrorAlert message={error} />

          <div>
            <label htmlFor="customer-id" className={labelClass}>
              ID Pelanggan <span className="text-red-500">*</span>
            </label>
            <input
              id="customer-id"
              type="text"
              name="customerId"
              className={inputClass}
              inputMode="numeric"
              pattern="\d{12}"
              maxLength={12}
              placeholder="Contoh: 106012345678"
              value={form.customerId}
              onChange={handleChange}
              disabled={isEdit}
              required
            />
            {isEdit && (
              <p className="text-xs text-gray-400 mt-1">
                ID Pelanggan tidak dapat diubah.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="customer-name" className={labelClass}>
              Nama <span className="text-red-500">*</span>
            </label>
            <input
              id="customer-name"
              type="text"
              name="name"
              className={inputClass}
              maxLength={300}
              placeholder="Nama lengkap pelanggan"
              value={form.name}
              onChange={handleChange}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="customer-tariff" className={labelClass}>
                Tarif
              </label>
              <select
                id="customer-tariff"
                name="tariff"
                className={`${inputClass} bg-white`}
                value={form.tariff}
                onChange={handleChange}
              >
                <option value="">Tidak diisi</option>
                {tariffOptions.map((tariff) => (
                  <option key={tariff} value={tariff}>
                    {tariff}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="customer-power" className={labelClass}>
                Daya (VA)
              </label>
              <input
                id="customer-power"
                type="text"
                name="power"
                inputMode="numeric"
                list="customer-power-options"
                className={inputClass}
                placeholder="Contoh: 1.300"
                value={form.power}
                onChange={handleChange}
              />
              <datalist id="customer-power-options">
                {DAYA_OPTIONS.map((daya) => (
                  <option key={daya} value={String(daya)}>
                    {daya.toLocaleString('id-ID')}
                  </option>
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label htmlFor="customer-jenis" className={labelClass}>
              Jenis Pelanggan
            </label>
            <select
              id="customer-jenis"
              name="jenis"
              className={`${inputClass} bg-white`}
              value={form.jenis}
              onChange={handleChange}
            >
              <option value="">Ikuti tarif (otomatis)</option>
              {JENIS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-gray-400 mt-1">
              Kosongkan untuk menurunkan jenis dari kode tarif (berakhiran T = Prabayar).
            </p>
          </div>

          <div>
            <label htmlFor="customer-address" className={labelClass}>
              Alamat
            </label>
            <textarea
              id="customer-address"
              name="address"
              className={`${inputClass} resize-none`}
              rows={3}
              maxLength={1000}
              placeholder="Alamat lengkap pelanggan"
              value={form.address}
              onChange={handleChange}
            />
          </div>

          <div>
            <label htmlFor="customer-feeder" className={labelClass}>
              Feeder (opsional)
            </label>
            <input
              id="customer-feeder"
              type="text"
              name="feeder"
              className={inputClass}
              placeholder="Contoh: KM.2"
              value={form.feeder}
              onChange={handleChange}
            />
          </div>

          <div className="flex justify-end space-x-3 pt-4 border-t">
            <button
              type="button"
              className="px-4 py-2 text-sm text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl cursor-pointer disabled:opacity-60"
              onClick={onClose}
              disabled={loading}
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-bold text-white bg-plnBlue hover:bg-plnDark rounded-xl shadow cursor-pointer disabled:opacity-60"
              disabled={loading}
            >
              {loading ? 'Menyimpan...' : isEdit ? 'Simpan Perubahan' : 'Simpan Pelanggan'}
            </button>
          </div>
        </form>
      </div>
    </ModalOverlay>
  );
}
