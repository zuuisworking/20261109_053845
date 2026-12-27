const CUSTOMER_JENIS_PRABAYAR = 'Prabayar';
const CUSTOMER_JENIS_PASCABAYAR = 'Pascabayar';
const CUSTOMER_JENIS_VALUES = [CUSTOMER_JENIS_PRABAYAR, CUSTOMER_JENIS_PASCABAYAR];

/**
 * Normalisasi nilai jenis pelanggan menjadi 'Prabayar'/'Pascabayar' (null bila
 * tidak dikenali). Mengikuti logika ground-truth HTML: 'pasca' dicek lebih
 * dahulu lalu 'pra'.
 */
function normalizeCustomerJenis(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().toLowerCase();
  if (!text) return null;
  if (text.includes('pasca')) return CUSTOMER_JENIS_PASCABAYAR;
  if (text.includes('pra')) return CUSTOMER_JENIS_PRABAYAR;
  return null;
}

/**
 * Turunkan jenis dari kode tarif: tarif berakhiran 'T' (token) = Prabayar,
 * selain itu = Pascabayar. Bagian sebelum '/' dipakai bila tarif berformat
 * "R1MT / 900 VA". Tarif kosong diperlakukan sebagai Pascabayar (sama seperti
 * ground-truth HTML).
 */
function deriveCustomerJenisFromTariff(tariff) {
  const tariffPart = String(tariff ?? '').split('/')[0].trim().toUpperCase();
  return tariffPart.endsWith('T')
    ? CUSTOMER_JENIS_PRABAYAR
    : CUSTOMER_JENIS_PASCABAYAR;
}

/**
 * Nilai jenis yang akan disimpan: pakai nilai eksplisit bila valid, jika tidak
 * turunkan dari tarif. Selalu mengembalikan 'Prabayar' atau 'Pascabayar'.
 */
function resolveCustomerJenis(jenis, tariff) {
  const normalized = normalizeCustomerJenis(jenis);
  if (normalized) return normalized;
  return deriveCustomerJenisFromTariff(tariff);
}

module.exports = {
  CUSTOMER_JENIS_PRABAYAR,
  CUSTOMER_JENIS_PASCABAYAR,
  CUSTOMER_JENIS_VALUES,
  deriveCustomerJenisFromTariff,
  normalizeCustomerJenis,
  resolveCustomerJenis,
};