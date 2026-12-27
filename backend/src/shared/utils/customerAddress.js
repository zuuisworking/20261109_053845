const RT_RW_BLOCK_PATTERN = /\bRT\s*\/\s*RW\b.*$/iu;

/**
 * Penanda "nomor rumah" di ujung alamat: kata utuh `NO` (case-insensitive)
 * diikuti isi nomor rumah opsional (angka, huruf, titik, strip) sampai akhir
 * teks. Hanya marker `NO` yang diakhiri alamat yang dihapus, sehingga angka
 * pada nama jalan/blok (mis. `PASAR 9`, `BLOK 02`, `LINGKUNGAN 15`) tetap utuh.
 *
 * Contoh yang dipotong: `NO`, `NO 212`, `No. 7`, `NO 19F`, `NO ..`, `NO --`.
 */
const HOUSE_NUMBER_PATTERN = /\s*\bNO\b[\s.]*[A-Za-z0-9-]*\s*$/iu;

/**
 * Membersihkan alamat pelanggan menjadi bentuk ringkas yang disimpan:
 *
 * 1. Menghapus blok `RT/RW` beserta isinya (contoh sumber canonical memuat
 *    `JL MANGAAN VIII MABAR NO  RT/RW  /  XII` meski field sumber kosong).
 * 2. Menghapus penanda nomor rumah di ujung alamat (`NO` + nomornya), sesuai
 *    permintaan customer dan ground-truth HTML yang menampilkan alamat bersih
 *    (`JL WONOGIRI MBR HILIR` dari `JL WONOGIRI MBR HILIR NO  RT/RW  /  IV`).
 *
 * Angka yang bukan bagian dari marker `NO` (nama jalan/blok/lingkungan) tidak
 * pernah dihapus.
 */
function normalizeCustomerAddress(value) {
  if (value === null || value === undefined) return null;

  let text = String(value).trim();
  if (!text) return null;

  const rtRwMatch = text.match(RT_RW_BLOCK_PATTERN);
  if (rtRwMatch && rtRwMatch.index !== undefined) {
    text = text.slice(0, rtRwMatch.index).trim();
    if (!text) return null;
  }

  const houseNumberMatch = text.match(HOUSE_NUMBER_PATTERN);
  if (houseNumberMatch && houseNumberMatch.index !== undefined) {
    text = text.slice(0, houseNumberMatch.index).trim();
  }

  return text || null;
}

function hasCustomerAddressRtRwBlock(value) {
  if (value === null || value === undefined) return false;
  return RT_RW_BLOCK_PATTERN.test(String(value));
}

/**
 * True jika, setelah blok RT/RW dihapus, alamat masih menyisakan penanda
 * nomor rumah di ujungnya (sehingga normalize akan mengubahnya).
 */
function hasCustomerAddressHouseNumber(value) {
  if (value === null || value === undefined) return false;
  const text = String(value);
  const rtRwMatch = text.match(RT_RW_BLOCK_PATTERN);
  const withoutRtRw =
    rtRwMatch && rtRwMatch.index !== undefined
      ? text.slice(0, rtRwMatch.index).trim()
      : text.trim();
  if (!withoutRtRw) return false;
  return HOUSE_NUMBER_PATTERN.test(withoutRtRw);
}

module.exports = {
  HOUSE_NUMBER_PATTERN,
  RT_RW_BLOCK_PATTERN,
  hasCustomerAddressHouseNumber,
  hasCustomerAddressRtRwBlock,
  normalizeCustomerAddress,
};