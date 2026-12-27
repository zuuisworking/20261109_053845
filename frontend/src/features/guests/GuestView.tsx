import React, { useState, useEffect, useRef } from 'react';
import { api } from '../../services/api';
import { ExportDataset, GuestSyncSummary, GuestVisit } from '../../types';
import { useNotification } from '../../context/NotificationContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';
import { ModalOverlay } from '../../components/ModalOverlay';

interface GuestViewProps {
  onOpenExportModal: (target: ExportDataset) => void;
}

const PAGE_SIZE = 10;

/**
 * Halaman `Daftar Tamu`.
 *
 * Daftar tamu berada pada halaman terpisah dari `Data Pelanggan`. Data tamu
 * bersifat read-only dan masuk dari Google Form, ditarik dari server melalui
 * `POST /api/v1/guests/sync`, lalu diunduh lewat
 * `GET /api/v1/exports/guests`. Tidak ada tambah, ubah, hapus, maupun impor.
 *
 * Struktur tabel mengikuti ground truth
 * `.temp/sigap/SIGAP ULP LABUHAN.html` (`#view-tamu`). Layout judul + baris
 * pencarian/tombol mengikuti pola `Data Pelanggan` dan `Manajemen Trafo`
 * (deskripsi judul dihapus sesuai permintaan customer).
 */
function formatGuestTimestamp(guest: GuestVisit): string {
  if (guest.timestampRaw) return guest.timestampRaw;
  if (!guest.timestamp) return '-';
  const parsed = new Date(guest.timestamp);
  if (Number.isNaN(parsed.getTime())) return guest.timestamp;
  return parsed.toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const GuestView: React.FC<GuestViewProps> = ({ onOpenExportModal }) => {
  const { showNotif } = useNotification();
  const [guests, setGuests] = useState<GuestVisit[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 350);
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    totalItems: 0,
    totalPages: 1,
  });
  const [syncing, setSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [syncSummary, setSyncSummary] = useState<GuestSyncSummary | null>(null);
  const [selectedGuest, setSelectedGuest] = useState<GuestVisit | null>(null);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const previewDialogRef = useRef<HTMLDivElement>(null);

  const closeGuestPreview = () => {
    setSelectedGuest(null);
    setSelectedImageIndex(0);
  };

  useModalAccessibility(previewDialogRef, closeGuestPreview, Boolean(selectedGuest));

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    api
      .getGuests(
        {
          page,
          pageSize: PAGE_SIZE,
          q: debouncedSearch,
        },
        controller.signal,
      )
      .then((response) => {
        if (!active) return;
        const nextPagination = response.data.pagination;
        const availablePages = Math.max(1, nextPagination.totalPages);
        if (page > availablePages) {
          setPage(availablePages);
          return;
        }
        setGuests(response.data.items);
        setPagination(nextPagination);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        showNotif(
          'Gagal Memuat Data Tamu',
          error instanceof Error ? error.message : 'Data tamu tidak dapat dimuat.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [page, debouncedSearch, reloadKey, showNotif]);

  const handleSyncGForm = async () => {
    setSyncing(true);
    try {
      const res = await api.syncGuests();
      setSyncSummary(res.data);
      showNotif('Sinkronisasi Berhasil', res.message || 'Data tamu berhasil disinkronkan.');
      setLastSyncTime(new Date().toLocaleTimeString('id-ID'));
      setReloadKey((key) => key + 1);
    } catch (error: unknown) {
      showNotif(
        'Gagal Sinkronisasi',
        error instanceof Error ? error.message : 'Pastikan URL Apps Script benar dan dapat diakses.',
      );
    } finally {
      setSyncing(false);
    }
  };

  const totalItems = pagination.totalItems;
  const totalPages = Math.max(1, pagination.totalPages);
  const firstRow = totalItems === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const lastRow = Math.min(pagination.page * pagination.limit, totalItems);

  return (
    <>
      <div id="content-tamu" className="page-content space-y-6 fade-in">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6">
        {/* Judul (deskripsi dihapus sesuai permintaan customer) */}
        <div className="mb-4">
          <h3 className="text-lg font-bold text-gray-800">
            <i className="fa-solid fa-clipboard-user text-emerald-600 mr-2" aria-hidden="true"></i>
            Daftar Tamu ULP Labuhan{' '}
            <span id="count-tamu-label">({totalItems.toLocaleString('id-ID')} Data)</span>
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
                setPage(1);
              }}
              aria-label="Cari nama tamu / nama petugas / no HP / keperluan"
              placeholder="Cari nama tamu / petugas / no HP / keperluan..."
              className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-plnBlue outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => onOpenExportModal('tamu')}
            className="bg-green-600 hover:bg-green-700 text-white font-bold text-sm px-4 py-2 rounded-xl shadow transition-all flex items-center flex-shrink-0 cursor-pointer"
          >
            <i className="fa-solid fa-file-arrow-down mr-1.5" aria-hidden="true"></i>
            Unduh File
          </button>

          <button
            type="button"
            onClick={handleSyncGForm}
            disabled={syncing}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm px-4 py-2 rounded-xl shadow transition-all flex items-center flex-shrink-0 cursor-pointer disabled:opacity-75"
          >
            <i
              className={`fa-solid ${syncing ? 'fa-circle-notch fa-spin' : 'fa-arrows-rotate'} mr-1.5`}
              aria-hidden="true"
            ></i>
            {syncing ? 'Menyinkronkan...' : 'Sinkronkan GForm'}
          </button>
        </div>

        {/* Info input Google Form */}
        <div className="mb-4 p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70 text-xs text-gray-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="flex items-start space-x-2.5">
            <i className="fa-solid fa-circle-info text-emerald-600 text-base mt-0.5" aria-hidden="true"></i>
            <span>
              Input data tamu dilakukan melalui <strong>Google Form</strong>. Klik{' '}
              <strong>Sinkronkan GForm</strong> untuk menarik data terbaru dari server.
            </span>
          </span>
          {lastSyncTime && (
            <span className="text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
              <i className="fa-solid fa-clock-rotate-left mr-1" aria-hidden="true"></i>
              Sinkronisasi terakhir: {lastSyncTime}
            </span>
          )}
        </div>

        {syncSummary && (
          <section
            aria-labelledby="guest-sync-summary-title"
            data-testid="guest-sync-summary"
            className="mb-4 rounded-xl border border-blue-100 bg-blue-50/50 p-4"
          >
            <div className="mb-3">
              <h4
                id="guest-sync-summary-title"
                className="flex items-center text-sm font-bold text-gray-800"
              >
                <i
                  className="fa-solid fa-images mr-2 text-plnBlue"
                  aria-hidden="true"
                ></i>
                Ringkasan Sinkronisasi Tamu
              </h4>
              <p className="mt-1 text-xs text-gray-500">
                Status data tamu dan foto pada sinkronisasi terakhir.
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                <dt className="text-[11px] font-semibold text-gray-500">Data diambil</dt>
                <dd
                  data-testid="guest-record-fetched-count"
                  className="mt-1 text-lg font-bold text-gray-800"
                >
                  {syncSummary.totalFetched}
                </dd>
              </div>
              <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                <dt className="text-[11px] font-semibold text-gray-500">Tamu baru</dt>
                <dd
                  data-testid="guest-record-inserted-count"
                  className="mt-1 text-lg font-bold text-emerald-700"
                >
                  {syncSummary.insertedCount}
                </dd>
              </div>
              <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                <dt className="text-[11px] font-semibold text-gray-500">Duplikat</dt>
                <dd
                  data-testid="guest-record-duplicate-count"
                  className="mt-1 text-lg font-bold text-gray-700"
                >
                  {syncSummary.duplicateSkipped}
                </dd>
              </div>
              <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                <dt className="text-[11px] font-semibold text-gray-500">Ditolak</dt>
                <dd
                  data-testid="guest-record-rejected-count"
                  className="mt-1 text-lg font-bold text-red-700"
                >
                  {syncSummary.rejectedCount}
                </dd>
              </div>
            </dl>

            <h5 className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-gray-500">
              Status Foto
            </h5>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                <dt className="text-[11px] font-semibold text-gray-500">Foto diambil</dt>
                <dd
                  data-testid="guest-image-fetched-count"
                  className="mt-1 text-lg font-bold text-gray-800"
                >
                  {syncSummary.imageFetchedCount}
                </dd>
              </div>
              <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                <dt className="text-[11px] font-semibold text-gray-500">Foto tersimpan</dt>
                <dd
                  data-testid="guest-image-stored-count"
                  className="mt-1 text-lg font-bold text-emerald-700"
                >
                  {syncSummary.imageStoredCount}
                </dd>
              </div>
              <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                <dt className="text-[11px] font-semibold text-gray-500">Foto gagal</dt>
                <dd
                  data-testid="guest-image-failed-count"
                  className="mt-1 text-lg font-bold text-red-700"
                >
                  {syncSummary.imageFailedCount}
                </dd>
              </div>
              <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                <dt className="text-[11px] font-semibold text-gray-500">Foto dilewati</dt>
                <dd
                  data-testid="guest-image-skipped-count"
                  className="mt-1 text-lg font-bold text-gray-700"
                >
                  {syncSummary.imageSkippedCount}
                </dd>
              </div>
              <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                <dt className="text-[11px] font-semibold text-gray-500">Foto ditunda</dt>
                <dd
                  data-testid="guest-image-deferred-count"
                  className="mt-1 text-lg font-bold text-amber-700"
                >
                  {syncSummary.imageDeferredCount}
                </dd>
              </div>
            </dl>

            {(syncSummary.imageFailedCount > 0 || syncSummary.imageDeferredCount > 0) && (
              <p
                role="status"
                className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800"
              >
                {syncSummary.imageFailedCount > 0 && (
                  <span>Foto gagal: {syncSummary.imageFailedCount}. </span>
                )}
                {syncSummary.imageDeferredCount > 0 && (
                  <span>Foto ditunda: {syncSummary.imageDeferredCount}. </span>
                )}
                Foto akan dicoba lagi pada sinkronisasi berikutnya.
              </p>
            )}
          </section>
        )}

        {/* Tabel */}
        <div className="overflow-x-auto max-h-[620px] overflow-y-auto rounded-xl border border-gray-100">
          <table className="w-full text-left text-sm text-gray-600 table-auto">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase sticky top-0 z-10 shadow-sm">
              <tr>
                <th className="px-4 py-3.5 whitespace-nowrap">No</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Waktu Kunjungan</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Nama Tamu</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Nama Petugas</th>
                <th className="px-4 py-3.5 whitespace-nowrap">No. HP</th>
                <th className="px-4 py-3.5 whitespace-nowrap">ID Pelanggan</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Keperluan / Keluhan</th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap">Foto Dokumentasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-gray-400">
                    <i className="fa-solid fa-circle-notch fa-spin text-xl text-emerald-600 mb-2 block" aria-hidden="true"></i>
                    Memuat data buku tamu...
                  </td>
                </tr>
              ) : guests.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-gray-400">
                    <i className="fa-solid fa-circle-info text-xl text-gray-300 mb-2 block" aria-hidden="true"></i>
                    Belum ada data tamu yang tercatat. Silakan klik "Sinkronkan GForm".
                  </td>
                </tr>
              ) : (
                guests.map((guest, idx) => (
                  <tr key={guest.id || idx} className="hover:bg-blue-50/50 transition-colors">
                    <td className="px-4 py-3 font-semibold text-gray-800 whitespace-nowrap">
                      {(pagination.page - 1) * pagination.limit + idx + 1}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                      {formatGuestTimestamp(guest)}
                    </td>
                    <td className="px-4 py-3 font-medium text-gray-800">
                      {guest.guestName || '-'}
                    </td>
                    <td className="px-4 py-3 text-gray-700 whitespace-nowrap">
                      {guest.officerName || '-'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                      {guest.phone || '-'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-plnBlue font-semibold whitespace-nowrap">
                      {guest.customerId || '-'}
                    </td>
                    <td className="px-4 py-3 text-gray-700">
                      {guest.purpose || '-'}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      {guest.images && guest.images.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedGuest(guest);
                            setSelectedImageIndex(0);
                          }}
                          aria-label={`Lihat ${guest.images.length} foto dokumentasi ${guest.guestName || 'tamu'}`}
                          className="relative inline-block h-12 w-12 overflow-hidden rounded-lg border border-gray-200 bg-gray-100 shadow-sm hover:border-plnBlue focus:outline-none focus:ring-2 focus:ring-plnBlue cursor-pointer"
                        >
                          <img
                            src={guest.images[0].url}
                            alt={`Foto dokumentasi ${guest.guestName || 'tamu'}`}
                            className="h-full w-full object-cover"
                          />
                          {guest.images.length > 1 && (
                            <span className="absolute bottom-0 right-0 bg-black/60 text-white text-[10px] font-bold px-1 rounded-tl-sm">
                              {guest.images.length}
                            </span>
                          )}
                        </button>
                      ) : guest.imageStatus === 'failed' ? (
                        <span className="inline-flex items-center px-2 py-1 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold">
                          <i className="fa-solid fa-triangle-exclamation mr-1" aria-hidden="true"></i>
                          Gagal Diambil
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-1 rounded-md bg-gray-100 text-gray-500 border border-gray-200 text-[10px] font-semibold">
                          <i className="fa-regular fa-image mr-1" aria-hidden="true"></i>
                          Belum Ada Foto
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4 pt-3 border-t border-gray-100 text-xs text-gray-600">
          <div className="flex flex-wrap items-center gap-2">
            <span id="tamu-page-info">
              {totalItems === 0
                ? 'Tidak ada data yang cocok'
                : `Menampilkan ${firstRow} - ${lastRow} dari ${totalItems.toLocaleString('id-ID')} data`}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPage((pageNumber) => Math.max(1, pageNumber - 1))}
              disabled={pagination.page <= 1}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-semibold disabled:opacity-40 cursor-pointer"
            >
              <i className="fa-solid fa-chevron-left mr-1" aria-hidden="true"></i> Sebelumnya
            </button>
            <span className="font-bold text-plnDark px-2">
              Hal {pagination.page} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((pageNumber) => Math.min(totalPages, pageNumber + 1))}
              disabled={pagination.page >= totalPages}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-semibold disabled:opacity-40 cursor-pointer"
            >
              Berikutnya <i className="fa-solid fa-chevron-right ml-1" aria-hidden="true"></i>
            </button>
          </div>
        </div>
        </div>
      </div>

      {selectedGuest &&
        selectedGuest.images &&
        selectedGuest.images.length > 0 && (
        <ModalOverlay onBackdropClick={closeGuestPreview}>
          <div
            ref={previewDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="guest-photo-preview-title"
            tabIndex={-1}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl p-5 fade-in border border-gray-100"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h3 id="guest-photo-preview-title" className="text-lg font-bold text-gray-800">
                  <i className="fa-solid fa-image text-plnBlue mr-2" aria-hidden="true"></i>
                  Foto Dokumentasi — {selectedGuest.guestName || 'Tamu'}
                  {(selectedGuest.images?.length ?? 0) > 1 && (
                    <span className="ml-2 text-sm font-semibold text-gray-500">
                      ({selectedImageIndex + 1}/{selectedGuest.images?.length})
                    </span>
                  )}
                </h3>
                <p className="text-xs text-gray-500 mt-1">
                  Dokumenasi privat tamu dari Google Form.
                </p>
              </div>
              <button
                type="button"
                onClick={closeGuestPreview}
                aria-label="Tutup pratinjau foto tamu"
                className="text-gray-400 hover:text-gray-600 text-xl font-bold cursor-pointer"
              >
                &times;
              </button>
            </div>
            <div className="relative max-h-[70vh] overflow-auto rounded-xl bg-gray-100 flex items-center justify-center">
              <img
                src={selectedGuest.images?.[selectedImageIndex]?.url}
                alt={`Foto dokumentasi ${selectedGuest.guestName || 'tamu'} ${selectedImageIndex + 1}`}
                className="max-h-[70vh] w-auto max-w-full object-contain"
              />
              {(selectedGuest.images?.length ?? 0) > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedImageIndex((index) => {
                        const total = selectedGuest.images?.length ?? 1;
                        return (index - 1 + total) % total;
                      })
                    }
                    aria-label="Foto dokumentasi sebelumnya"
                    className="absolute left-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/50 text-white hover:bg-black/70 flex items-center justify-center cursor-pointer"
                  >
                    <i className="fa-solid fa-chevron-left" aria-hidden="true"></i>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedImageIndex((index) => {
                        const total = selectedGuest.images?.length ?? 1;
                        return (index + 1) % total;
                      })
                    }
                    aria-label="Foto dokumentasi berikutnya"
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/50 text-white hover:bg-black/70 flex items-center justify-center cursor-pointer"
                  >
                    <i className="fa-solid fa-chevron-right" aria-hidden="true"></i>
                  </button>
                </>
              )}
            </div>
          </div>
        </ModalOverlay>
      )}
    </>
  );
};
