import {
  EARTH_MEAN_RADIUS_KM,
  WGS84_ECCENTRICITY_SQUARED,
  WGS84_EQUATORIAL_RADIUS_KM,
} from './constants'
import type { GeoPoint } from './types'

export const degToRad = (degrees: number) => (degrees * Math.PI) / 180
export const radToDeg = (radians: number) => (radians * 180) / Math.PI

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function normalizeLonDeg(lon: number) {
  const normalized = ((((lon + 180) % 360) + 360) % 360) - 180
  return normalized === -180 ? 180 : normalized
}

export function normalizeAngleDeg(angle: number) {
  return (((angle % 360) + 360) % 360)
}

export function normalizeDeltaLonDeg(delta: number) {
  return ((((delta + 180) % 360) + 360) % 360) - 180
}

export function unwrapLonNear(lon: number, referenceLon: number) {
  let unwrapped = lon
  while (unwrapped - referenceLon > 180) unwrapped -= 360
  while (unwrapped - referenceLon < -180) unwrapped += 360
  return unwrapped
}

export function haversineDistanceKm(a: GeoPoint, b: GeoPoint) {
  const lat1 = degToRad(a.lat)
  const lat2 = degToRad(b.lat)
  const dLat = lat2 - lat1
  const dLon = degToRad(normalizeDeltaLonDeg(b.lon - a.lon))
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_MEAN_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function initialBearingDeg(a: GeoPoint, b: GeoPoint) {
  const lat1 = degToRad(a.lat)
  const lat2 = degToRad(b.lat)
  const dLon = degToRad(normalizeDeltaLonDeg(b.lon - a.lon))
  const y = Math.sin(dLon) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
  return normalizeAngleDeg(radToDeg(Math.atan2(y, x)))
}

export function destinationPoint(start: GeoPoint, bearingDeg: number, distanceKm: number): GeoPoint {
  const angularDistance = distanceKm / EARTH_MEAN_RADIUS_KM
  const bearing = degToRad(bearingDeg)
  const lat1 = degToRad(start.lat)
  const lon1 = degToRad(start.lon)

  const sinLat1 = Math.sin(lat1)
  const cosLat1 = Math.cos(lat1)
  const sinAngular = Math.sin(angularDistance)
  const cosAngular = Math.cos(angularDistance)

  const lat2 = Math.asin(sinLat1 * cosAngular + cosLat1 * sinAngular * Math.cos(bearing))
  const lon2 = lon1 + Math.atan2(
    Math.sin(bearing) * sinAngular * cosLat1,
    cosAngular - sinLat1 * Math.sin(lat2),
  )

  return {
    lat: clamp(radToDeg(lat2), -90, 90),
    lon: normalizeLonDeg(radToDeg(lon2)),
  }
}

export function interpolateGreatCircle(a: GeoPoint, b: GeoPoint, fraction: number): GeoPoint {
  const clampedFraction = clamp(fraction, 0, 1)
  const distance = haversineDistanceKm(a, b)
  if (distance < 1e-6) return { ...a }
  return destinationPoint(a, initialBearingDeg(a, b), distance * clampedFraction)
}

export function geodesicCircle(center: GeoPoint, radiusKm: number, vertices = 96): GeoPoint[] {
  const points: GeoPoint[] = []
  for (let i = 0; i < vertices; i += 1) {
    points.push(destinationPoint(center, (i / vertices) * 360, radiusKm))
  }
  return points
}

export function crossTrackDistanceToSegmentKm(point: GeoPoint, start: GeoPoint, end: GeoPoint) {
  const segmentDistanceKm = haversineDistanceKm(start, end)
  if (segmentDistanceKm < 1e-6) return haversineDistanceKm(point, start)

  const delta13 = haversineDistanceKm(start, point) / EARTH_MEAN_RADIUS_KM
  const theta13 = degToRad(initialBearingDeg(start, point))
  const theta12 = degToRad(initialBearingDeg(start, end))
  const deltaXt = Math.asin(clamp(Math.sin(delta13) * Math.sin(theta13 - theta12), -1, 1))
  const cosXt = Math.cos(deltaXt)
  const alongTrack = cosXt === 0 ? 0 : Math.acos(clamp(Math.cos(delta13) / cosXt, -1, 1))
  const segmentAngularDistance = segmentDistanceKm / EARTH_MEAN_RADIUS_KM

  if (Number.isNaN(alongTrack) || alongTrack < 0) return haversineDistanceKm(point, start)
  if (alongTrack > segmentAngularDistance) return haversineDistanceKm(point, end)
  return Math.abs(deltaXt) * EARTH_MEAN_RADIUS_KM
}

export function geodeticToEcefKm(point: GeoPoint, heightKm: number): [number, number, number] {
  const lat = degToRad(point.lat)
  const lon = degToRad(point.lon)
  const sinLat = Math.sin(lat)
  const cosLat = Math.cos(lat)
  const primeVerticalRadius = WGS84_EQUATORIAL_RADIUS_KM / Math.sqrt(1 - WGS84_ECCENTRICITY_SQUARED * sinLat ** 2)

  const x = (primeVerticalRadius + heightKm) * cosLat * Math.cos(lon)
  const y = (primeVerticalRadius + heightKm) * cosLat * Math.sin(lon)
  const z = (primeVerticalRadius * (1 - WGS84_ECCENTRICITY_SQUARED) + heightKm) * sinLat

  return [x, y, z]
}

export function ecefToGeodetic(xKm: number, yKm: number, zKm: number) {
  const a = WGS84_EQUATORIAL_RADIUS_KM
  const e2 = WGS84_ECCENTRICITY_SQUARED
  const lon = Math.atan2(yKm, xKm)
  const p = Math.hypot(xKm, yKm)
  let lat = Math.atan2(zKm, p * (1 - e2))
  let heightKm = 0

  for (let i = 0; i < 5; i += 1) {
    const sinLat = Math.sin(lat)
    const primeVerticalRadius = a / Math.sqrt(1 - e2 * sinLat ** 2)
    heightKm = p / Math.cos(lat) - primeVerticalRadius
    lat = Math.atan2(zKm, p * (1 - e2 * primeVerticalRadius / (primeVerticalRadius + heightKm)))
  }

  return {
    lat: clamp(radToDeg(lat), -90, 90),
    lon: normalizeLonDeg(radToDeg(lon)),
    heightKm,
  }
}
