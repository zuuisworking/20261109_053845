import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ModalExport from '../src/components/modals/ModalExport';
import { api, ApiError } from '../src/services/api';

const EXPORT_ERROR_CASES = [
  {
    code: 'EXPORT_TOO_LARGE',
    status: 422,
    message:
      'Ukuran file ekspor melebihi batas 1 MiB. Ekspor dibatalkan tanpa pemotongan data.',
  },
  {
    code: 'RATE_LIMITED',
    status: 429,
    message:
      'Terlalu banyak ekspor berjalan bersamaan (maksimum 2). Ekspor dibatalkan, silakan coba lagi sebentar lagi.',
  },
] as const;

function jsonResponse(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('ModalExport dan kegagalan ekspor', () => {
  it.each(EXPORT_ERROR_CASES)(
    'menampilkan error $code tanpa mengunduh file dan tetap membuka modal',
    async ({ code, status, message }) => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code,
              message,
              details: { limit: 2, active: 2 },
            },
          },
          status,
        ),
      );
      vi.stubGlobal('fetch', fetchMock);

      const createObjectUrl = vi
        .spyOn(window.URL, 'createObjectURL')
        .mockReturnValue('blob:test');
      const anchorClick = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);

      const originalExportCustomers = api.exportCustomers;
      let observedError: unknown;
      vi.spyOn(api, 'exportCustomers').mockImplementation(async (format) => {
        try {
          await originalExportCustomers(format);
        } catch (error) {
          observedError = error;
          throw error;
        }
      });

      const user = userEvent.setup();
      const onClose = vi.fn();
      render(<ModalExport defaultTarget="pelanggan" onClose={onClose} />);

      await user.click(screen.getByRole('button', { name: 'Export' }));

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(message);
      });

      expect(observedError).toBeInstanceOf(ApiError);
      expect(observedError).toMatchObject({ status, code });
      expect((observedError as ApiError).message).toBe(message);
      expect(onClose).not.toHaveBeenCalled();
      expect(createObjectUrl).not.toHaveBeenCalled();
      expect(anchorClick).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/exports/customers?format=xlsx');
    },
  );
});
