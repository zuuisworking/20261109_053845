export const MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

/**
 * Format tanggal ground truth `formatTanggalIndonesia()`:
 * `26 November 2026` dan `26 November 2026 (08:30)`.
 *
 * Nilai yang bukan tanggal ISO dikembalikan apa adanya; nilai kosong menjadi
 * `null` agar pemanggil dapat memilih label pengganti sendiri.
 */
export function formatTanggalIndonesia(
  value?: string | null,
  time?: string | null,
): string | null {
  if (!value) return null;
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(value);
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(monthIndex) || !Number.isFinite(day)) {
    return String(value);
  }
  if (monthIndex < 0 || monthIndex > 11) return String(value);
  const base = `${day} ${MONTHS[monthIndex]} ${year}`;
  return time ? `${base} (${time})` : base;
}

/** Tanggal lokal hari ini dalam bentuk `YYYY-MM-DD`, seperti ground truth. */
export function todayIsoDate(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
