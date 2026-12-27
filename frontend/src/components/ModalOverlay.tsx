import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

/**
 * Lapisan dialog aplikasi.
 *
 * Seluruh modal dirender melalui React Portal ke `document.body` supaya
 * overlay tidak pernah ikut terpotong oleh `overflow` ancestor (container
 * peta Leaflet, tabel dengan header lengket, `main` yang bisa di-scroll, dan
 * TURUAN LAINNYA).
 *
 * `z-index` di sini berada di atas seluruh layer Leaflet. Leaflet memakai
 * `z-index: 200` (tile), `400` (overlay), `600` (marker), `700` (popup), dan
 * `1000` (control container: tombol zoom dan atribusi). Tanpa nilai yang lebih
 * tinggi, tile/marker/control peta akan menimpa dialog beserta backdrop-nya.
 *
 * Urutan lapisan pada root stacking context:
 *   10   header tabel lengket (`thead sticky top-0 z-10`)
 *   20   sidebar
 *   30   header aplikasi + dropdown profil
 *   2000 dialog aplikasi (selalu di atas semua layer Leaflet)
 */
export const MODAL_OVERLAY_Z_INDEX = 2000;

interface ModalOverlayProps {
  children: ReactNode;
  /** Dipanggil ketika area di luar panel dialog diklik. */
  onBackdropClick?: () => void;
}

export function ModalOverlay({ children, onBackdropClick }: ModalOverlayProps) {
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-testid="modal-overlay"
      className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 fade-in"
      style={{ zIndex: MODAL_OVERLAY_Z_INDEX }}
      onClick={(event) => {
        if (!onBackdropClick) return;
        if (event.target !== event.currentTarget) return;
        onBackdropClick();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
