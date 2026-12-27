import { describe, expect, it } from 'vitest';
import {
  formatTanggalIndonesia,
  todayIsoDate,
} from '../src/features/transformers/format';

describe('Format tanggal Indonesia', () => {
  it('memakai nama bulan panjang seperti ground truth', () => {
    expect(formatTanggalIndonesia('2026-11-27')).toBe('27 November 2026');
    expect(formatTanggalIndonesia('2026-01-01')).toBe('1 Januari 2026');
  });

  it('menambahkan jam dalam tanda kurung bila tersedia', () => {
    expect(formatTanggalIndonesia('2026-11-26', '08:30')).toBe(
      '26 November 2026 (08:30)',
    );
  });

  it('mengembalikan nilai asli untuk format yang tidak dikenali', () => {
    expect(formatTanggalIndonesia('Data Awal')).toBe('Data Awal');
    expect(formatTanggalIndonesia('2026-13-01')).toBe('2026-13-01');
    expect(formatTanggalIndonesia(null)).toBeNull();
  });

  it('membentuk tanggal lokal ISO untuk nilai awal form', () => {
    expect(todayIsoDate(new Date(2026, 10, 9, 23, 59))).toBe('2026-11-09');
  });
});
