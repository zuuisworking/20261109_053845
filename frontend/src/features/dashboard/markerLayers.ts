import L from 'leaflet';
import type { MapPoint } from '../../types';
import { createTrafoPopupContent } from './leafletPopup';
import { createTrafoMarkerIcon } from './markerIcons';
import {
  MARKER_STATUS_COLORS,
  MARKER_STATUS_LABELS,
  classifyMarkerStatus,
  type MarkerStatus,
} from './markerStatus';

export interface TrafoMarker {
  layer: L.Layer;
  status: MarkerStatus;
  statusLabel: string;
}

/**
 * Membuat layer marker untuk satu titik trafo.
 *
 * Renderer padat (`L.circleMarker`) dan renderer tidak padat (`L.marker` +
 * `divIcon`) memakai palet warna status yang sama sehingga warna marker pada
 * peta konsisten apa pun jumlah titik yang ditampilkan.
 */
export function createTrafoMarker(
  point: MapPoint,
  latitude: number,
  longitude: number,
  onSelectTrafo: (trafoId: string) => void,
  useCanvasMarkers: boolean,
): TrafoMarker {
  const status = classifyMarkerStatus(point);
  const colors = MARKER_STATUS_COLORS[status];
  const statusLabel = MARKER_STATUS_LABELS[status];

  const layer = useCanvasMarkers
    ? L.circleMarker([latitude, longitude], {
        radius: 5,
        color: colors.stroke,
        fillColor: colors.fill,
        fillOpacity: 0.85,
        opacity: 0.95,
        weight: 1,
      })
    : L.marker([latitude, longitude], {
        keyboard: false,
        riseOnHover: false,
        icon: createTrafoMarkerIcon(status),
        alt: point.name || '-',
        title: `${point.name || '-'} - ${statusLabel}`,
      });

  layer.bindPopup(createTrafoPopupContent(point, onSelectTrafo));

  return { layer, status, statusLabel };
}
