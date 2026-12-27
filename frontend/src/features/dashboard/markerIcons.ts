import L from 'leaflet';
import { MARKER_STATUS_COLORS, type MarkerStatus } from './markerStatus';

/**
 * Ikon marker non-padat.
 *
 * Leaflet memakai ikon bawaan yang warnanya biru. Supaya warna status pada
 * peta non-padat sama dengan peta padat (`L.circleMarker`), ikon pin dibuat
 * sendiri dengan warna status yang sama.
 *
 * Warna berasal dari palet konstan (`MARKER_STATUS_COLORS`), bukan dari data
 * pengguna, sehingga aman disisipkan sebagai HTML `divIcon`.
 */
export function createTrafoMarkerIcon(status: MarkerStatus): L.DivIcon {
  const { fill, stroke } = MARKER_STATUS_COLORS[status];
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="38" viewBox="0 0 26 38">',
    `<path d="M13 0C5.8 0 0 5.8 0 13c0 9.6 13 25 13 25s13-15.4 13-25C26 5.8 20.2 0 13 0z" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`,
    '<circle cx="13" cy="13" r="4.5" fill="#ffffff"/>',
    '</svg>',
  ].join('');

  return L.divIcon({
    className: 'sigap-trafo-marker',
    html: svg,
    iconSize: [26, 38],
    iconAnchor: [13, 38],
    popupAnchor: [0, -34],
  });
}
