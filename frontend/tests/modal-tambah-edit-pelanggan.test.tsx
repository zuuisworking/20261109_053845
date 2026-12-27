import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ModalTambahEditPelanggan from '../src/components/modals/ModalTambahEditPelanggan';
import { api } from '../src/services/api';
import type { Customer } from '../src/types';

const customer: Customer = {
  id: 'customer-1',
  customerId: '512300001234',
  name: 'SITI AMINAH',
  tariff: 'B1',
  jenis: 'Pascabayar',
  power: '1.300',
  powerVa: 1300,
  address: 'Jl. Dermaga No. 1',
  feeder: 'KM.2',
};

function customerEnvelope() {
  return {
    success: true as const,
    status: 'success' as const,
    message: '',
    data: customer,
  };
}

describe('Modal tambah/edit pelanggan', () => {
  it('mengirim seluruh field pelanggan termasuk feeder opsional', async () => {
    const user = userEvent.setup();
    const createCustomer = vi.spyOn(api, 'createCustomer').mockResolvedValue(customerEnvelope());
    const onSaved = vi.fn();

    render(
      <ModalTambahEditPelanggan
        mode="tambah"
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.type(screen.getByLabelText(/ID Pelanggan/), '512300001234');
    await user.type(screen.getByLabelText(/^Nama/), 'SITI AMINAH');
    await user.selectOptions(screen.getByLabelText('Tarif'), 'B1');
    await user.selectOptions(screen.getByLabelText('Jenis Pelanggan'), 'Pascabayar');
    await user.type(screen.getByLabelText('Daya (VA)'), '1.300');
    await user.type(screen.getByLabelText('Alamat'), 'Jl. Dermaga No. 1');
    await user.type(screen.getByLabelText('Feeder (opsional)'), 'KM.2');
    await user.click(screen.getByRole('button', { name: 'Simpan Pelanggan' }));

    await waitFor(() =>
      expect(createCustomer).toHaveBeenCalledWith({
        customerId: '512300001234',
        name: 'SITI AMINAH',
        tariff: 'B1',
        jenis: 'Pascabayar',
        power: '1.300',
        powerVa: null,
        address: 'Jl. Dermaga No. 1',
        feeder: 'KM.2',
      }),
    );
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('menghidrasi form edit dan memakai ID database untuk pembaruan', async () => {
    const user = userEvent.setup();
    const updateCustomer = vi.spyOn(api, 'updateCustomer').mockResolvedValue(customerEnvelope());
    const onSaved = vi.fn();

    render(
      <ModalTambahEditPelanggan
        mode="edit"
        pelanggan={customer}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByLabelText(/ID Pelanggan/)).toHaveValue('512300001234');
    expect(screen.getByLabelText(/ID Pelanggan/)).toBeDisabled();
    expect(screen.getByLabelText(/^Nama/)).toHaveValue('SITI AMINAH');
    expect(screen.getByLabelText('Tarif')).toHaveValue('B1');
    expect(screen.getByLabelText('Jenis Pelanggan')).toHaveValue('Pascabayar');
    expect(screen.getByLabelText('Daya (VA)')).toHaveValue('1.300');
    expect(screen.getByLabelText('Alamat')).toHaveValue('Jl. Dermaga No. 1');
    expect(screen.getByLabelText('Feeder (opsional)')).toHaveValue('KM.2');

    await user.clear(screen.getByLabelText(/^Nama/));
    await user.type(screen.getByLabelText(/^Nama/), 'SITI AMINAH BARU');
    await user.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith(
        'customer-1',
        expect.objectContaining({
          customerId: '512300001234',
          name: 'SITI AMINAH BARU',
          feeder: 'KM.2',
        }),
      ),
    );
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
});
