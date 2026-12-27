import React, { useState, useEffect, useRef } from 'react';
import { api } from '../../services/api';
import type { Transformer } from '../../types';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';
import { formatCoordinateDisplay } from '../../features/transformers/coordinates';
import { ModalErrorAlert } from '../ModalErrorAlert';
import { ModalOverlay } from '../ModalOverlay';

/**
 * Dialog `Detail Gardu & Foto Trafo`.
 *
 * Struktur, urutan, dan gaya dialog ini mengikuti ground truth
 * `.temp/sigap/SIGAP ULP LABUHAN.html` (`#modal-trafo-detail`):
 *
 *   1. Header  : ikon gardu + `{nama} ({kapasitas})`, subjudul
 *                `Penyulang/Kode: {lokasi} | Koordinat: {koord}`, tombol tutup.
 *   2. Body    : kartu `Foto Fisik Trafo di Lapangan` dengan gambar placeholder
 *                dokumentasi ULP Labuhan.
 *   3. Info bar: titik koordinat GPS GIS + tautan Google My Maps.
 *   4. Footer  : aksi `Input Ukur Beban` dan tombol `Tutup`.
 *
 * Pada ground truth aksi pengukuran berada pada tombol `Beban RST` di tabel;
 * di aplikasi ini jalurnya adalah tombol `Input Ukur Beban` yang membuka
 * `ModalBebanTrafo` sehingga kedua entry point (tabel dan peta) memakai satu
 * implementasi dialog yang sama.
 */
const GOOGLE_MY_MAPS_URL =
  'https://www.google.com/maps/d/edit?mid=1W2Q_OM3XcDTQjAtgMl-FoEE9HZPTuTM&usp=sharing';

interface ModalDetailTrafoProps {
  trafoId: string | null;
  onClose: () => void;
  onOpenUkurBeban: (trafoId: string) => void;
  onChanged?: () => void;
}

function formatCapacity(trafo: Transformer | null): string {
  if (!trafo) return '-';
  if (trafo.capacity) return trafo.capacity;
  if (trafo.capacityKva !== null && trafo.capacityKva !== undefined) {
    return `${trafo.capacityKva} kVA`;
  }
  return '-';
}



export const ModalDetailTrafo: React.FC<ModalDetailTrafoProps> = ({
  trafoId,
  onClose,
  onOpenUkurBeban,
  onChanged,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [trafo, setTrafo] = useState<Transformer | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [imageActionLoading, setImageActionLoading] = useState(false);
  const [imageActionError, setImageActionError] = useState('');
  const [confirmDeleteImage, setConfirmDeleteImage] = useState(false);

  useModalAccessibility(dialogRef, onClose, Boolean(trafoId));

  useEffect(() => {
    if (!trafoId) return;

    let active = true;
    const loadDetail = async () => {
      try {
        setLoading(true);
        setError('');
        setImageActionError('');
        setConfirmDeleteImage(false);
        setTrafo(null);
        const transformerRes = await api.getTransformerById(trafoId);
        if (!active) return;
        if (!transformerRes?.data) {
          setError('Data trafo tidak dapat dimuat.');
          return;
        }
        setTrafo(transformerRes.data);
      } catch (caught) {
        if (!active) return;
        setError(
          caught instanceof Error ? caught.message : 'Data trafo tidak dapat dimuat.',
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadDetail();
    return () => {
      active = false;
    };
  }, [trafoId]);

  const handlePhotoSelected = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !trafo) return;

    setImageActionError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setImageActionError('Format foto harus JPEG, PNG, atau WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImageActionError('Ukuran foto maksimal 5 MB.');
      return;
    }

    setImageActionLoading(true);
    try {
      const response = await api.uploadTransformerImage(trafo.id, file);
      setTrafo((previous) => ({
        ...(previous ?? trafo),
        ...response.data,
      }));
      setConfirmDeleteImage(false);
      onChanged?.();
    } catch (caught) {
      setImageActionError(
        caught instanceof Error ? caught.message : 'Foto trafo tidak dapat diunggah.',
      );
    } finally {
      setImageActionLoading(false);
    }
  };

  const handleDeleteImage = async () => {
    if (!trafo?.hasImage) return;
    if (!confirmDeleteImage) {
      setConfirmDeleteImage(true);
      return;
    }

    setImageActionLoading(true);
    setImageActionError('');
    try {
      await api.deleteTransformerImage(trafo.id);
      setTrafo((previous) =>
        previous
          ? { ...previous, hasImage: false, imageUrl: null }
          : previous,
      );
      setConfirmDeleteImage(false);
      onChanged?.();
    } catch (caught) {
      setImageActionError(
        caught instanceof Error ? caught.message : 'Foto trafo tidak dapat dihapus.',
      );
    } finally {
      setImageActionLoading(false);
    }
  };

  if (!trafoId) return null;

  const coordinate = formatCoordinateDisplay(trafo);
  const coordinateText = coordinate?.text ?? '-';
  const feeder = trafo?.feeder ?? '-';

  return (
    <ModalOverlay>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-trafo-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl p-6 fade-in border border-gray-100 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex justify-between items-center mb-4 border-b pb-3">
          <div>
            <h3 id="detail-trafo-title" className="text-lg font-bold text-gray-800 flex items-center">
              <i className="fa-solid fa-tower-broadcast text-plnBlue mr-2" aria-hidden="true"></i>
              {loading ? 'Memuat data trafo...' : `${trafo?.name ?? '-'} (${formatCapacity(trafo)})`}
            </h3>
            <p id="detail-trafo-subtitle" className="text-xs text-gray-500 mt-0.5">
              Penyulang/Kode: {feeder} | Koordinat: {coordinateText}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail trafo"
            className="text-gray-400 hover:text-gray-600 text-xl font-bold cursor-pointer"
          >
            &times;
          </button>
        </div>

        {error ? (
          <ModalErrorAlert message={error} />
        ) : (
          <div className="grid grid-cols-1 gap-4">
            <div className="bg-gray-50 p-4 rounded-xl border border-gray-200">
              <p className="text-xs font-bold text-gray-700 mb-2">
                <i className="fa-solid fa-image text-plnBlue mr-1" aria-hidden="true"></i>
                Foto Fisik Trafo di Lapangan
              </p>
              <div className="h-64 bg-gray-200 rounded-lg flex items-center justify-center text-gray-400 text-xs overflow-hidden relative">
                {trafo?.hasImage && trafo.imageUrl ? (
                  <img
                    src={trafo.imageUrl}
                    alt={`Dokumentasi gardu trafo ${trafo.name ?? '-'}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <img
                    src="/trafo-placeholder.svg"
                    alt={`Dokumentasi gardu trafo ${trafo?.name ?? '-'}`}
                    className="w-full h-full object-cover"
                  />
                )}
                <span className="absolute bottom-2 bg-black/60 text-white px-2 py-1 rounded text-[10px]">
                  {trafo?.hasImage ? 'Dokumentasi Trafo' : 'Dokumentasi ULP Labuhan'}
                </span>
              </div>
              {imageActionError && (
                <div className="mt-2">
                  <ModalErrorAlert message={imageActionError} />
                </div>
              )}
            </div>
          </div>
        )}

        <div className="mt-4 p-3 bg-blue-50 rounded-xl text-xs text-gray-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <span>
            <i className="fa-solid fa-location-dot text-red-500 mr-1" aria-hidden="true"></i>
            Titik Koordinat GPS GIS:{' '}
            {coordinate ? (
              <a
                id="detail-trafo-coord"
                href={coordinate.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-plnBlue font-bold hover:underline"
                title={`Buka ${coordinate.text} di Google Maps`}
              >
                {coordinate.text}
              </a>
            ) : (
              <strong id="detail-trafo-coord">-</strong>
            )}
          </span>
          <a
            href={GOOGLE_MY_MAPS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-plnBlue font-bold hover:underline"
          >
            Buka Google My Maps &rarr;
          </a>
        </div>

        <div className="flex flex-col sm:flex-row sm:justify-end items-stretch sm:items-center gap-2 pt-4 border-t mt-4">
          <input
            ref={photoInputRef}
            id="detail-trafo-photo-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handlePhotoSelected}
            className="hidden"
            tabIndex={-1}
          />
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            disabled={!trafo || imageActionLoading}
            className="px-4 py-2 text-sm font-semibold text-plnBlue bg-blue-50 hover:bg-blue-100 rounded-xl shadow transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <i className="fa-solid fa-camera" aria-hidden="true"></i>
            <span>
              {imageActionLoading
                ? 'Memproses...'
                : trafo?.hasImage
                  ? 'Ganti Foto'
                  : 'Tambah Foto'}
            </span>
          </button>
          {trafo?.hasImage && (
            <button
              type="button"
              onClick={handleDeleteImage}
              disabled={imageActionLoading}
              className="px-4 py-2 text-sm font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-xl shadow transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <i className="fa-solid fa-trash" aria-hidden="true"></i>
              <span>{confirmDeleteImage ? 'Konfirmasi Hapus Foto' : 'Hapus Foto'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={!trafo}
            onClick={() => {
              if (!trafo) return;
              onClose();
              onOpenUkurBeban(trafo.id);
            }}
            className="px-4 py-2 text-sm font-semibold text-white bg-amber-500 hover:bg-amber-600 rounded-xl shadow transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <i className="fa-solid fa-pen-to-square" aria-hidden="true"></i>
            <span>Input Ukur Beban</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-white bg-plnBlue rounded-xl shadow cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};
