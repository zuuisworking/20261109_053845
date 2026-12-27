const {
  hasCustomerAddressHouseNumber,
  hasCustomerAddressRtRwBlock,
  normalizeCustomerAddress,
} = require('../../backend/src/shared/utils/customerAddress');

describe('normalisasi alamat pelanggan', () => {
  it('menghapus seluruh blok RT/RW beserta nilai setelahnya', () => {
    expect(
      normalizeCustomerAddress(
        'JL MANGAAN VIII MABAR NO  RT/RW  /  XII',
      ),
    ).toBe('JL MANGAAN VIII MABAR');

    expect(
      normalizeCustomerAddress('JL MASJID ULAYAT GG KUALA DELI NO    RT/RW  /'),
    ).toBe('JL MASJID ULAYAT GG KUALA DELI');
  });

  it('menangani variasi spasi, kapitalisasi, dan pemisah RT/RW', () => {
    expect(
      normalizeCustomerAddress('Jalan Sinematik No 12 RT / RW 0 / 0 TERJUN'),
    ).toBe('Jalan Sinematik');
  });

  it('menghapus penanda nomor rumah di ujung alamat', () => {
    expect(normalizeCustomerAddress('JL WONOGIRI MBR HILIR NO')).toBe(
      'JL WONOGIRI MBR HILIR',
    );
    expect(normalizeCustomerAddress('JL MAGNOLIA X BLOK 02 NO 212')).toBe(
      'JL MAGNOLIA X BLOK 02',
    );
    expect(normalizeCustomerAddress('JL BAHARI NO 19F')).toBe('JL BAHARI');
    expect(normalizeCustomerAddress('Jalan Labuhan No. 7')).toBe(
      'Jalan Labuhan',
    );
    expect(normalizeCustomerAddress('JL PONDOK SENG PASAR 9 NO --')).toBe(
      'JL PONDOK SENG PASAR 9',
    );
    expect(normalizeCustomerAddress('JL MARELAN 4 PR.GREEN PURI NO A4')).toBe(
      'JL MARELAN 4 PR.GREEN PURI',
    );
  });

  it('tidak menghapus angka yang bukan bagian dari marker NO', () => {
    expect(normalizeCustomerAddress('JL PASAR 1 REL MARELAN')).toBe(
      'JL PASAR 1 REL MARELAN',
    );
    expect(normalizeCustomerAddress('JL MAGNOLIA X BLOK 02')).toBe(
      'JL MAGNOLIA X BLOK 02',
    );
    expect(normalizeCustomerAddress('JL NO 5 MARELAN')).toBe('JL NO 5 MARELAN');
  });

  it('mempertahankan alamat yang sudah bersih', () => {
    expect(normalizeCustomerAddress('  Jalan Labuhan  ')).toBe('Jalan Labuhan');
    expect(normalizeCustomerAddress('   ')).toBeNull();
    expect(normalizeCustomerAddress(null)).toBeNull();
    expect(normalizeCustomerAddress('NO')).toBeNull();
  });

  it('mendeteksi keberadaan blok RT/RW dan nomor rumah tanpa mengubah nilai', () => {
    expect(hasCustomerAddressRtRwBlock('Alamat RT/RW 0 / 0')).toBe(true);
    expect(hasCustomerAddressRtRwBlock('Alamat tanpa blok')).toBe(false);

    expect(hasCustomerAddressHouseNumber('JL X NO 212')).toBe(true);
    expect(hasCustomerAddressHouseNumber('JL X NO  RT/RW  /  IV')).toBe(true);
    expect(hasCustomerAddressHouseNumber('JL PASAR 1 REL MARELAN')).toBe(false);
  });
});