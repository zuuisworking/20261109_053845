import { describe, expect, it } from 'vitest';
import {
  computeIncomingAnalysis,
  getAnalysisPresentation,
} from '../src/features/transformers/analysis';

describe('Kontrak presentasi analisis kelistrikan', () => {
  it('memisahkan status rekomendasi kritis dan status visual kritis', () => {
    const criticalRecommendation = getAnalysisPresentation({
      period: 'wbp',
      available: true,
      averageCurrent: 100,
      unbalancePercent: 16,
      nominalCurrent: 144,
      neutralCurrent: 0,
      loadingPercent: 70,
      overloaded: false,
      visualStatus: 'warning',
      recommendationStatus: 'critical',
    });

    expect(criticalRecommendation).toMatchObject({
      available: true,
      averageCurrent: 100,
      unbalancePercent: 16,
      nominalCurrent: 144,
      neutralCurrent: 0,
      overloaded: false,
      visualStatus: 'warning',
      recommendationStatus: 'critical',
      labelStatus: 'Kritis',
      isPincang: true,
    });
  });

  it('menurunkan status visual dan rekomendasi dari metrik kanonik', () => {
    const visualCritical = getAnalysisPresentation({
      period: 'lwbp',
      available: true,
      averageCurrent: 100,
      unbalancePercent: 21,
      nominalCurrent: 144,
      neutralCurrent: 0,
      loadingPercent: 70,
    });

    expect(visualCritical).toMatchObject({
      visualStatus: 'critical',
      recommendationStatus: 'critical',
      labelStatus: 'Kritis',
    });
  });

  it('menghitung analisis incoming sesuai formula ground truth pengukuran beban', () => {
    const result = computeIncomingAnalysis({ r: 9, s: 0, t: 8, n: 6 }, 50);

    expect(result.ir).toBe(9);
    expect(result.is).toBe(0);
    expect(result.it).toBe(8);
    expect(result.inVal).toBe(6);
    expect(result.iAvg).toBeCloseTo(5.6667, 3);
    expect(result.nominalA).toBeCloseTo(72.1688, 3);
    expect(result.loadingPercent).toBeCloseTo(7.851, 2);
    expect(result.unbalance).toBeCloseTo(100, 5);
  });

  it('memperlakukan arus kosong sebagai nol dan kapasitas tidak diketahui sebagai 100 kVA', () => {
    const result = computeIncomingAnalysis(null, null);

    expect(result).toMatchObject({
      ir: 0,
      is: 0,
      it: 0,
      inVal: 0,
      iAvg: 0,
      kva: 100,
      unbalance: 0,
      loadingPercent: 0,
    });
    expect(result.nominalA).toBeCloseTo(144.3376, 3);
  });

  it('menjaga data yang tidak dapat dinilai tetap unknown', () => {
    const unavailable = getAnalysisPresentation({
      period: 'wbp',
      available: false,
      averageCurrent: null,
      unbalancePercent: null,
      nominalCurrent: null,
      neutralCurrent: null,
      loadingPercent: null,
      overloaded: null,
    });

    expect(unavailable).toMatchObject({
      available: false,
      isApplicable: false,
      isPincang: false,
      isOverload: false,
      overloaded: false,
      visualStatus: 'unknown',
      recommendationStatus: 'unknown',
      labelStatus: 'Belum Dapat Dinilai',
    });
  });
});
