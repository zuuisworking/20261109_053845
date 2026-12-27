import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { Customer, CustomerCounts, CustomerView } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';

interface CustomerManagementViewProps {
  dataRevision?: number;
  onOpenTambahModal: () => void;
  onOpenEditModal: (customer: Customer) => void;
  onOpenImportModal: () => void;
  onOpenExportModal: () => void;
}

const DEFAULT_PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const EMPTY_COUNTS: CustomerCounts = { total: 0, prabayar: 0, pascabayar: 0 };

function formatPower(customer: Customer): string {
  const rawPower = customer.power?.trim();
  if (rawPower) {
    return /\bVA$/i.test(rawPower) ? rawPower : `${rawPower} VA`;
  }
  if (customer.powerVa !== null && customer.powerVa !== undefined) {
    return `${customer.powerVa.toLocaleString('id-ID')} VA`;
  }
  return '-';
}

/** Kolom "Tarif / Daya" gabungan sesuai ground-truth HTML (mis. `R1MT / 900 VA`). */
function formatTarifDaya(customer: Customer): string {
  const tarif = customer.tariff?.trim() || '';
  const power = formatPower(customer);
  if (tarif && power !== '-') return `${tarif} / ${power}`;
  if (tarif) return tarif;
  return power;
}

interface JenisBadgeStyle {
  badge: string;
  icon: string;
}

const JENIS_STYLE: Record<'Prabayar' | 'Pascabayar', JenisBadgeStyle> = {
  Prabayar: {
    badge: 'bg-teal-50 text-teal-700 border border-teal-200',
    icon: 'fa-bolt',
  },
  Pascabayar: {
    badge: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
    icon: 'fa-file-invoice-dollar',
  },
};

function JenisBadge({ jenis }: { jenis?: Customer['jenis'] }) {
  if (jenis !== 'Prabayar' && jenis !== 'Pascabayar') {
    return <span className="text-gray-400">-</span>;
  }
  const style = JENIS_STYLE[jenis];
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${style.badge}`}
    >
      <i className={`fa-solid ${style.icon} mr-1 text-[10px]`} aria-hidden="true"></i>
      {jenis}
    </span>
  );
}

const VIEW_TABS: Array<{
  key: CustomerView;
  label: string;
  icon: string;
  activeClass: string;
  inactiveClass: string;
  badgeClass: string;
  countKey: keyof CustomerCounts;
}> = [
  {
    key: 'semua',
    label: 'Semua Pelanggan',
    icon: 'fa-users',
    activeClass: 'bg-plnBlue text-white shadow-sm',
    inactiveClass: 'bg-gray-100 text-gray-600 hover:bg-gray-200',
    badgeClass: 'bg-white/20 text-white',
    countKey: 'total',
  },
  {
    key: 'prabayar',
    label: 'Pelanggan Prabayar',
    icon: 'fa-bolt',
    activeClass: 'bg-teal-600 text-white shadow-sm',
    inactiveClass: 'bg-teal-50 text-teal-700 border border-teal-200 hover:bg-teal-100',
    badgeClass: 'bg-teal-500 text-white',
    countKey: 'prabayar',
  },
  {
    key: 'pascabayar',
    label: 'Pelanggan Pascabayar',
    icon: 'fa-file-invoice-dollar',
    activeClass: 'bg-indigo-600 text-white shadow-sm',
    inactiveClass: 'bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100',
    badgeClass: 'bg-indigo-500 text-white',
    countKey: 'pascabayar',
  },
];

const VIEW_TITLE: Record<CustomerView, { icon: string; iconClass: string; label: string }> = {
  semua: { icon: 'fa-users', iconClass: 'text-plnBlue', label: 'Data Pelanggan ULP Labuhan' },
  prabayar: {
    icon: 'fa-bolt',
    iconClass: 'text-teal-600',
    label: 'Data Pelanggan Prabayar (Token) ULP Labuhan',
  },
  pascabayar: {
    icon: 'fa-file-invoice-dollar',
    iconClass: 'text-indigo-600',
    label: 'Data Pelanggan Pascabayar (Reguler) ULP Labuhan',
  },
};

/**
 * Halaman `Data Pelanggan`.
 *
 * Pelanggan dan tamu adalah dua dataset berbeda: pelanggan dikelola operator
 * melalui CRUD/import, sedangkan tamu berasal dari buku tamu Google Form dan
 * hanya dapat disinkronkan. Halaman ini khusus mengelola pelanggan dan
 * selalu meminta data per halaman dari server.
 *
 * Layout mengikuti ground truth `.temp/sigap/SIGAP ULP LABUHAN.html`
 * (`#content-pelanggan`): judul tanpa deskripsi, search + tombol aksi di
 * bawah judul, tab kategori (Semua/Prabayar/Pascabayar), lalu tabel.
 */
export const CustomerManagementView: React.FC<CustomerManagementViewProps> = ({
  dataRevision = 0,
  onOpenTambahModal,
  onOpenEditModal,
  onOpenImportModal,
  onOpenExportModal,
}) => {
  const { user } = useAuth();
  const { showConfirm, showNotif } = useNotification();
  const canDelete = user?.role === 'superadmin';

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 350);
  const [view, setView] = useState<CustomerView>('semua');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [reloadKey, setReloadKey] = useState(0);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: DEFAULT_PAGE_SIZE,
    totalItems: 0,
    totalPages: 1,
  });
  const [counts, setCounts] = useState<CustomerCounts>(EMPTY_COUNTS);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    api
      .getCustomers(
        {
          page,
          pageSize,
          q: debouncedSearch,
          jenis: view,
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
        setCustomers(response.data.items);
        setPagination(nextPagination);
        setCounts(response.data.counts ?? EMPTY_COUNTS);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        showNotif(
          'Gagal Memuat Data Pelanggan',
          error instanceof Error ? error.message : 'Data pelanggan tidak dapat dimuat.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [page, pageSize, debouncedSearch, view, reloadKey, dataRevision, showNotif]);

  const handleViewChange = (nextView: CustomerView) => {
    setView(nextView);
    setPage(1);
  };

  const handleDelete = (customer: Customer) => {
    showConfirm(
      `Apakah Anda yakin ingin menghapus pelanggan "${customer.name}" (${customer.customerId})?`,
      async () => {
        try {
          await api.deleteCustomer(customer.id);
          showNotif('Berhasil', `Data pelanggan ${customer.name} berhasil dihapus.`);
          setReloadKey((key) => key + 1);
        } catch (error: unknown) {
          showNotif(
            'Gagal Menghapus',
            error instanceof Error ? error.message : 'Data pelanggan tidak dapat dihapus.',
          );
        }
      },
      'Ya, Hapus',
    );
  };

  const totalItems = pagination.totalItems;
  const totalPages = Math.max(1, pagination.totalPages);
  const firstRow = totalItems === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const lastRow = Math.min(pagination.page * pagination.limit, totalItems);
  const title = VIEW_TITLE[view];

  return (
    <div id="content-pelanggan" className="page-content space-y-6 fade-in">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6">
        {/* Judul (deskripsi dihapus sesuai permintaan customer) */}
        <div className="mb-4">
          <h3 className="text-lg font-bold text-gray-800">
            <i
              className={`fa-solid ${title.icon} ${title.iconClass} mr-2`}
              aria-hidden="true"
            ></i>
            {title.label}{' '}
            <span id="count-pelanggan-label" data-testid="customer-total">
              ({totalItems.toLocaleString('id-ID')} Data)
            </span>
          </h3>
        </div>

        {/* Search + tombol aksi di bawah judul (search lebar) */}
        <div className="flex flex-wrap items-center gap-2.5 mb-4">
          <div className="relative flex-1 min-w-[220px]">
            <i
              className="fa-solid fa-search absolute left-3 top-3 text-gray-400 text-sm"
              aria-hidden="true"
            ></i>
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              aria-label="Cari ID / nama / alamat pelanggan"
              placeholder="Cari ID / nama / alamat..."
              maxLength={100}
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

        {/* Tab navigasi kategori pelanggan */}
        <div
          id="tab-pelanggan-kategori"
          className="flex flex-wrap items-center gap-2 mb-4 pb-3 border-b border-gray-100"
        >
          {VIEW_TABS.map((tab) => {
            const active = view === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                id={`tab-pelanggan-${tab.key}`}
                onClick={() => handleViewChange(tab.key)}
                aria-pressed={active}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                  active ? tab.activeClass : tab.inactiveClass
                }`}
              >
                <i className={`fa-solid ${tab.icon}`} aria-hidden="true"></i>
                <span>{tab.label}</span>
                <span
                  id={`badge-pelanggan-${tab.key}`}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${tab.badgeClass}`}
                >
                  {counts[tab.countKey].toLocaleString('id-ID')}
                </span>
              </button>
            );
          })}
        </div>

        <div className="overflow-x-auto max-h-[620px] overflow-y-auto rounded-xl border border-gray-100">
          <table className="w-full text-left text-sm text-gray-600 table-auto">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase sticky top-0 z-10 shadow-sm">
              <tr>
                <th className="px-4 py-3.5 whitespace-nowrap">No</th>
                <th className="px-4 py-3.5 whitespace-nowrap">ID Pelanggan</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Nama Pemilik</th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap">Jenis</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Tarif / Daya</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Alamat</th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-gray-400">
                    <i className="fa-solid fa-circle-notch fa-spin text-xl text-plnBlue mb-2 block" aria-hidden="true"></i>
                    Memuat data pelanggan...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-gray-400">
                    <i className="fa-solid fa-circle-info text-xl text-gray-300 mb-2 block" aria-hidden="true"></i>
                    Tidak ada data pelanggan yang cocok.
                  </td>
                </tr>
              ) : (
                customers.map((customer, index) => (
                  <tr key={customer.id} className="hover:bg-blue-50/50 transition-colors">
                    <td className="px-4 py-3 font-semibold text-gray-800 whitespace-nowrap">
                      {(pagination.page - 1) * pagination.limit + index + 1}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-bold text-plnBlue whitespace-nowrap">
                      {customer.customerId || '-'}
                    </td>
                    <td className="px-4 py-3 font-semibold text-gray-800">
                      {customer.name || '-'}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      <JenisBadge jenis={customer.jenis} />
                    </td>
                    <td className="px-4 py-3 font-medium text-green-700 whitespace-nowrap">
                      {formatTarifDaya(customer)}
                    </td>
                    <td className="px-4 py-3 text-gray-700 max-w-md" title={customer.address || undefined}>
                      {customer.address || '-'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          title="Edit Pelanggan"
                          aria-label={`Edit ${customer.name}`}
                          onClick={() => onOpenEditModal(customer)}
                          className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <i className="fa-solid fa-pen-to-square text-sm" aria-hidden="true"></i>
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            title="Hapus Pelanggan"
                            aria-label={`Hapus ${customer.name}`}
                            onClick={() => handleDelete(customer)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <i className="fa-solid fa-trash text-sm" aria-hidden="true"></i>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4 pt-3 border-t border-gray-100 text-xs text-gray-600">
          <div className="flex items-center gap-2 flex-wrap">
            <span id="pelanggan-page-info">
              {totalItems === 0
                ? 'Tidak ada data yang cocok'
                : `Menampilkan ${firstRow} - ${lastRow} dari ${totalItems.toLocaleString('id-ID')} data`}
            </span>
            <span className="text-gray-300">|</span>
            <label htmlFor="pelanggan-page-size" className="text-gray-500">
              Baris:
            </label>
            <select
              id="pelanggan-page-size"
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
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
              onClick={() => setPage((pageNumber) => Math.max(1, pageNumber - 1))}
              disabled={pagination.page <= 1}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-semibold disabled:opacity-40 cursor-pointer"
            >
              <i className="fa-solid fa-chevron-left mr-1" aria-hidden="true"></i>
              Sebelumnya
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
              Berikutnya
              <i className="fa-solid fa-chevron-right ml-1" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};