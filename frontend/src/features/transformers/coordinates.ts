import type { Transformer } from '../../types';

/**
 * Mengubah koordinat trafo menjadi tampilan `longitude, latitude` (bukan WKT
 * `POINT (longitude latitude)`) beserta tautan Google Maps.
 *
 * Sumber koordinat: `location.coordinates` (GeoJSON `[longitude, latitude]`)
 * bila ada, jika tidak fallback mengurai `rawCoordinates` WKT.
 */

const POINT_PATTERN = /POINT\s*\(\s*([-+]?\d+(?:\.\d+)?)\s+([-+]?\d+(?:\.\d+)?)\s*\)/i;

export interface CoordinateDisplay {
  /** Teks `longitude, latitude`. */
  text: string;
  /** Tautan Google Maps pada titik tersebut. */
  href: string;
}

export function formatCoordinateDisplay(
  trafo: Pick<Transformer, 'rawCoordinates' | 'location'> | null | undefined,
): CoordinateDisplay | null {
  if (!trafo) return null;

  let longitude: number | null = null;
  let latitude: number | null = null;

  const locationCoordinates = trafo.location?.coordinates;
  if (Array.isArray(locationCoordinates) && locationCoordinates.length === 2) {
    const [lon, lat] = locationCoordinates;
    if (Number.isFinite(lon) && Number.isFinite(lat)) {
      longitude = lon;
      latitude = lat;
    }
  }

  if (longitude === null || latitude === null) {
    const match = POINT_PATTERN.exec(String(trafo.rawCoordinates ?? ''));
    if (match) {
      const parsedLon = Number(match[1]);
      const parsedLat = Number(match[2]);
      if (Number.isFinite(parsedLon) && Number.isFinite(parsedLat)) {
        longitude = parsedLon;
        latitude = parsedLat;
      }
    }
  }

  if (longitude === null || latitude === null) return null;

  return {
    text: `${longitude}, ${latitude}`,
    href: `https://www.google.com/maps?q=${latitude},${longitude}`,
  };
}