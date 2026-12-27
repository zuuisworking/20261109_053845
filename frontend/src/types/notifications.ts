export interface AppNotification {
  title: string;
  message: string;
  type?: 'success' | 'error' | 'info';
}

export interface ConfirmNotification {
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
}
