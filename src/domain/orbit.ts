import {
  DEFAULT_EPOCH_ISO,
  EARTH_GRAVITATIONAL_PARAMETER_KM3_S2,
  EARTH_J2,
  EARTH_MEAN_RADIUS_KM,
  EARTH_ROTATION_RATE_RAD_S,
  SECONDS_PER_DAY,
  WGS84_EQUATORIAL_RADIUS_KM,
} from './constants'
import {
  clamp,
  crossTrackDistanceToSegmentKm,
  degToRad,
  ecefToGeodetic,
  haversineDistanceKm,
  initialBearingDeg,
  normalizeAngleDeg,
  normalizeDeltaLonDeg,
  radToDeg,
} from './geo'
import type { DerivedMetrics, DetectorArchitecture, DetectorConfiguration, GeoPoint, SatelliteParameters, SatelliteState } from './types'

interface SecularElements {
  semiMajorAxisKm: number
  periodSeconds: number
  meanMotionRadS: number
  correctedMeanMotionRadS: number
  raanRateRadS: number
  argumentRateRadS: number
}

interface RepeatCycleEstimate {
  seconds: number
  days: number
  orbits: number
  source: string
}

const DEFAULT_EPOCH = new Date(DEFAULT_EPOCH_ISO)
const revisitCache = new Map<string, number | null>()

const DEFAULT_DETECTOR: DetectorConfiguration = {
  architecture: 'stitched-linear-array',
  moduleCount: 1,
  pixelsPerModule: 6000,
  alongTrackPixels: 1,
  tdiStages: 1,
  moduleGapPixels: 0,
  spectralBands: 1,
  bitDepth: 12,
  lineRateHz: 250,
  exposureTimeMs: 3,
  quantumEfficiency: 0.75,
}

export function gmstFromDate(date: Date) {
  const julianDate = date.getTime() / 86400000 + 2440587.5
  const centuries = (julianDate - 2451545.0) / 36525
  const degrees =
    280.46061837 +
    360.98564736629 * (julianDate - 2451545.0) +
    0.000387933 * centuries ** 2 -
    centuries ** 3 / 38710000
  return degToRad(normalizeAngleDeg(degrees))
}

export const DEFAULT_STARTING_RAAN_DEG = radToDeg(gmstFromDate(DEFAULT_EPOCH))

export function isGeostationaryLike(params: SatelliteParameters) {
  return params.orbitHeightKm > 30000 && params.inclinationDeg < 3
}

export function horizonLimitedSwathKm(orbitHeightKm: number) {
  const horizonGroundRangeKm = EARTH_MEAN_RADIUS_KM * Math.acos(EARTH_MEAN_RADIUS_KM / (EARTH_MEAN_RADIUS_KM + orbitHeightKm))
  return horizonGroundRangeKm * 2
}

function detectorForParams(params: SatelliteParameters) {
  return params.detector ?? DEFAULT_DETECTOR
}

function positiveInteger(value: number, minimum = 1) {
  return Math.max(minimum, Math.round(Number.isFinite(value) ? value : minimum))
}

function gsdMetersForParams(params: SatelliteParameters) {
  return (params.orbitHeightKm * 1000 * (params.pixelPitchMicrometers * 1e-6)) / Math.max(1e-9, params.focalLengthMm * 1e-3)
}

function detectorModuleCount(detector: DetectorConfiguration) {
  return detector.architecture === 'single-line' ? 1 : positiveInteger(detector.moduleCount)
}

function detectorCrossTrackPixels(detector: DetectorConfiguration) {
  return detectorModuleCount(detector) * positiveInteger(detector.pixelsPerModule)
}

function detectorGapPixels(detector: DetectorConfiguration) {
  return detectorModuleCount(detector) > 1 ? Math.max(0, detector.moduleGapPixels) * (detectorModuleCount(detector) - 1) : 0
}

function detectorTotalCrossTrackSlots(detector: DetectorConfiguration) {
  return detectorCrossTrackPixels(detector) + detectorGapPixels(detector)
}

function detectorDescription(architecture: DetectorArchitecture) {
  switch (architecture) {
    case 'single-line':
      return 'Single linear detector row / scanning line model'
    case 'stitched-linear-array':
      return 'Stitched cross-track linear CCD array, typical of modern pushbroom mappers'
    case 'matrix-frame':
      return '2D frame or matrix focal plane; useful for framing/GEO imagers but less common for wide-swath LEO mapping'
    case 'tdi-linear-array':
      return 'TDI linear array: multiple rows integrate the same ground sample for higher signal-to-noise'
    default:
      return 'Detector model'
  }
}

function detectorSwathWidthKm(params: SatelliteParameters, gsdMeters = gsdMetersForParams(params)) {
  return Math.max(0.001, detectorTotalCrossTrackSlots(detectorForParams(params)) * gsdMeters / 1000)
}

export function effectiveSwathWidthKm(params: SatelliteParameters) {
  return Math.max(1, Math.min(params.swathWidthKm, detectorSwathWidthKm(params), horizonLimitedSwathKm(params.orbitHeightKm) * 0.995))
}

function estimateRepeatCycle(
  params: SatelliteParameters,
  elements: SecularElements,
  groundTrackShiftDegPerOrbit: number,
  swathAngularWidthDeg: number,
  swathCoverageCycleSeconds: number,
): RepeatCycleEstimate {
  if (params.repeatCycleDays && params.repeatCycleDays > 0) {
    const seconds = params.repeatCycleDays * SECONDS_PER_DAY
    return {
      seconds,
      days: params.repeatCycleDays,
      orbits: params.repeatCycleOrbits ?? seconds / elements.periodSeconds,
      source: params.repeatCycleSource ?? 'preset ground-track repeat cycle',
    }
  }

  if (isGeostationaryLike(params)) {
    return {
      seconds: elements.periodSeconds,
      days: elements.periodSeconds / SECONDS_PER_DAY,
      orbits: 1,
      source: 'geostationary continuous view / one geosynchronous repeat',
    }
  }

  const toleranceDeg = clamp(swathAngularWidthDeg * 0.25, 0.05, 0.75)
  let bestOrbits = 1
  let bestResidualDeg = 180
  const maxSearchOrbits = 5000

  for (let orbit = 1; orbit <= maxSearchOrbits; orbit += 1) {
    const residualDeg = Math.abs(normalizeDeltaLonDeg(groundTrackShiftDegPerOrbit * orbit))
    if (residualDeg < bestResidualDeg) {
      bestResidualDeg = residualDeg
      bestOrbits = orbit
    }
    if (residualDeg <= toleranceDeg && orbit > 2) {
      const seconds = orbit * elements.periodSeconds
      return {
        seconds,
        days: seconds / SECONDS_PER_DAY,
        orbits: orbit,
        source: 'estimated ground-track repeat cycle',
      }
    }
  }

  if (bestResidualDeg <= Math.max(1, swathAngularWidthDeg)) {
    const seconds = bestOrbits * elements.periodSeconds
    return {
      seconds,
      days: seconds / SECONDS_PER_DAY,
      orbits: bestOrbits,
      source: 'best-fit ground-track repeat cycle',
    }
  }

  return {
    seconds: Math.max(elements.periodSeconds, swathCoverageCycleSeconds),
    days: Math.max(elements.periodSeconds, swathCoverageCycleSeconds) / SECONDS_PER_DAY,
    orbits: Math.max(elements.periodSeconds, swathCoverageCycleSeconds) / elements.periodSeconds,
    source: 'swath coverage-cycle estimate',
  }
}

function computeSecularElements(params: SatelliteParameters): SecularElements {
  const semiMajorAxisKm = WGS84_EQUATORIAL_RADIUS_KM + params.orbitHeightKm
  const eccentricity = clamp(params.eccentricity, 0, 0.2)
  const inclinationRad = degToRad(params.inclinationDeg)
  const p = semiMajorAxisKm * (1 - eccentricity ** 2)
  const meanMotionRadS = Math.sqrt(EARTH_GRAVITATIONAL_PARAMETER_KM3_S2 / semiMajorAxisKm ** 3)
  const j2Scale = EARTH_J2 * (WGS84_EQUATORIAL_RADIUS_KM / p) ** 2 * meanMotionRadS
  const cosI = Math.cos(inclinationRad)
  const raanRateRadS = -1.5 * j2Scale * cosI
  const argumentRateRadS = 0.75 * j2Scale * (5 * cosI ** 2 - 1)
  const correctedMeanMotionRadS =
    meanMotionRadS + 0.75 * j2Scale * Math.sqrt(1 - eccentricity ** 2) * (3 * cosI ** 2 - 1)

  return {
    semiMajorAxisKm,
    periodSeconds: (2 * Math.PI) / meanMotionRadS,
    meanMotionRadS,
    correctedMeanMotionRadS,
    raanRateRadS,
    argumentRateRadS,
  }
}

function solveKepler(meanAnomalyRad: number, eccentricity: number) {
  let eccentricAnomaly = meanAnomalyRad
  for (let i = 0; i < 8; i += 1) {
    const f = eccentricAnomaly - eccentricity * Math.sin(eccentricAnomaly) - meanAnomalyRad
    const fp = 1 - eccentricity * Math.cos(eccentricAnomaly)
    eccentricAnomaly -= f / fp
  }
  return eccentricAnomaly
}

interface RawPropagation {
  lat: number
  lon: number
  heightKm: number
  eciKm: [number, number, number]
  ecefKm: [number, number, number]
  radiusKm: number
}

function propagateRaw(params: SatelliteParameters, elapsedSeconds: number): RawPropagation {
  const elements = computeSecularElements(params)
  const eccentricity = clamp(params.eccentricity, 0, 0.2)
  const inclination = degToRad(params.inclinationDeg)
  const raan = degToRad(params.raanDeg) + elements.raanRateRadS * elapsedSeconds
  const argumentOfPerigee = degToRad(params.argumentOfPerigeeDeg) + elements.argumentRateRadS * elapsedSeconds
  const meanAnomaly = degToRad(params.meanAnomalyDeg) + elements.correctedMeanMotionRadS * elapsedSeconds
  const normalizedMeanAnomaly = ((meanAnomaly % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
  const eccentricAnomaly = solveKepler(normalizedMeanAnomaly, eccentricity)

  const cosE = Math.cos(eccentricAnomaly)
  const sinE = Math.sin(eccentricAnomaly)
  const radiusKm = elements.semiMajorAxisKm * (1 - eccentricity * cosE)
  const trueAnomaly = Math.atan2(
    Math.sqrt(1 - eccentricity ** 2) * sinE,
    cosE - eccentricity,
  )

  const argumentOfLatitude = argumentOfPerigee + trueAnomaly
  const cosRaan = Math.cos(raan)
  const sinRaan = Math.sin(raan)
  const cosI = Math.cos(inclination)
  const sinI = Math.sin(inclination)
  const cosU = Math.cos(argumentOfLatitude)
  const sinU = Math.sin(argumentOfLatitude)

  const xEci = radiusKm * (cosRaan * cosU - sinRaan * sinU * cosI)
  const yEci = radiusKm * (sinRaan * cosU + cosRaan * sinU * cosI)
  const zEci = radiusKm * (sinU * sinI)

  const theta = gmstFromDate(DEFAULT_EPOCH) + EARTH_ROTATION_RATE_RAD_S * elapsedSeconds
  const cosTheta = Math.cos(theta)
  const sinTheta = Math.sin(theta)
  const xEcef = cosTheta * xEci + sinTheta * yEci
  const yEcef = -sinTheta * xEci + cosTheta * yEci
  const zEcef = zEci
  const geodetic = ecefToGeodetic(xEcef, yEcef, zEcef)

  return {
    ...geodetic,
    eciKm: [xEci, yEci, zEci],
    ecefKm: [xEcef, yEcef, zEcef],
    radiusKm,
  }
}

export function propagateSatellite(params: SatelliteParameters, elapsedSeconds: number): SatelliteState {
  const raw = propagateRaw(params, elapsedSeconds)
  const future = propagateRaw(params, elapsedSeconds + 1)
  const point = { lat: raw.lat, lon: raw.lon }
  const futurePoint = { lat: future.lat, lon: future.lon }
  const groundSpeedKmS = haversineDistanceKm(point, futurePoint)
  const velocityKmS = Math.sqrt(
    EARTH_GRAVITATIONAL_PARAMETER_KM3_S2 * (2 / raw.radiusKm - 1 / computeSecularElements(params).semiMajorAxisKm),
  )

  return {
    elapsedSeconds,
    lat: raw.lat,
    lon: raw.lon,
    heightKm: raw.heightKm,
    ecefKm: raw.ecefKm,
    eciKm: raw.eciKm,
    velocityKmS,
    groundSpeedKmS,
    headingDeg: groundSpeedKmS > 0.001 ? initialBearingDeg(point, futurePoint) : 0,
  }
}

export function deriveMetrics(params: SatelliteParameters): DerivedMetrics {
  const elements = computeSecularElements(params)
  const detector = detectorForParams(params)
  const crossTrackPixels = detectorCrossTrackPixels(detector)
  const gapPixels = detectorGapPixels(detector)
  const totalCrossTrackSlots = detectorTotalCrossTrackSlots(detector)
  const gsdMeters = gsdMetersForParams(params)
  const detectorSwathKm = detectorSwathWidthKm(params, gsdMeters)
  const effectiveSwathKm = effectiveSwathWidthKm(params)
  const ifovMicroradians = (params.pixelPitchMicrometers * 1e-6 / Math.max(1e-9, params.focalLengthMm * 1e-3)) * 1e6
  const sensorFovDeg = radToDeg(2 * Math.atan((effectiveSwathKm * 1000) / 2 / (params.orbitHeightKm * 1000)))
  const detectorActiveSwathWidthKm = crossTrackPixels * gsdMeters / 1000
  const detectorFillFactor = crossTrackPixels / Math.max(1, totalCrossTrackSlots)
  const alongTrackPixels = detector.architecture === 'matrix-frame'
    ? positiveInteger(detector.alongTrackPixels)
    : Math.max(1, detector.architecture === 'tdi-linear-array' ? positiveInteger(detector.tdiStages) : positiveInteger(detector.alongTrackPixels))
  const frameAlongTrackKm = alongTrackPixels * gsdMeters / 1000
  const lineRateHz = Math.max(0.001, detector.lineRateHz)
  const detectorTotalPixels = detector.architecture === 'matrix-frame'
    ? crossTrackPixels * positiveInteger(detector.alongTrackPixels)
    : crossTrackPixels * Math.max(1, detector.architecture === 'tdi-linear-array' ? positiveInteger(detector.tdiStages) : positiveInteger(detector.alongTrackPixels))
  const dataRateMbps = detector.architecture === 'matrix-frame'
    ? (crossTrackPixels * positiveInteger(detector.alongTrackPixels) * positiveInteger(detector.spectralBands) * positiveInteger(detector.bitDepth) * lineRateHz) / 1_000_000
    : (crossTrackPixels * positiveInteger(detector.spectralBands) * positiveInteger(detector.bitDepth) * lineRateHz) / 1_000_000
  const exposureMs = Math.max(0.001, detector.exposureTimeMs)
  const effectiveExposureMs = detector.architecture === 'tdi-linear-array'
    ? exposureMs * Math.max(1, detector.tdiStages)
    : exposureMs
  const snrProxy = 100 * Math.sqrt(Math.max(0.01, detector.quantumEfficiency) * Math.max(0.001, effectiveExposureMs))
  const orbitsPerDay = SECONDS_PER_DAY / elements.periodSeconds
  const groundTrackShiftDegPerOrbit = normalizeDeltaLonDeg(
    radToDeg((elements.raanRateRadS - EARTH_ROTATION_RATE_RAD_S) * elements.periodSeconds),
  )
  const swathAngularWidthDeg = radToDeg(effectiveSwathKm / EARTH_MEAN_RADIUS_KM)
  const maxOrbitLatitudeDeg = params.inclinationDeg <= 90 ? params.inclinationDeg : 180 - params.inclinationDeg
  const accessibleLatitudeDeg = clamp(maxOrbitLatitudeDeg + swathAngularWidthDeg / 2, 0, 90)
  const estimatedCoverageCycleSeconds = isGeostationaryLike(params)
    ? 0
    : (360 / Math.max(0.01, swathAngularWidthDeg * orbitsPerDay)) * SECONDS_PER_DAY
  const repeatCycle = estimateRepeatCycle(
    params,
    elements,
    groundTrackShiftDegPerOrbit,
    swathAngularWidthDeg,
    estimatedCoverageCycleSeconds,
  )

  return {
    semiMajorAxisKm: elements.semiMajorAxisKm,
    effectiveSwathWidthKm: effectiveSwathKm,
    horizonLimitedSwathKm: horizonLimitedSwathKm(params.orbitHeightKm),
    gsdMeters,
    ifovMicroradians,
    sensorFovDeg,
    detectorArchitecture: detector.architecture,
    detectorDescription: detectorDescription(detector.architecture),
    detectorCrossTrackPixels: crossTrackPixels,
    detectorAlongTrackPixels: alongTrackPixels,
    detectorTotalPixels,
    detectorSwathWidthKm: detectorSwathKm,
    detectorActiveSwathWidthKm,
    detectorFillFactor,
    moduleGapWidthMeters: gapPixels > 0 ? detector.moduleGapPixels * gsdMeters : 0,
    frameAlongTrackKm,
    effectiveExposureMs,
    dataRateMbps,
    snrProxy,
    orbitalPeriodSeconds: elements.periodSeconds,
    orbitsPerDay,
    raanDriftDegPerDay: radToDeg(elements.raanRateRadS) * SECONDS_PER_DAY,
    argumentDriftDegPerDay: radToDeg(elements.argumentRateRadS) * SECONDS_PER_DAY,
    meanMotionDegPerDay: radToDeg(elements.correctedMeanMotionRadS) * SECONDS_PER_DAY,
    groundTrackShiftDegPerOrbit,
    swathAngularWidthDeg,
    accessibleLatitudeDeg,
    estimatedCoverageCycleSeconds,
    estimatedStartPointRevisitSeconds: estimateStartPointRevisitSeconds(params),
    repeatCycleSeconds: repeatCycle.seconds,
    repeatCycleDays: repeatCycle.days,
    repeatCycleOrbits: repeatCycle.orbits,
    repeatCycleSource: repeatCycle.source,
  }
}

function revisitCacheKey(params: SatelliteParameters) {
  return [
    params.orbitHeightKm,
    params.inclinationDeg,
    params.swathWidthKm,
    detectorTotalCrossTrackSlots(detectorForParams(params)),
    params.eccentricity,
    params.raanDeg,
    params.argumentOfPerigeeDeg,
    params.meanAnomalyDeg,
  ].map((value) => Number(value).toFixed(4)).join('|')
}

export function isPointCoveredByNadirSegment(
  point: GeoPoint,
  start: GeoPoint,
  end: GeoPoint,
  params: SatelliteParameters,
) {
  const halfSwathKm = effectiveSwathWidthKm(params) / 2
  if (isGeostationaryLike(params) || haversineDistanceKm(start, end) < 0.25) {
    return haversineDistanceKm(point, end) <= halfSwathKm
  }
  return crossTrackDistanceToSegmentKm(point, start, end) <= halfSwathKm
}

export function estimateStartPointRevisitSeconds(params: SatelliteParameters, target: GeoPoint = { lat: 0, lon: 0 }) {
  const key = `${revisitCacheKey(params)}|${target.lat}|${target.lon}`
  const cached = revisitCache.get(key)
  if (cached !== undefined) return cached

  const start = propagateSatellite(params, 0)
  const startPoint = { lat: start.lat, lon: start.lon }
  if (isGeostationaryLike(params) && isPointCoveredByNadirSegment(target, startPoint, startPoint, params)) {
    revisitCache.set(key, 0)
    return 0
  }

  const stepSeconds = clamp(effectiveSwathWidthKm(params) / 12, 5, 45)
  const maxSeconds = SECONDS_PER_DAY * 45
  let previous = startPoint
  let wasCovered = isPointCoveredByNadirSegment(target, previous, previous, params)
  let hasLeftInitialPass = !wasCovered

  for (let elapsed = stepSeconds; elapsed <= maxSeconds; elapsed += stepSeconds) {
    const currentState = propagateSatellite(params, elapsed)
    const current = { lat: currentState.lat, lon: currentState.lon }
    const covered = isPointCoveredByNadirSegment(target, previous, current, params)

    if (!covered) hasLeftInitialPass = true
    if (covered && hasLeftInitialPass) {
      revisitCache.set(key, elapsed)
      return elapsed
    }

    wasCovered = covered
    previous = current
  }

  if (wasCovered) {
    revisitCache.set(key, 0)
    return 0
  }

  revisitCache.set(key, null)
  return null
}

export function buildOrbitPath(params: SatelliteParameters, elapsedSeconds: number, samples = 240) {
  const period = computeSecularElements(params).periodSeconds
  const start = elapsedSeconds - period * 0.15
  const end = elapsedSeconds + period * 1.1
  const states: SatelliteState[] = []

  for (let i = 0; i < samples; i += 1) {
    const fraction = i / Math.max(1, samples - 1)
    states.push(propagateSatellite(params, start + (end - start) * fraction))
  }

  return states
}
