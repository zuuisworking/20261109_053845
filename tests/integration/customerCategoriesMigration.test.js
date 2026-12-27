const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');

const Customer = require('../../backend/src/modules/customers/customerModel');
const migrateCustomerCategories = require('../../backend/src/database/migrateCustomerCategories');
const {
  clearTestDatabase,
  closeTestDatabase,
  connectTestDatabase,
} = require('../helpers/database');

let fixturePath;

async function writeFixtureXlsx(rows) {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Sheet1');
  worksheet.addRow(['NO', 'IDPEL', 'NAMA', 'ALAMAT', 'TARIF', 'DAYA']);
  for (const row of rows) worksheet.addRow(row);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sigap-pascabayar-'));
  fixturePath = path.join(dir, 'DATA PASKABAYAR.xlsx');
  await workbook.xlsx.writeFile(fixturePath);
  return fixturePath;
}

beforeAll(async () => {
  await connectTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
});

afterAll(async () => {
  await closeTestDatabase();
  if (fixturePath) {
    fs.rmSync(path.dirname(fixturePath), { recursive: true, force: true });
  }
});

describe('migrasi kategori pelanggan + impor pascabayar', () => {
  it('dry-run melaporkan rencana impor pascabayar dan backfill jenis tanpa menulis', async () => {
    // Pelanggan lama: satu prabayar (tanpa jenis) dan satu yang akan berbenturan.
    await Customer.insertMany([
      {
        customerId: '520100000900',
        name: 'Pelanggan Lama Prabayar',
        tariff: 'R1MT',
        address: 'JL LAMA NO 9',
      },
      {
        customerId: '520100000901',
        name: 'Pelanggan Bentrok',
        tariff: 'R1MT',
        address: 'JL BENTROK',
        jenis: 'Prabayar',
      },
    ]);

    const source = await writeFixtureXlsx([
      [1, '520100000901', 'Tamu Bentrok', 'JL BENTROK NO 1 RT/RW / X', 'R1M', 900],
      [2, '520100000902', 'Tamu Pascabayar', 'JL PASCA NO 5 RT/RW / Y', 'R1M', 1300],
      [3, '520100000903', 'Tamu Pascabayar Tiga', 'JL BERSIH', 'B1', 2200],
    ]);

    const report = await migrateCustomerCategories({
      apply: false,
      source,
      model: Customer,
      manageConnection: false,
    });

    expect(report.status).toBe('dry-run-complete');
    expect(report.source.total).toBe(3);
    expect(report.postpaid).toMatchObject({
      read: 3,
      valid: 3,
      invalid: 0,
      toInsert: 2,
      duplicatesSkipped: 1,
      inserted: 0,
    });
    expect(report.jenisBackfill).toMatchObject({
      matched: 1,
      changed: 1,
      updated: 0,
    });
    expect(report.overlaps).toHaveLength(1);
    expect(report.overlaps[0]).toMatchObject({
      customerId: '520100000901',
      action: 'kept_existing',
    });
    expect(report.database.writesPerformed).toBe(false);

    // Dry-run tidak menulis apa pun.
    expect(await Customer.countDocuments({})).toBe(2);
    const lama = await Customer.findOne({ customerId: '520100000900' }).lean();
    expect(lama.jenis).toBeUndefined();
  });

  it('apply mengimpor pascabayar, membersihkan alamat, dan backfill jenis', async () => {
    await Customer.insertMany([
      {
        customerId: '520100000900',
        name: 'Pelanggan Lama Prabayar',
        tariff: 'R1MT',
        address: 'JL LAMA NO 9',
      },
      {
        customerId: '520100000901',
        name: 'Pelanggan Bentrok',
        tariff: 'R1MT',
        address: 'JL BENTROK',
        jenis: 'Prabayar',
      },
    ]);

    const source = await writeFixtureXlsx([
      [1, '520100000901', 'Tamu Bentrok', 'JL BENTROK NO 1 RT/RW / X', 'R1M', 900],
      [2, '520100000902', 'Tamu Pascabayar', 'JL PASCA NO 5 RT/RW / Y', 'R1M', 1300],
      [3, '520100000903', 'Tamu Pascabayar Tiga', 'JL BERSIH', 'B1', 2200],
    ]);

    const report = await migrateCustomerCategories({
      apply: true,
      source,
      model: Customer,
      manageConnection: false,
    });

    expect(report.status).toBe('complete');
    expect(report.postpaid.inserted).toBe(2);
    expect(report.jenisBackfill.updated).toBe(1);
    expect(report.database.writesPerformed).toBe(true);

    // Total: 2 lama + 2 pascabayar baru.
    expect(await Customer.countDocuments({})).toBe(4);

    // Pelanggan lama dapat backfill jenis dari tarif (R1MT -> Prabayar).
    const lama = await Customer.findOne({ customerId: '520100000900' }).lean();
    expect(lama.jenis).toBe('Prabayar');

    // Yang berbentrok tetap Prabayar (bukan ditimpa pascabayar).
    const bentrok = await Customer.findOne({ customerId: '520100000901' }).lean();
    expect(bentrok.jenis).toBe('Prabayar');
    expect(bentrok.name).toBe('Pelanggan Bentrok');

    // Pascabayar baru: jenis Pascabayar, alamat bersih, powerVa terisi.
    const pascabayar = await Customer.findOne({ customerId: '520100000902' }).lean();
    expect(pascabayar.jenis).toBe('Pascabayar');
    expect(pascabayar.address).toBe('JL PASCA');
    expect(pascabayar.powerVa).toBe(1300);
    expect(pascabayar.tariff).toBe('R1M');

    const bersih = await Customer.findOne({ customerId: '520100000903' }).lean();
    expect(bersih.jenis).toBe('Pascabayar');
    expect(bersih.address).toBe('JL BERSIH');
  });

  it('idempotent: menjalankan apply dua kali tidak menduplikasi', async () => {
    const source = await writeFixtureXlsx([
      [1, '520100000904', 'Tamu Idempotent', 'JL IDENTITY NO 2', 'R1M', 900],
    ]);

    const first = await migrateCustomerCategories({
      apply: true,
      source,
      model: Customer,
      manageConnection: false,
    });
    expect(first.postpaid.inserted).toBe(1);

    const second = await migrateCustomerCategories({
      apply: true,
      source,
      model: Customer,
      manageConnection: false,
    });
    expect(second.postpaid.inserted).toBe(0);
    expect(second.postpaid.duplicatesSkipped).toBe(1);
    expect(await Customer.countDocuments({ customerId: '520100000904' })).toBe(1);
  });

  it('menolak baris dengan ID Pelanggan tidak valid', async () => {
    const source = await writeFixtureXlsx([
      [1, 'bukan-12-digit', 'Tamu Rusak', 'JL RUSAK', 'R1M', 900],
      [2, '520100000905', 'Tamu Valid', 'JL VALID', 'R1M', 900],
    ]);

    const report = await migrateCustomerCategories({
      apply: true,
      source,
      model: Customer,
      manageConnection: false,
    });

    expect(report.postpaid.invalid).toBe(1);
    expect(report.postpaid.inserted).toBe(1);
    expect(await Customer.findOne({ customerId: '520100000905' })).not.toBeNull();
  });
});