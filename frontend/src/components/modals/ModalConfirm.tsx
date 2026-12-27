import { useRef } from 'react';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';
import type { ConfirmNotification } from '../../types/notifications';
import { ModalOverlay } from '../ModalOverlay';

/**
 * Dialog konfirmasi hapus.
 *
 * Shell mengikuti ground truth `.temp/sigap/SIGAP ULP LABUHAN.html`
 * (`#modal-confirm`): ikon lingkaran + judul di kiri, pesan, lalu footer
 * `Batal` dan tombol konfirmasi di kanan.
 */
interface ModalConfirmProps {
  confirmation: ConfirmNotification | null;
  onClose: () => void;
}

export default function ModalConfirm({ confirmation, onClose }: ModalConfirmProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalAccessibility(dialogRef, onClose, Boolean(confirmation));

  if (!confirmation) return null;

  const handleConfirm = () => {
    confirmation.onConfirm();
    onClose();
  };

  return (
    <ModalOverlay>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirmation-title"
        aria-describedby="confirmation-message"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 fade-in border border-gray-100"
      >
        <div className="flex items-center space-x-3 mb-3 border-b pb-3">
          <div className="w-10 h-10 rounded-full bg-red-50 text-red-500 flex items-center justify-center text-lg flex-shrink-0">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
          </div>
          <h3 id="confirmation-title" className="text-base font-bold text-gray-800">
            Konfirmasi Hapus Data
          </h3>
        </div>

        <p id="confirmation-message" className="text-sm text-gray-600 leading-relaxed">
          {confirmation.message}
        </p>

        <div className="flex justify-end space-x-3 pt-4 border-t mt-4">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-5 py-2 text-sm font-bold text-white bg-red-500 hover:bg-red-600 rounded-xl shadow cursor-pointer"
          >
            {confirmation.confirmLabel || 'Ya, Lanjutkan'}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
}
