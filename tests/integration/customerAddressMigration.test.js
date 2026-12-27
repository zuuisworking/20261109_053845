const Customer = require('../../backend/src/modules/customers/customerModel');
const migrateCustomerAddresses = require('../../backend/src/database/migrateCustomerAddresses');
const {
  clearTestDatabase,
  closeTestDatabase,
  connectTestDatabase,
} = require('../helpers/database');

beforeAll(async () => {
  await connectTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
});

afterAll(async () => {
  await closeTestDatabase();
});

describe('migrasi normalisasi alamat pelanggan (RT/RW + nomor rumah)', () => {
  beforeEach(async () => {
    await Customer.insertMany([
      {
        customerId: '520100000801',
        name: 'Nama Pelanggan Tetap',
        tariff: 'B1',
        powerRaw: '900',
        powerVa: 900,
        address: 'JL MABAR NO  RT/RW  /  XII',
        feeder: 'FEEDER-LAMA',
      },
      {
        customerId: '520100000802',
        name: 'Alamat Nomor Rumah',
        address: 'JL LABUHAN NO 7',
      },
      {
        customerId: '520100000803',
        name: 'Alamat Bersih',
        address: 'JL PASAR 1 REL MARELAN',
      },
    ]);
  });

  it('melaporkan perubahan tanpa menulis pada dry-run', async () => {
    const report = await migrateCustomerAddresses({
      apply: false,
      model: Customer,
      manageConnection: false,
    });

    expect(report).toMatchObject({
      status: 'dry-run-complete',
      totalCustomers: 3,
      matchedAddresses: 2,
      scannedAddresses: 2,
      changedAddresses: 2,
      updatedAddresses: 0,
      database: { writesPerformed: false },
    });

    const samples = report.samples.reduce((accumulator, sample) => {
      accumulator[sample.customerId] = sample;
      return accumulator;
    }, {});
    expect(samples['520100000801']).toMatchObject({
      before: 'JL MABAR NO  RT/RW  /  XII',
      after: 'JL MABAR',
    });
    expect(samples['520100000802']).toMatchObject({
      before: 'JL LABUHAN NO 7',
      after: 'JL LABUHAN',
    });

    // Dry-run tidak menulis apa pun.
    const customer = await Customer.findOne({ customerId: '520100000801' }).lean();
    expect(customer.address).toBe('JL MABAR NO  RT/RW  /  XII');
  });

  it('memperbarui hanya alamat dan tetap idempotent', async () => {
    const applied = await migrateCustomerAddresses({
      apply: true,
      model: Customer,
      manageConnection: false,
    });

    expect(applied).toMatchObject({
      status: 'complete',
      changedAddresses: 2,
      updatedAddresses: 2,
      database: { writesPerformed: true },
    });

    const first = await Customer.findOne({ customerId: '520100000801' }).lean();
    expect(first.address).toBe('JL MABAR');
    expect(first.name).toBe('Nama Pelanggan Tetap');
    expect(first.tariff).toBe('B1');
    expect(first.powerRaw).toBe('900');
    expect(first.powerVa).toBe(900);
    expect(first.feeder).toBe('FEEDER-LAMA');

    const second = await Customer.findOne({ customerId: '520100000802' }).lean();
    expect(second.address).toBe('JL LABUHAN');

    // Alamat yang sudah bersih tidak disentuh.
    const third = await Customer.findOne({ customerId: '520100000803' }).lean();
    expect(third.address).toBe('JL PASAR 1 REL MARELAN');

    const repeated = await migrateCustomerAddresses({
      apply: true,
      model: Customer,
      manageConnection: false,
    });
    expect(repeated).toMatchObject({
      matchedAddresses: 0,
      changedAddresses: 0,
      updatedAddresses: 0,
    });
  });
});