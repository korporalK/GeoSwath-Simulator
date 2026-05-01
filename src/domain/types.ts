export type OrbitRegime = 'LEO' | 'MEO' | 'GEO' | 'GSO'

export type DetectorArchitecture = 'single-line' | 'stitched-linear-array' | 'matrix-frame' | 'tdi-linear-array'

export interface DetectorConfiguration {
  architecture: DetectorArchitecture
  moduleCount: number
  pixelsPerModule: number
  alongTrackPixels: number
  tdiStages: number
  moduleGapPixels: number
  spectralBands: number
  bitDepth: number
  lineRateHz: number
  exposureTimeMs: number
  quantumEfficiency: number
}

export interface GeoPoint {
  lat: number
  lon: number
}

export interface SatelliteParameters {
  presetId: string
  name: string
  regime: OrbitRegime
  orbitHeightKm: number
  inclinationDeg: number
  swathWidthKm: number
  focalLengthMm: number
  pixelPitchMicrometers: number
  detector: DetectorConfiguration
  eccentricity: number
  raanDeg: number
  argumentOfPerigeeDeg: number
  meanAnomalyDeg: number
  coverageResolutionDeg: number
  repeatCycleDays?: number
  repeatCycleOrbits?: number
  repeatCycleSource?: string
}

export interface SatellitePreset extends SatelliteParameters {
  agency: string
  sensor: string
  nominalGsdMeters: number
  description: string
}

export interface SatelliteState {
  elapsedSeconds: number
  lat: number
  lon: number
  heightKm: number
  ecefKm: [number, number, number]
  eciKm: [number, number, number]
  velocityKmS: number
  groundSpeedKmS: number
  headingDeg: number
}

export interface DerivedMetrics {
  semiMajorAxisKm: number
  effectiveSwathWidthKm: number
  horizonLimitedSwathKm: number
  gsdMeters: number
  ifovMicroradians: number
  sensorFovDeg: number
  detectorArchitecture: DetectorArchitecture
  detectorDescription: string
  detectorCrossTrackPixels: number
  detectorAlongTrackPixels: number
  detectorTotalPixels: number
  detectorSwathWidthKm: number
  detectorActiveSwathWidthKm: number
  detectorFillFactor: number
  moduleGapWidthMeters: number
  frameAlongTrackKm: number
  effectiveExposureMs: number
  dataRateMbps: number
  snrProxy: number
  orbitalPeriodSeconds: number
  orbitsPerDay: number
  raanDriftDegPerDay: number
  argumentDriftDegPerDay: number
  meanMotionDegPerDay: number
  groundTrackShiftDegPerOrbit: number
  swathAngularWidthDeg: number
  accessibleLatitudeDeg: number
  estimatedCoverageCycleSeconds: number | null
  estimatedStartPointRevisitSeconds: number | null
  repeatCycleSeconds: number
  repeatCycleDays: number
  repeatCycleOrbits: number
  repeatCycleSource: string
}

export interface CoverageStrip {
  id: number
  cycle: number
  polygon: GeoPoint[]
  segments?: GeoPoint[][]
}

export type SimulationStatus = 'idle' | 'running' | 'paused' | 'complete'

export interface SimulationSnapshot {
  version: number
  status: SimulationStatus
  simTimeSeconds: number
  speedMultiplier: number
  satellite: SatelliteState
  metrics: DerivedMetrics
  orbitPath: SatelliteState[]
  groundTrack: GeoPoint[]
  liveFootprint: GeoPoint[]
  liveFootprintSegments: GeoPoint[][]
  coverageStrips: CoverageStrip[]
  coveragePercent: number
  uniqueCoveragePercent: number
  repeatCyclePercent: number
  coverageCycle: number
  completedCycles: number
  observedStartPointRevisitSeconds: number | null
  effectiveSpeedLimited: boolean
}
