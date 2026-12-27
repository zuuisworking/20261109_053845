import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import type { Transformer, TransformerCounts, TransformerView } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { getAnalysisPresentation, getTransformerAnalysis } from './analysis';
import { formatTanggalIndonesia } from './format';
import { formatCoordinateDisplay } from './coordinates';

interface TransformerManagementViewProps {
  currentView: 'semua' | 'pincang' | 'overload';
  period: 'wbp' | 'lwbp';
  dataRevision?: number;
  onChangeView: (view: 'semua' | 'pincang' | 'overload') => void;
  onChangePeriod: (period: 'wbp' | 'lwbp') => void;
  onOpenDetailModal: (trafoId: string) => void;
  onOpenBebanModal: (trafoId: string) => void;
  onOpenTambahModal: () => void;
  onOpenEditModal: (trafo: Transformer) => void;
  onOpenImportModal: () => void;
  onOpenExportModal: () => void;
}

/**
 * Halaman `Manajemen Trafo`.
 *
 * Layout halaman (judul, baris pencarian + tombol, tab filter, banner analisis,
 * tabel, dan pagination) mengikuti ground truth
 * `.temp/sigap/SIGAP ULP LABUHAN.html` (`#content-trafo`).
 *
 * Catatan: backend membatasi `pageSize` maksimum 100 baris per permintaan,
 * sehingga pilihan jumlah baris dibatasi pada 50 dan 100 (ground truth
 * offering 50/100/250/Semua membutuhkan perubahan API).
 */
const PAGE_SIZE_OPTIONS = [50, 100];

function formatNumber(value: number | null | undefined, digits = 1): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-';
  return value.toFixed(digits);
}

export const TransformerManagementView: React.FC<TransformerManagementViewProps> = ({
  currentView,
  period,
  dataRevision = 0,
  onChangeView,
  onChangePeriod,
  onOpenDetailModal,
  onOpenBebanModal,
  onOpenTambahModal,
  onOpenEditModal,
  onOpenImportModal,
  onOpenExportModal,
}) => {
  const { user } = useAuth();
  const { showConfirm, showNotif } = useNotification();
  const canDelete = user?.role === 'superadmin';
  const [transformers, setTransformers] = useState<Transformer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 350);
  const [pageSize, setPageSize] = useState(100);
  const filterKey = `${currentView}:${period}`;
  const [pageState, setPageState] = useState({ filterKey, page: 1 });
  const currentPage = pageState.filterKey === filterKey ? pageState.page : 1;
  const setCurrentPage = (next: React.SetStateAction<number>) => {
    setPageState((previous) => {
      const previousPage = previous.filterKey === filterKey ? previous.page : 1;
      const resolvedPage = typeof next === 'function' ? next(previousPage) : next;
      return { filterKey, page: Math.max(1, resolvedPage) };
    });
  };
  const [reloadKey, setReloadKey] = useState(0);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 100,
    totalItems: 0,
    totalPages: 1,
  });
  const [counts, setCounts] = useState<TransformerCounts>({
    total: 0,
    analyzable: 0,
    notAnalyzable: 0,
    pincang: 0,
    overload: 0,
  });

  useEffect(() => {
    setPageState((previous) =>
      previous.filterKey === filterKey ? previous : { filterKey, page: 1 },
    );
  }, [filterKey]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);

    const request =
      currentView === 'semua'
        ? api.getTransformers(
            {
              page: currentPage,
              pageSize,
              q: debouncedSearch,
              view: currentView,
              period,
            },
            controller.signal,
          )
        : api.getTransformerAnomalies(
            {
              category: currentView === 'pincang' ? 'unbalanced' : 'overloaded',
              page: currentPage,
              pageSize,
              q: debouncedSearch,
              period,
            },
            controller.signal,
          );

    request
      .then((response) => {
        if (!active) return;
        const nextPagination = response.data.pagination;
        const availablePages = Math.max(1, nextPagination.totalPages);
        if (currentPage > availablePages) {
          setCurrentPage(availablePages);
          return;
        }
        setTransformers(response.data.items);
        setPagination(nextPagination);
        setCounts(response.data.counts);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        showNotif(
          'Gagal Memuat Data',
          error instanceof Error ? error.message : 'Terjadi kesalahan saat memuat data trafo.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [currentView, period, debouncedSearch, pageSize, currentPage, reloadKey, dataRevision, showNotif]);

  const handleViewChange = (view: TransformerView) => {
    setCurrentPage(1);
    onChangeView(view);
  };

  const handlePeriodChange = (nextPeriod: 'wbp' | 'lwbp') => {
    setCurrentPage(1);
    onChangePeriod(nextPeriod);
  };

  const handleDelete = (trafo: Transformer) => {
    showConfirm(
      `Apakah Anda yakin ingin menghapus titik trafo "${trafo.name}"?`,
      async () => {
        try {
          await api.deleteTransformer(trafo.id);
          showNotif('Berhasil', `Data trafo ${trafo.name} berhasil dihapus.`);
          setReloadKey((key) => key + 1);
        } catch (error: unknown) {
          showNotif(
            'Gagal Menghapus',
            error instanceof Error ? error.message : 'Data trafo tidak dapat dihapus.',
          );
        }
      },
      'Ya, Hapus'
    );
  };

  const periodLabel = period.toUpperCase();
  const totalItems = pagination.totalItems;
  const totalPages = Math.max(1, pagination.totalPages);
  const firstRow = totalItems === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const lastRow = Math.min(pagination.page * pagination.limit, totalItems);

  const sectionTitle = (() => {
    if (currentView === 'pincang') {
      return {
        icon: 'fa-scale-unbalanced',
        iconClass: 'text-amber-500',
        title: `Data Trafo Pincang — Incoming ${periodLabel}`,
        subtitle:
          'Daftar trafo dengan ketidakseimbangan fasa > 10% (Standar SPLN) yang dihitung murni dari arus Incoming R-S-T.',
      };
    }
    if (currentView === 'overload') {
      return {
        icon: 'fa-fire-flame-curved',
        iconClass: 'text-red-500',
        title: `Data Trafo Overload — Incoming ${periodLabel}`,
        subtitle:
          'Daftar trafo dengan persentase pembebanan > 80% kapasitas nominal yang dihitung murni dari arus Incoming R-S-T.',
      };
    }
    return {
      icon: 'fa-tower-broadcast',
      iconClass: 'text-plnBlue',
      title: 'Manajemen Titik Trafo & Kapasitas ULP Labuhan',
      subtitle: 'Data sinkronisasi lengkap dari Google My Maps dan file Excel/CSV.',
    };
  })();

  const emptyMessage = (() => {
    if (currentView === 'pincang') {
      return `Tidak ada trafo pincang (Ketidakseimbangan Incoming ${periodLabel} > 10%) yang ditemukan.`;
    }
    if (currentView === 'overload') {
      return `Tidak ada trafo overload (Pembebanan Incoming ${periodLabel} > 80%) yang ditemukan.`;
    }
    return 'Tidak ada data trafo yang cocok.';
  })();

  return (
    <div id="content-trafo" className="page-content space-y-6 fade-in">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6">
        {/* Judul (deskripsi dihapus sesuai permintaan customer) */}
        <div className="mb-4">
          <h3 id="trafo-section-title" className="text-lg font-bold text-gray-800">
            <i className={`fa-solid ${sectionTitle.icon} ${sectionTitle.iconClass} mr-2`} aria-hidden="true"></i>
            {sectionTitle.title}{' '}
            <span id="count-trafo-label">({totalItems.toLocaleString('id-ID')} Data)</span>
          </h3>
        </div>

        {/* Search + tombol aksi di bawah judul (search lebar) */}
        <div className="flex flex-wrap items-center gap-2.5 mb-4">
          <div className="relative flex-1 min-w-[220px]">
            <i className="fa-solid fa-search absolute left-3 top-3 text-gray-400 text-sm" aria-hidden="true"></i>
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Cari nama trafo / kapasitas"
              placeholder="Cari nama trafo / kapasitas..."
              className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-plnBlue outline-none"
            />
          </div>

          <button
            type="button"
            onClick={onOpenExportModal}
            className="bg-green-600 hover:bg-green-700 text-white font-bold text-sm px-4 py-2 rounded-xl shadow transition-all flex items-center flex-shrink-0 cursor-pointer"
          >
            <i className="fa-solid fa-file-arrow-down mr-1.5" aria-hidden="true"></i>
            Unduh File
          </button>

          <button
            type="button"
            onClick={onOpenImportModal}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm px-4 py-2 rounded-xl shadow transition-all flex items-center flex-shrink-0 cursor-pointer"
          >
            <i className="fa-solid fa-file-import mr-1.5" aria-hidden="true"></i>
            Impor File
          </button>

          <button
            type="button"
            onClick={onOpenTambahModal}
            className="bg-plnBlue hover:bg-plnDark text-white font-bold text-sm px-4 py-2 rounded-xl shadow transition-all flex items-center flex-shrink-0 cursor-pointer"
          >
            <i className="fa-solid fa-plus mr-1.5" aria-hidden="true"></i>
            Tambah
          </button>
        </div>

        {/* Tab navigasi kategori trafo */}
        <div className="flex flex-wrap items-center gap-2 mb-4 pb-3 border-b border-gray-100">
          <button
            type="button"
            id="tab-trafo-semua"
            onClick={() => handleViewChange('semua')}
            aria-pressed={currentView === 'semua'}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-plnBlue text-white shadow-sm transition-all flex items-center gap-2 cursor-pointer"
          >
            <i className="fa-solid fa-list-ul" aria-hidden="true"></i>
            <span>Semua Data Trafo</span>
            <span id="badge-trafo-semua" className="bg-white/20 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
              {counts.total.toLocaleString('id-ID')}
            </span>
          </button>

          <button
            type="button"
            id="tab-trafo-pincang"
            onClick={() => handleViewChange('pincang')}
            aria-pressed={currentView === 'pincang'}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 transition-all flex items-center gap-2 cursor-pointer"
          >
            <i className="fa-solid fa-scale-unbalanced" aria-hidden="true"></i>
            <span>Data Trafo Pincang</span>
            <span id="badge-trafo-pincang" className="bg-amber-400 text-gray-900 text-[10px] font-bold px-2 py-0.5 rounded-full">
              {counts.pincang.toLocaleString('id-ID')}
            </span>
          </button>

          <button
            type="button"
            id="tab-trafo-overload"
            onClick={() => handleViewChange('overload')}
            aria-pressed={currentView === 'overload'}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 transition-all flex items-center gap-2 cursor-pointer"
          >
            <i className="fa-solid fa-fire-flame-curved" aria-hidden="true"></i>
            <span>Data Trafo Overload</span>
            <span id="badge-trafo-overload" className="bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
              {counts.overload.toLocaleString('id-ID')}
            </span>
          </button>
        </div>

        {/* Banner analisis khusus trafo pincang / overload */}
        {currentView !== 'semua' && (
          <div
            id="trafo-analisis-banner"
            className={`mb-4 p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
              currentView === 'pincang'
                ? 'border-amber-200 bg-amber-50/70'
                : 'border-red-200 bg-red-50/70'
            }`}
          >
            <div className="flex items-start space-x-2.5">
              <i
                id="trafo-analisis-icon"
                className={`fa-solid ${currentView === 'pincang' ? 'fa-scale-unbalanced text-amber-600' : 'fa-fire-flame-curved text-red-600'} text-base mt-0.5`}
                aria-hidden="true"
              ></i>
              <div>
                <p id="trafo-analisis-heading" className="font-bold text-gray-800">
                  Filter Aktif: Data Trafo {currentView === 'pincang' ? 'Pincang' : 'Overload'} (Hitung
                  Berdasarkan Incoming {periodLabel} Saja)
                </p>
                <p id="trafo-analisis-desc" className="text-gray-600 mt-0.5">
                  {currentView === 'pincang'
                    ? 'Menampilkan trafo dengan Ketidakseimbangan Incoming (R, S, T) > 10%. Data arus Jurusan tidak diikutsertakan dalam perhitungan.'
                    : 'Menampilkan trafo dengan Pembebanan Incoming (R, S, T) > 80% dari kapasitas nominal trafo. Data arus Jurusan tidak diikutsertakan.'}
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-2 flex-shrink-0">
              <span className="text-[11px] font-semibold text-gray-600">Basis Incoming:</span>
              <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm">
                <button
                  type="button"
                  id="btn-basis-wbp"
                  onClick={() => handlePeriodChange('wbp')}
                  aria-pressed={period === 'wbp'}
                  className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                    period === 'wbp'
                      ? 'bg-orange-500 text-white'
                      : 'text-gray-600 hover:text-plnBlue'
                  }`}
                >
                  WBP
                </button>
                <button
                  type="button"
                  id="btn-basis-lwbp"
                  onClick={() => handlePeriodChange('lwbp')}
                  aria-pressed={period === 'lwbp'}
                  className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                    period === 'lwbp'
                      ? 'bg-plnBlue text-white'
                      : 'text-gray-600 hover:text-plnBlue'
                  }`}
                >
                  LWBP
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tabel data trafo */}
        <div className="overflow-x-auto max-h-[620px] overflow-y-auto rounded-xl border border-gray-100">
          <table className="w-full text-left text-sm text-gray-600 table-auto">
            <thead id="table-trafo-head" className="bg-gray-50 text-gray-500 text-xs uppercase sticky top-0 z-10 shadow-sm">
              <tr>
                <th className="px-4 py-3.5 whitespace-nowrap">No</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Label / Nama Trafo</th>
                <th className="px-4 py-3.5 whitespace-nowrap">
                  {currentView === 'semua' ? 'Kode Penyulang' : 'Penyulang'}
                </th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap">Kapasitas</th>
                {currentView === 'semua' ? (
                  <th className="px-4 py-3.5 whitespace-nowrap">Titik Koordinat (Long, Lat)</th>
                ) : (
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">
                    Incoming {periodLabel} (R / S / T / N)
                  </th>
                )}
                {currentView !== 'semua' && (
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">
                    {currentView === 'pincang'
                      ? 'Ketidakseimbangan (Incoming)'
                      : '% Pembebanan (Incoming)'}
                  </th>
                )}
                {currentView !== 'semua' && (
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">Update Terbaru</th>
                )}
                <th className="px-4 py-3.5 text-center whitespace-nowrap">
                  {currentView === 'semua' ? 'Aksi Teknis (Foto & Beban)' : 'Aksi'}
                </th>
              </tr>
            </thead>
            <tbody id="table-trafo-body" className="divide-y divide-gray-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={currentView === 'semua' ? 6 : 8} className="px-6 py-12 text-center text-gray-400">
                    <i className="fa-solid fa-circle-notch fa-spin text-xl text-plnBlue mb-2 block" aria-hidden="true"></i>
                    Memuat data trafo...
                  </td>
                </tr>
              ) : transformers.length === 0 ? (
                <tr>
                  <td colSpan={currentView === 'semua' ? 6 : 8} className="px-6 py-10 text-center text-gray-400 text-sm">
                    <i className="fa-solid fa-circle-info text-lg mb-2 block text-gray-300" aria-hidden="true"></i>
                    {emptyMessage}
                  </td>
                </tr>
              ) : (
                transformers.map((item, idx) => {
                  const globalIdx = (pagination.page - 1) * pagination.limit + idx + 1;
                  const an = getAnalysisPresentation(getTransformerAnalysis(item, period));
                  const updatedAtLabel = formatTanggalIndonesia(item.updatedAtDate);

                  return (
                    <tr key={item.id} className="hover:bg-blue-50/50">
                      <td className="px-4 py-2.5 font-semibold text-gray-800 whitespace-nowrap">
                        {globalIdx}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-gray-800">
                        {item.name}
                        <span
                          className={`mt-1 inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                            item.hasImage
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-gray-100 text-gray-500 border border-gray-200'
                          }`}
                        >
                          <i
                            className={`fa-solid ${item.hasImage ? 'fa-image' : 'fa-image-slash'} mr-1`}
                            aria-hidden="true"
                          ></i>
                          {item.hasImage ? 'Ada Foto' : 'Belum Ada Foto'}
                        </span>
                        {currentView === 'semua' && updatedAtLabel && (
                          <span className="block text-[10px] text-plnBlue font-medium mt-0.5">
                            <i className="fa-regular fa-calendar-check mr-1" aria-hidden="true"></i>
                            Update: {updatedAtLabel}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-plnBlue font-semibold whitespace-nowrap">
                        {item.feeder || '-'}
                      </td>
                      <td className="px-4 py-2.5 text-center font-semibold text-green-600 whitespace-nowrap">
                        {item.capacity || (item.capacityKva ? `${item.capacityKva} kVA` : '-')}
                      </td>

                      {currentView === 'semua' ? (
                        <td className="px-4 py-2.5 text-center font-mono text-xs whitespace-nowrap">
                          {(() => {
                            const coordinate = formatCoordinateDisplay(item);
                            if (!coordinate) {
                              return <span className="text-gray-500">-</span>;
                            }
                            return (
                              <a
                                href={coordinate.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-plnBlue font-semibold hover:underline"
                                title={`Buka ${coordinate.text} di Google Maps`}
                              >
                                {coordinate.text}
                              </a>
                            );
                          })()}
                        </td>
                      ) : (
                        <>
                          <td className="px-4 py-2.5 text-center font-mono text-xs whitespace-nowrap">
                            <span className="text-red-600 font-bold">R:{formatNumber(an?.ir, 0)}</span>
                            <span className="text-gray-300 mx-1">|</span>
                            <span className="text-amber-600 font-bold">S:{formatNumber(an?.is, 0)}</span>
                            <span className="text-gray-300 mx-1">|</span>
                            <span className="text-blue-600 font-bold">T:{formatNumber(an?.it, 0)}</span>
                            <span className="text-gray-300 mx-1">|</span>
                            <span className="text-gray-700 font-semibold">N:{formatNumber(an?.inVal, 0)}</span>
                          </td>

                          <td className="px-4 py-2.5 text-center whitespace-nowrap">
                            {currentView === 'pincang' ? (
                              (() => {
                                const unbalance = an?.unbalance ?? null;
                                const isKritis = typeof unbalance === 'number' && unbalance > 20;
                                const badgeClass = isKritis
                                  ? 'bg-red-100 text-red-700 border-red-200'
                                  : 'bg-amber-100 text-amber-700 border-amber-200';
                                const labelStatus = isKritis ? 'Pincang Kritis' : 'Pincang Waspada';
                                return (
                                  <span
                                    className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${badgeClass}`}
                                  >
                                    {formatNumber(unbalance)}% ({labelStatus})
                                  </span>
                                );
                              })()
                            ) : (
                              (() => {
                                const loadingPercent = an?.loadingPercent ?? null;
                                const isKritis = typeof loadingPercent === 'number' && loadingPercent >= 100;
                                const badgeClass = isKritis
                                  ? 'bg-red-600 text-white border-red-600'
                                  : 'bg-red-100 text-red-700 border-red-200';
                                const labelStatus = isKritis ? 'Overload Kritis' : 'Overload';
                                return (
                                  <>
                                    <span
                                      className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${badgeClass}`}
                                    >
                                      {formatNumber(loadingPercent)}% ({labelStatus})
                                    </span>
                                    <span className="block text-[10px] text-gray-400 mt-0.5">
                                      Rata: {formatNumber(an?.iAvg)} A / Maks: {formatNumber(an?.nominalA, 0)} A
                                    </span>
                                  </>
                                );
                              })()
                            )}
                          </td>

                          <td className="px-4 py-2.5 text-center text-xs text-gray-600 whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 font-medium">
                              <i className="fa-regular fa-calendar mr-1 text-plnBlue" aria-hidden="true"></i>
                              {updatedAtLabel || 'Data Awal'}
                            </span>
                          </td>
                        </>
                      )}

                      {/* Aksi */}
                      <td className="px-4 py-2.5 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          {currentView === 'semua' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenDetailModal(item.id)}
                                title="Foto Trafo"
                                aria-label={`Foto Trafo ${item.name}`}
                                className="bg-plnBlue hover:bg-plnDark text-white font-semibold text-[11px] px-2.5 py-1.5 rounded-lg shadow-sm flex items-center cursor-pointer"
                              >
                                <i className="fa-solid fa-image mr-1" aria-hidden="true"></i>
                                Foto Trafo
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenBebanModal(item.id)}
                                title="Beban RST"
                                aria-label={`Beban RST ${item.name}`}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] px-2.5 py-1.5 rounded-lg shadow-sm flex items-center cursor-pointer"
                              >
                                <i className="fa-solid fa-bolt mr-1" aria-hidden="true"></i>
                                Beban RST
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenEditModal(item)}
                                title="Edit Data"
                                aria-label={`Edit ${item.name}`}
                                className="bg-amber-500 hover:bg-amber-600 text-white font-semibold text-[11px] px-2.5 py-1.5 rounded-lg shadow-sm flex items-center cursor-pointer"
                              >
                                <i className="fa-solid fa-pen-to-square mr-1" aria-hidden="true"></i>
                                Edit
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleDelete(item)}
                                  title="Hapus"
                                  aria-label={`Hapus ${item.name}`}
                                  className="bg-red-500 hover:bg-red-600 text-white font-semibold text-[11px] px-2.5 py-1.5 rounded-lg shadow-sm flex items-center cursor-pointer"
                                >
                                  <i className="fa-solid fa-trash mr-1" aria-hidden="true"></i>
                                  Hapus
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenBebanModal(item.id)}
                                title="Beban RST"
                                aria-label={`Beban RST ${item.name}`}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] px-2.5 py-1.5 rounded-lg shadow-sm flex items-center cursor-pointer"
                              >
                                <i className="fa-solid fa-bolt mr-1" aria-hidden="true"></i>
                                Beban RST
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenDetailModal(item.id)}
                                title="Foto Trafo"
                                aria-label={`Foto Trafo ${item.name}`}
                                className="bg-plnBlue hover:bg-plnDark text-white font-semibold text-[11px] px-2.5 py-1.5 rounded-lg shadow-sm flex items-center cursor-pointer"
                              >
                                <i className="fa-solid fa-image mr-1" aria-hidden="true"></i>
                                Foto
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4 pt-3 border-t border-gray-100 text-xs text-gray-600">
          <div className="flex flex-wrap items-center gap-2">
            <span id="trafo-page-info">
              {totalItems === 0
                ? 'Tidak ada data yang cocok'
                : `Menampilkan ${firstRow} - ${lastRow} dari ${totalItems.toLocaleString('id-ID')} data`}
            </span>
            <span className="text-gray-300">|</span>
            <label htmlFor="trafo-page-size" className="text-gray-500">
              Baris:
            </label>
            <select
              id="trafo-page-size"
              value={pageSize}
              onChange={(e) => {
                setPageSize(parseInt(e.target.value, 10));
                setCurrentPage(1);
              }}
              className="border border-gray-200 rounded-lg px-2 py-1 text-xs bg-white text-gray-700"
            >
              {PAGE_SIZE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              id="btn-trafo-prev"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={pagination.page <= 1}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-semibold disabled:opacity-40 cursor-pointer"
            >
              <i className="fa-solid fa-chevron-left mr-1" aria-hidden="true"></i>
              Sebelumnya
            </button>
            <span id="trafo-page-indicator" className="font-bold text-plnDark px-2">
              Hal {pagination.page} / {totalPages}
            </span>
            <button
              type="button"
              id="btn-trafo-next"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={pagination.page >= totalPages}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-semibold disabled:opacity-40 cursor-pointer"
            >
              Berikutnya
              <i className="fa-solid fa-chevron-right ml-1" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
