import type { AnalysisStatus } from '../../types';

/**
 * Status visual marker peta.
 *
 * - `normal`  : analisis tersedia dan tidak ada anomali visual.
 * - `pincang` : ketidakseimbangan fasa di atas batas 10% (visual warning/critical).
 * - `overload`: pembebanan Incoming di atas 80% kapasitas.
 * - `unknown` : data pengukuran tidak dapat dinilai (fail-closed).
 */
export type MarkerStatus = 'normal' | 'pincang' | 'overload' | 'unknown';

export interface MarkerStatusInput {
  /** Status visual dari backend (`normal` | `warning` | `critical` | `unknown`). */
  visualStatus?: AnalysisStatus | null;
  /** Flag overload dari backend; `null` bila analisis tidak dapat dinilai. */
  overloaded?: boolean | null;
}

export const MARKER_STATUS_LABELS: Record<MarkerStatus, string> = {
  normal: 'Normal',
  pincang: 'Pincang',
  overload: 'Overload',
  unknown: 'Belum dapat dinilai',
};

export interface MarkerColors {
  fill: string;
  stroke: string;
}

/**
 * Palet marker.
 *
 * Sesuai aturan tampilan peta: biru untuk kondisi normal, merah untuk trafo
 * pincang maupun overload, dan warna netral (abu-abu) untuk trafo yang belum
 * dapat dinilai. Pincang dan overload memakai dua rona merah berbeda supaya
 * tetap dapat dibedakan pada peta padat tanpa kehilangan rona "merah" pada
 * keduanya.
 */
export const MARKER_STATUS_COLORS: Record<MarkerStatus, MarkerColors> = {
  normal: { fill: '#00A2E9', stroke: '#005b82' },
  pincang: { fill: '#EF4444', stroke: '#B91C1C' },
  overload: { fill: '#DC2626', stroke: '#991B1B' },
  unknown: { fill: '#9CA3AF', stroke: '#4B5563' },
};

/**
 * Klasifikasi warna marker peta.
 *
 * Penentuan warna memakai `overloaded` dan `visualStatus` yang sudah
 * dihitung backend untuk periode yang sedang dipilih, sehingga warna marker
 * otomatis ikut periode WBP/LWBP.
 *
 * `recommendationStatus` sengaja TIDAK dipakai sebagai pemicu warna:
 * status rekomendasi bisa `critical` hanya karena arus netral di atas 40 A
 * (rekomendasi kritis: tidak seimbang > 15% atau netral > 40 A) tanpa
 * ketidakseimbangan fasa yang membuat marker terlihat salah.
 */
export function classifyMarkerStatus(point: MarkerStatusInput): MarkerStatus {
  if (point.overloaded === true) return 'overload';

  const visualStatus = point.visualStatus;
  if (visualStatus === 'normal') return 'normal';
  if (visualStatus === 'warning' || visualStatus === 'critical') return 'pincang';

  return 'unknown';
}

/** Legenda ringkas yang dipakai pada panel peta. */
export const MARKER_LEGEND: Array<{ status: MarkerStatus; label: string }> = [
  { status: 'normal', label: 'Normal' },
  { status: 'pincang', label: 'Pincang' },
  { status: 'overload', label: 'Overload' },
  { status: 'unknown', label: 'Belum dapat dinilai' },
];
