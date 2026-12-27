import type { Analysis, MeasurementIncoming, Period, Transformer } from '../../types';

/**
 * Analisis incoming satu periode untuk dialog pengukuran beban.
 *
 * Formula mengikuti ground truth `hitungAnalisisIncoming()` pada
 * `.temp/sigap/SIGAP ULP LABUHAN.html`: rata-rata arus incoming, simpangan
 * maksimum dari rata-rata, arus nominal dari kapasitas kVA pada 400 V, dan
 * persentase pembebanan. Nilai kosong diperlakukan sebagai 0 seperti pada
 * ground truth; kapasitas tidak diketahui memakai 100 kVA.
 */
export function computeIncomingAnalysis(
  incoming: Partial<MeasurementIncoming> | null | undefined,
  capacityKva: number | null | undefined,
): {
  ir: number;
  is: number;
  it: number;
  inVal: number;
  iAvg: number;
  nominalA: number;
  kva: number;
  unbalance: number;
  loadingPercent: number;
} {
  const ir = Number(incoming?.r ?? 0) || 0;
  const is = Number(incoming?.s ?? 0) || 0;
  const it = Number(incoming?.t ?? 0) || 0;
  const inVal = Number(incoming?.n ?? 0) || 0;

  const iAvg = (ir + is + it) / 3;
  const maxDiff = Math.max(Math.abs(ir - iAvg), Math.abs(is - iAvg), Math.abs(it - iAvg));
  const unbalance = iAvg > 0 ? (maxDiff / iAvg) * 100 : 0;

  const kva = capacityKva && capacityKva > 0 ? capacityKva : 100;
  const nominalA = (kva * 1000) / (Math.sqrt(3) * 400);
  const loadingPercent = nominalA > 0 ? (iAvg / nominalA) * 100 : 0;

  return { ir, is, it, inVal, iAvg, nominalA, kva, unbalance, loadingPercent };
}

export function getTransformerAnalysis(
  transformer: Transformer,
  period: Period,
): Partial<Analysis> | null {
  const analysis = transformer.analysis;
  if (!analysis) return null;
  if ('wbp' in analysis || 'lwbp' in analysis) {
    const analysisByPeriod = analysis as Partial<Record<Period, Analysis>>;
    return analysisByPeriod[period] ?? null;
  }
  return analysis as Partial<Analysis>;
}

function deriveRecommendationStatus(
  available: boolean,
  overloaded: boolean,
  unbalancePercent: number | null,
  neutralCurrent: number | null,
): NonNullable<Analysis['recommendationStatus']> {
  if (!available) return 'unknown';
  if (
    overloaded ||
    (unbalancePercent !== null && unbalancePercent > 15) ||
    (neutralCurrent !== null && neutralCurrent > 40)
  ) {
    return 'critical';
  }
  if (unbalancePercent !== null && unbalancePercent > 10) return 'warning';
  return 'normal';
}

function deriveVisualStatus(
  available: boolean,
  unbalancePercent: number | null,
): NonNullable<Analysis['visualStatus']> {
  if (!available) return 'unknown';
  if (unbalancePercent !== null && unbalancePercent > 20) return 'critical';
  if (unbalancePercent !== null && unbalancePercent > 10) return 'warning';
  return 'normal';
}

export function getAnalysisPresentation(analysis: Partial<Analysis> | null): Analysis | null {
  if (!analysis) return null;

  const loadingPercent = analysis.loadingPercent ?? null;
  const averageCurrent = analysis.averageCurrent ?? analysis.iAvg ?? null;
  const unbalancePercent = analysis.unbalancePercent ?? analysis.unbalance ?? null;
  const nominalCurrent = analysis.nominalCurrent ?? analysis.nominalA ?? null;
  const neutralCurrent = analysis.neutralCurrent ?? analysis.inVal ?? null;
  const available =
    analysis.available ??
    analysis.isApplicable ??
    (unbalancePercent !== null || loadingPercent !== null);
  const overloaded =
    analysis.overloaded ??
    analysis.isOverload ??
    (loadingPercent !== null && loadingPercent > 80);
  const isPincang =
    analysis.isPincang ?? (unbalancePercent !== null && unbalancePercent > 10);
  const recommendationStatus =
    analysis.recommendationStatus ??
    deriveRecommendationStatus(
      available,
      overloaded,
      unbalancePercent,
      neutralCurrent,
    );
  const visualStatus =
    analysis.visualStatus ?? deriveVisualStatus(available, unbalancePercent);

  const labelStatus =
    analysis.labelStatus ||
    (overloaded
      ? 'Overload'
      : recommendationStatus === 'critical'
        ? 'Kritis'
        : recommendationStatus === 'warning'
          ? 'Peringatan'
          : available
            ? 'Normal'
            : 'Belum Dapat Dinilai');
  const badgeClass =
    analysis.badgeClass ||
    (overloaded
      ? 'bg-red-100 text-red-700'
      : recommendationStatus === 'critical'
        ? 'bg-red-100 text-red-700'
        : recommendationStatus === 'warning'
          ? 'bg-amber-100 text-amber-700'
          : available
            ? 'bg-emerald-100 text-emerald-700'
            : 'bg-gray-100 text-gray-600');
  const rekomendasi =
    analysis.rekomendasi ||
    (overloaded
      ? 'Disarankan melakukan up-rating kapasitas atau pelimpahan beban.'
      : recommendationStatus === 'critical'
        ? 'Prioritas tinggi: lakukan pemerataan beban fasa segera.'
        : recommendationStatus === 'warning'
          ? 'Pantau ketidakseimbangan fasa dan lakukan perbaikan bila meningkat.'
          : available
            ? 'Kondisi pembebanan masih dalam batas aman.'
            : 'Data analisis belum tersedia.');

  return {
    period: analysis.period ?? 'wbp',
    ir: analysis.ir ?? null,
    is: analysis.is ?? null,
    it: analysis.it ?? null,
    inVal: neutralCurrent,
    iAvg: averageCurrent,
    nominalA: nominalCurrent,
    kva: analysis.kva ?? null,
    unbalance: unbalancePercent,
    loadingPercent,
    isPincang,
    isOverload: overloaded,
    available,
    averageCurrent,
    unbalancePercent,
    nominalCurrent,
    neutralCurrent,
    visualStatus,
    recommendationStatus,
    overloaded,
    isApplicable: available,
    loadingApplicable: analysis.loadingApplicable ?? loadingPercent !== null,
    labelStatus,
    badgeClass,
    rekomendasi,
  };
}
