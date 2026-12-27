import { useRef } from 'react';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';
import type { AppNotification } from '../../types/notifications';
import { ModalOverlay } from '../ModalOverlay';

/**
 * Dialog notifikasi sistem.
 *
 * Shell mengikuti ground truth `.temp/sigap/SIGAP ULP LABUHAN.html`
 * (`#modal-notif`): ikon lingkaran + judul di kiri, pesan, lalu tombol
 * `Mengerti` di kanan.
 */
interface ModalNotifProps {
  notification: AppNotification | null;
  onClose: () => void;
}

export default function ModalNotif({ notification, onClose }: ModalNotifProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalAccessibility(dialogRef, onClose, Boolean(notification));

  if (!notification) return null;

  return (
    <ModalOverlay>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="notification-title"
        aria-describedby="notification-message"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 fade-in border border-gray-100"
      >
        <div className="flex items-center space-x-3 mb-3 border-b pb-3">
          <div className="w-10 h-10 rounded-full bg-blue-50 text-plnBlue flex items-center justify-center text-lg flex-shrink-0">
            <i className="fa-solid fa-circle-check" aria-hidden="true"></i>
          </div>
          <h3 id="notification-title" className="text-base font-bold text-gray-800">
            {notification.title}
          </h3>
        </div>

        <div
          id="notification-message"
          className="text-sm text-gray-600 whitespace-pre-line leading-relaxed max-h-64 overflow-y-auto"
        >
          {notification.message}
        </div>

        <div className="flex justify-end pt-4 border-t mt-4">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-sm font-bold text-white bg-plnBlue hover:bg-plnDark rounded-xl shadow cursor-pointer"
          >
            Mengerti
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
}
