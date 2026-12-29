const EARTH_RADIUS_M = 6_371_000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Hitung jarak Haversine dalam meter (dibulatkan 2 angka desimal).
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const rLat1 = toRadians(lat1);
  const rLat2 = toRadians(lat2);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) *
      Math.cos(rLat2) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  const meters = EARTH_RADIUS_M * c;
  return Math.round(meters * 100) / 100;
}

export function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export interface ResolvedCoordinate {
  latitude: number;
  longitude: number;
  source: "tagged" | "source";
  taggedAt: string | null;
}

/**
 * Prioritas koordinat pelanggan sesuai PRD:
 * 1. tagged_lat/lng (hasil live tagging petugas)
 * 2. source_lat/lng (dari import Excel PLN)
 * 3. null jika belum ada koordinat sama sekali
 */
export function resolveCustomerCoordinate(customer: {
  taggedLat: number | null;
  taggedLng: number | null;
  taggedAt?: Date | string | null;
  sourceLat: number | null;
  sourceLng: number | null;
}): ResolvedCoordinate | null {
  if (
    customer.taggedLat !== null &&
    customer.taggedLng !== null &&
    isValidCoordinate(customer.taggedLat, customer.taggedLng)
  ) {
    const taggedAt =
      customer.taggedAt instanceof Date
        ? customer.taggedAt.toISOString()
        : customer.taggedAt ?? null;
    return {
      latitude: customer.taggedLat,
      longitude: customer.taggedLng,
      source: "tagged",
      taggedAt,
    };
  }

  if (
    customer.sourceLat !== null &&
    customer.sourceLng !== null &&
    isValidCoordinate(customer.sourceLat, customer.sourceLng)
  ) {
    return {
      latitude: customer.sourceLat,
      longitude: customer.sourceLng,
      source: "source",
      taggedAt: null,
    };
  }

  return null;
}

/**
 * Hitung kecepatan implisit dalam km/jam antara dua titik berurutan.
 * Mengembalikan Infinity jika jarak > 0 namun deltaMs <= 0.
 */
export function computeImplicitSpeedKmh(
  distanceMeters: number,
  deltaMs: number
): number {
  if (distanceMeters <= 0) return 0;
  if (deltaMs <= 0) return Number.POSITIVE_INFINITY;
  const km = distanceMeters / 1000;
  const hours = deltaMs / 3_600_000;
  return Math.round((km / hours) * 100) / 100;
}
