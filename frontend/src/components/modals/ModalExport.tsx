import { useRef, useState } from 'react';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';
import { ModalErrorAlert } from '../ModalErrorAlert';
import { api } from '../../services/api';
import type { ExportDataset, ExportFormat, Period, TransformerView } from '../../types';
import { ModalOverlay } from '../ModalOverlay';

/**
 * Dialog ekspor data.
 *
 * Shell mengikuti ground truth `.temp/sigap/SIGAP ULP LABUHAN.html`: judul
 * dengan ikon, garis pemisah, isi form, lalu footer `Batal` dan aksi utama.
 *
 * Data trafo, pelanggan, dan tamu diekspor melalui endpoint terpisah. Target
 * awal diberikan oleh halaman pemanggil melalui `defaultTarget`.
 */
interface Props {
  defaultTarget?: ExportDataset;
  defaultTrafoView?: TransformerView;
  defaultPeriod?: Period;
  onClose: () => void;
}

const TARGET_OPTIONS: Array<{ value: ExportDataset; label: string }> = [
  { value: 'trafo', label: 'Trafo' },
  { value: 'pelanggan', label: 'Pelanggan' },
  { value: 'tamu', label: 'Tamu' },
];

export default function ModalExport({
  defaultTarget = 'trafo',
  defaultTrafoView = 'semua',
  defaultPeriod = 'wbp',
  onClose,
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [format, setFormat] = useState<ExportFormat>('xlsx');
  const [target, setTarget] = useState<ExportDataset>(defaultTarget);
  const [trafoView, setTrafoView] = useState<TransformerView>(defaultTrafoView);
  const [period, setPeriod] = useState<Period>(defaultPeriod);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useModalAccessibility(dialogRef, onClose);

  const handleExport = async () => {
    setLoading(true);
    setError('');
    try {
      if (target === 'trafo') {
        await api.exportTransformers(format, trafoView, period);
      } else if (target === 'pelanggan') {
        await api.exportCustomers(format);
      } else {
        await api.exportGuests(format);
      }
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Gagal mengekspor data.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalOverlay>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 fade-in border border-gray-100"
      >
        <div className="flex justify-between items-center mb-4 border-b pb-3">
          <h3 id="export-modal-title" className="text-lg font-bold text-gray-800">
            <i className="fa-solid fa-file-export text-plnBlue mr-2" aria-hidden="true"></i>
            Export Data
          </h3>
          <button
            type="button"
            aria-label="Tutup modal export"
            className="text-gray-400 hover:text-gray-600 text-xl font-bold cursor-pointer"
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <div className="space-y-4">
          <fieldset>
            <legend className="text-sm font-medium text-gray-700 mb-2">Data yang diekspor</legend>
            <div className="flex gap-4 flex-wrap">
              {TARGET_OPTIONS.map((item) => (
                <label key={item.value} className="flex items-center gap-2 cursor-pointer text-sm">
                  <input
                    type="radio"
                    name="target"
                    value={item.value}
                    checked={target === item.value}
                    onChange={() => setTarget(item.value)}
                    className="accent-plnBlue"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {target === 'trafo' && (
            <>
              <fieldset>
                <legend className="text-sm font-medium text-gray-700 mb-2">Filter trafo</legend>
                <div className="flex gap-4 flex-wrap">
                  {(['semua', 'pincang', 'overload'] as const).map((view) => (
                    <label key={view} className="flex items-center gap-2 cursor-pointer text-sm">
                      <input
                        type="radio"
                        name="trafoView"
                        value={view}
                        checked={trafoView === view}
                        onChange={() => setTrafoView(view)}
                        className="accent-plnBlue"
                      />
                      <span>{view === 'semua' ? 'Semua' : view === 'pincang' ? 'Pincang' : 'Overload'}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="text-sm font-medium text-gray-700 mb-2">Periode pengukuran</legend>
                <div className="flex gap-4">
                  {(['wbp', 'lwbp'] as const).map((item) => (
                    <label key={item} className="flex items-center gap-2 cursor-pointer text-sm">
                      <input
                        type="radio"
                        name="period"
                        value={item}
                        checked={period === item}
                        onChange={() => setPeriod(item)}
                        className="accent-plnBlue"
                      />
                      <span>{item === 'wbp' ? 'WBP' : 'LWBP'}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}

          <fieldset>
            <legend className="text-sm font-medium text-gray-700 mb-2">Format file</legend>
            <div className="flex gap-5">
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <input type="radio" name="format" value="xlsx" checked={format === 'xlsx'} onChange={() => setFormat('xlsx')} className="accent-plnBlue" />
                <span><i className="fas fa-file-excel mr-1 text-green-600" aria-hidden="true" />Excel (.xlsx)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <input type="radio" name="format" value="csv" checked={format === 'csv'} onChange={() => setFormat('csv')} className="accent-plnBlue" />
                <span><i className="fas fa-file-csv mr-1 text-blue-600" aria-hidden="true" />CSV (.csv)</span>
              </label>
            </div>
          </fieldset>

          <ModalErrorAlert message={error} />

          <div className="flex justify-end space-x-3 pt-4 border-t">
            <button
              type="button"
              className="px-4 py-2 text-sm text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl cursor-pointer"
              onClick={onClose}
              disabled={loading}
            >
              Batal
            </button>
            <button
              type="button"
              className="px-5 py-2 text-sm font-bold text-white bg-plnBlue hover:bg-plnDark rounded-xl shadow cursor-pointer disabled:opacity-60"
              onClick={handleExport}
              disabled={loading}
            >
              {loading ? (
                <>
                  <i className="fas fa-spinner fa-spin mr-2" aria-hidden="true" /> Mengekspor...
                </>
              ) : (
                <>
                  <i className="fas fa-download mr-2" aria-hidden="true" /> Export
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </ModalOverlay>
  );
}
