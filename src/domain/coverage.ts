import { COVERAGE_COMPLETION_THRESHOLD, EARTH_MEAN_RADIUS_KM } from './constants'
import {
  clamp,
  degToRad,
  destinationPoint,
  geodesicCircle,
  haversineDistanceKm,
  initialBearingDeg,
  interpolateGreatCircle,
  normalizeLonDeg,
  radToDeg,
} from './geo'
import { deriveMetrics, effectiveSwathWidthKm, isGeostationaryLike, propagateSatellite } from './orbit'
import type { CoverageStrip, GeoPoint, SatelliteParameters, SatelliteState } from './types'

export const COVERAGE_COLORS = ['#ff8c00', '#ff2d95', '#a3ff12']

function swathRadiusKm(params: SatelliteParameters) {
  return effectiveSwathWidthKm(params) / 2
}

function pointFromState(state: SatelliteState): GeoPoint {
  return { lat: state.lat, lon: state.lon }
}

function buildSwathCorridor(start: GeoPoint, end: GeoPoint, halfSwathKm: number, fallbackHeadingDeg: number) {
  const distanceKm = haversineDistanceKm(start, end)
  const headingDeg = distanceKm > 0.5 ? initialBearingDeg(start, end) : fallbackHeadingDeg
  return buildOffsetCorridor(start, end, -halfSwathKm, halfSwathKm, headingDeg)
}

function offsetPoint(point: GeoPoint, headingDeg: number, offsetKm: number) {
  if (Math.abs(offsetKm) < 1e-6) return point
  return destinationPoint(point, offsetKm < 0 ? headingDeg - 90 : headingDeg + 90, Math.abs(offsetKm))
}

function buildOffsetCorridor(start: GeoPoint, end: GeoPoint, leftOffsetKm: number, rightOffsetKm: number, headingDeg: number) {
  return [
    offsetPoint(start, headingDeg, leftOffsetKm),
    offsetPoint(end, headingDeg, leftOffsetKm),
    offsetPoint(end, headingDeg, rightOffsetKm),
    offsetPoint(start, headingDeg, rightOffsetKm),
  ]
}

function detectorModuleRanges(params: SatelliteParameters, fullSwathKm: number) {
  const detector = params.detector
  if (!detector || detector.architecture === 'single-line') return []

  const moduleCount = Math.max(1, Math.round(detector.moduleCount))
  const modulePixels = Math.max(1, Math.round(detector.pixelsPerModule))
  const gapPixels = Math.max(0, detector.moduleGapPixels)
  if (moduleCount <= 1 || gapPixels <= 0) return []

  const totalSlots = moduleCount * modulePixels + (moduleCount - 1) * gapPixels
  const ranges: Array<[number, number]> = []
  let cursorKm = -fullSwathKm / 2

  for (let moduleIndex = 0; moduleIndex < moduleCount; moduleIndex += 1) {
    const moduleWidthKm = fullSwathKm * (modulePixels / totalSlots)
    ranges.push([cursorKm, cursorKm + moduleWidthKm])
    cursorKm += moduleWidthKm
    if (moduleIndex < moduleCount - 1) cursorKm += fullSwathKm * (gapPixels / totalSlots)
  }

  return ranges
}

function buildDetectorSegmentCorridors(start: GeoPoint, end: GeoPoint, params: SatelliteParameters, fallbackHeadingDeg: number) {
  const fullSwathKm = effectiveSwathWidthKm(params)
  const distanceKm = haversineDistanceKm(start, end)
  const headingDeg = distanceKm > 0.5 ? initialBearingDeg(start, end) : fallbackHeadingDeg
  return detectorModuleRanges(params, fullSwathKm).map(([left, right]) => buildOffsetCorridor(start, end, left, right, headingDeg))
}

export function makeInstantFootprint(state: SatelliteState, params: SatelliteParameters) {
  const center = pointFromState(state)
  const halfSwathKm = swathRadiusKm(params)
  if (isGeostationaryLike(params)) return geodesicCircle(center, halfSwathKm, 128)

  const metrics = deriveMetrics(params)
  const alongTrackKm = metrics.detectorArchitecture === 'matrix-frame'
    ? clamp(metrics.frameAlongTrackKm, 5, Math.max(80, metrics.effectiveSwathWidthKm))
    : clamp(Math.max(metrics.frameAlongTrackKm, effectiveSwathWidthKm(params) * 0.04), 5, 80)
  const start = destinationPoint(center, state.headingDeg + 180, alongTrackKm / 2)
  const end = destinationPoint(center, state.headingDeg, alongTrackKm / 2)
  return buildSwathCorridor(start, end, halfSwathKm, state.headingDeg)
}

export function makeInstantFootprintSegments(state: SatelliteState, params: SatelliteParameters) {
  if (isGeostationaryLike(params)) return []
  const center = pointFromState(state)
  const metrics = deriveMetrics(params)
  const alongTrackKm = metrics.detectorArchitecture === 'matrix-frame'
    ? clamp(metrics.frameAlongTrackKm, 5, Math.max(80, metrics.effectiveSwathWidthKm))
    : clamp(Math.max(metrics.frameAlongTrackKm, effectiveSwathWidthKm(params) * 0.04), 5, 80)
  const start = destinationPoint(center, state.headingDeg + 180, alongTrackKm / 2)
  const end = destinationPoint(center, state.headingDeg, alongTrackKm / 2)
  return buildDetectorSegmentCorridors(start, end, params, state.headingDeg)
}

export function makeCoverageStrip(
  previous: SatelliteState,
  current: SatelliteState,
  params: SatelliteParameters,
  cycle: number,
  id: number,
): CoverageStrip {
  const start = pointFromState(previous)
  const end = pointFromState(current)
  const halfSwathKm = swathRadiusKm(params)

  return {
    id,
    cycle,
    polygon: isGeostationaryLike(params)
      ? geodesicCircle(end, halfSwathKm, 128)
      : buildSwathCorridor(start, end, halfSwathKm, current.headingDeg),
    segments: isGeostationaryLike(params) ? undefined : buildDetectorSegmentCorridors(start, end, params, current.headingDeg),
  }
}

export class CoverageTracker {
  readonly resolutionDeg: number
  readonly columns: number
  readonly rows: number
  readonly totalTargetCells: number
  private readonly params: SatelliteParameters
  private readonly targetMask: Uint8Array
  private coveredMask: Uint8Array
  private coveredCells = 0

  constructor(params: SatelliteParameters) {
    this.params = params
    this.resolutionDeg = clamp(params.coverageResolutionDeg, 0.5, 4)
    this.columns = Math.round(360 / this.resolutionDeg)
    this.rows = Math.round(180 / this.resolutionDeg)
    this.targetMask = new Uint8Array(this.rows * this.columns)
    this.coveredMask = new Uint8Array(this.rows * this.columns)
    this.totalTargetCells = this.buildTargetMask()
  }

  resetCycle() {
    this.coveredMask = new Uint8Array(this.rows * this.columns)
    this.coveredCells = 0
  }

  markSegment(previous: SatelliteState, current: SatelliteState) {
    const start = pointFromState(previous)
    const end = pointFromState(current)
    const halfSwathKm = swathRadiusKm(this.params)
    const segmentDistanceKm = haversineDistanceKm(start, end)

    if (isGeostationaryLike(this.params) || segmentDistanceKm < 0.25) {
      this.markCap(end, halfSwathKm)
      return
    }

    const spacingKm = clamp(halfSwathKm * 0.6, this.resolutionDeg * 45, 220)
    const samples = Math.max(1, Math.ceil(segmentDistanceKm / spacingKm))
    for (let i = 0; i <= samples; i += 1) {
      this.markCap(interpolateGreatCircle(start, end, i / samples), halfSwathKm)
    }
  }

  get percent() {
    if (this.totalTargetCells === 0) return 100
    return (this.coveredCells / this.totalTargetCells) * 100
  }

  get isComplete() {
    return this.percent >= COVERAGE_COMPLETION_THRESHOLD
  }

  private buildTargetMask() {
    const metrics = deriveMetrics(this.params)

    if (this.params.orbitHeightKm > 30000) {
      const samples = this.params.regime === 'GSO' ? 192 : 32
      const stepSeconds = metrics.orbitalPeriodSeconds / samples
      for (let i = 0; i < samples; i += 1) {
        const state = propagateSatellite(this.params, i * stepSeconds)
        this.markMaskCap(this.targetMask, pointFromState(state), swathRadiusKm(this.params))
      }
    } else {
      for (let row = 0; row < this.rows; row += 1) {
        const lat = this.rowLatitude(row)
        if (Math.abs(lat) > metrics.accessibleLatitudeDeg) continue
        for (let column = 0; column < this.columns; column += 1) {
          this.targetMask[this.index(row, column)] = 1
        }
      }
    }

    return this.targetMask.reduce((sum, value) => sum + value, 0)
  }

  private markMaskCap(mask: Uint8Array, center: GeoPoint, radiusKm: number) {
    this.visitCapCells(center, radiusKm, (row, column, cell) => {
      if (haversineDistanceKm(center, cell) <= radiusKm) mask[this.index(row, column)] = 1
    })
  }

  private markCap(center: GeoPoint, radiusKm: number) {
    this.visitCapCells(center, radiusKm, (row, column, cell) => {
      const index = this.index(row, column)
      if (!this.targetMask[index] || this.coveredMask[index]) return
      if (haversineDistanceKm(center, cell) <= radiusKm) {
        this.coveredMask[index] = 1
        this.coveredCells += 1
      }
    })
  }

  private visitCapCells(center: GeoPoint, radiusKm: number, visit: (row: number, column: number, cell: GeoPoint) => void) {
    const radiusDeg = radToDeg(radiusKm / EARTH_MEAN_RADIUS_KM) + this.resolutionDeg
    const minRow = clamp(Math.floor((center.lat - radiusDeg + 90) / this.resolutionDeg), 0, this.rows - 1)
    const maxRow = clamp(Math.floor((center.lat + radiusDeg + 90) / this.resolutionDeg), 0, this.rows - 1)

    for (let row = minRow; row <= maxRow; row += 1) {
      const lat = this.rowLatitude(row)
      const cosLat = Math.max(0.04, Math.abs(Math.cos(degToRad(lat))))
      const lonSpanDeg = Math.min(180, radiusDeg / cosLat + this.resolutionDeg)
      const startColumn = Math.floor((center.lon - lonSpanDeg + 180) / this.resolutionDeg)
      const endColumn = Math.floor((center.lon + lonSpanDeg + 180) / this.resolutionDeg)

      for (let unwrappedColumn = startColumn; unwrappedColumn <= endColumn; unwrappedColumn += 1) {
        const column = ((unwrappedColumn % this.columns) + this.columns) % this.columns
        const lon = normalizeLonDeg(-180 + (unwrappedColumn + 0.5) * this.resolutionDeg)
        visit(row, column, { lat, lon })
      }
    }
  }

  private rowLatitude(row: number) {
    return -90 + (row + 0.5) * this.resolutionDeg
  }

  private index(row: number, column: number) {
    return row * this.columns + column
  }
}
