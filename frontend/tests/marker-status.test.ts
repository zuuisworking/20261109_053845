import { describe, expect, it, vi } from 'vitest';
import L from 'leaflet';
import {
  MARKER_STATUS_COLORS,
  classifyMarkerStatus,
} from '../src/features/dashboard/markerStatus';
import { createTrafoMarker } from '../src/features/dashboard/markerLayers';
import type { MapPoint } from '../src/types';

function point(overrides: Partial<MapPoint> = {}): MapPoint {
  return {
    id: 'trafo-1',
    name: 'ML.255 KM.2',
    feeder: 'KM.2',
    capacity: '100 kVA',
    capacityKva: 100,
    brand: 'Voltra',
    grounding: 'Ada',
    visualStatus: 'normal',
    recommendationStatus: 'normal',
    overloaded: false,
    coordinates: [98.6665, 3.6662],
    ...overrides,
  };
}

const BLUE = '#00A2E9';

describe('Klasifikasi status marker peta', () => {
  it('menandai trafo normal dengan warna biru', () => {
    expect(classifyMarkerStatus(point())).toBe('normal');
    expect(MARKER_STATUS_COLORS.normal.fill).toBe(BLUE);
  });

  it('menandai trafo pincang dengan warna merah pada warning maupun critical', () => {
    expect(classifyMarkerStatus(point({ visualStatus: 'warning' }))).toBe('pincang');
    expect(classifyMarkerStatus(point({ visualStatus: 'critical' }))).toBe('pincang');
    expect(MARKER_STATUS_COLORS.pincang.fill).not.toBe(BLUE);
    expect(MARKER_STATUS_COLORS.pincang.fill.toLowerCase()).toMatch(/^#(ef4444|dc2626|ed1c24)$/);
  });

  it('menandai trafo overload dengan warna merah dan lebih diprioritaskan daripada status visual', () => {
    expect(classifyMarkerStatus(point({ overloaded: true }))).toBe('overload');
    expect(
      classifyMarkerStatus(point({ overloaded: true, visualStatus: 'normal' })),
    ).toBe('overload');
    expect(
      classifyMarkerStatus(point({ overloaded: true, visualStatus: 'critical' })),
    ).toBe('overload');
    expect(MARKER_STATUS_COLORS.overload.fill).not.toBe(BLUE);
    expect(MARKER_STATUS_COLORS.overload.fill.toLowerCase()).toMatch(/^#(ef4444|dc2626|ed1c24)$/);
  });

  it('menandai trafo tanpa analisis dengan warna netral', () => {
    expect(classifyMarkerStatus(point({ visualStatus: 'unknown', overloaded: null }))).toBe(
      'unknown',
    );
    expect(classifyMarkerStatus(point({ visualStatus: undefined, overloaded: null }))).toBe(
      'unknown',
    );
    expect(MARKER_STATUS_COLORS.unknown.fill).toBe('#9CA3AF');
  });

  it('tidak memakai recommendationStatus sebagai pemicu warna', () => {
    // Status rekomendasi boleh 'critical' hanya karena arus netral > 40 A
    // (rekomendasi > 15% atau netral > 40 A) tanpa anomali visual fasa.
    expect(
      classifyMarkerStatus(point({ visualStatus: 'normal', recommendationStatus: 'critical' })),
    ).toBe('normal');
    expect(
      classifyMarkerStatus(point({ visualStatus: 'unknown', recommendationStatus: 'critical' })),
    ).toBe('unknown');
  });

  it('mengikuti periode analisis karena status dihitung backend per periode', () => {
    const wbp = point({ id: 'trafo-wbp', visualStatus: 'critical', overloaded: false });
    const lwbp = point({ id: 'trafo-lwbp', visualStatus: 'normal', overloaded: false });

    expect(classifyMarkerStatus(wbp)).toBe('pincang');
    expect(classifyMarkerStatus(lwbp)).toBe('normal');
  });
});

describe('Warna marker pada renderer peta', () => {
  const onSelectTrafo = vi.fn();

  it('memakai warna status yang sama untuk renderer padat dan tidak padat', () => {
    const target = point({ visualStatus: 'warning' });

    const dense = createTrafoMarker(target, 3.6662, 98.6665, onSelectTrafo, true);
    const denseOptions = (dense.layer as L.CircleMarker).options;
    expect(dense.status).toBe('pincang');
    expect(denseOptions.fillColor).toBe(MARKER_STATUS_COLORS.pincang.fill);

    const sparse = createTrafoMarker(target, 3.6662, 98.6665, onSelectTrafo, false);
    const sparseIcon = (sparse.layer as L.Marker).getIcon() as L.DivIcon;
    expect(sparse.status).toBe('pincang');
    expect(sparseIcon.options.html).toContain(MARKER_STATUS_COLORS.pincang.fill);
  });

  it('memakai warna biru untuk marker normal dan netral untuk marker unknown', () => {
    const normal = createTrafoMarker(point(), 3.6662, 98.6665, onSelectTrafo, true);
    expect((normal.layer as L.CircleMarker).options.fillColor).toBe(BLUE);

    const unknown = createTrafoMarker(
      point({ visualStatus: 'unknown', overloaded: null }),
      3.6662,
      98.6665,
      onSelectTrafo,
      true,
    );
    expect((unknown.layer as L.CircleMarker).options.fillColor).toBe('#9CA3AF');
  });

  it('memakai warna merah untuk marker overload pada kedua renderer', () => {
    const target = point({ overloaded: true });

    const dense = createTrafoMarker(target, 3.6662, 98.6665, onSelectTrafo, true);
    expect((dense.layer as L.CircleMarker).options.fillColor).toBe(
      MARKER_STATUS_COLORS.overload.fill,
    );

    const sparse = createTrafoMarker(target, 3.6662, 98.6665, onSelectTrafo, false);
    expect(((sparse.layer as L.Marker).getIcon() as L.DivIcon).options.html).toContain(
      MARKER_STATUS_COLORS.overload.fill,
    );
  });

  it('menyimpan popup Buka Detail yang memanggil penwahl trafo', () => {
    const target = point({ id: 'trafo-popup' });
    const marker = createTrafoMarker(target, 3.6662, 98.6665, onSelectTrafo, false);
    const popup = marker.layer.getPopup();
    expect(popup).not.toBeNull();

    const content = popup?.getContent() as HTMLElement;
    const button = content.querySelector<HTMLButtonElement>('button');
    button?.click();
    expect(onSelectTrafo).toHaveBeenCalledWith('trafo-popup');
  });
});
