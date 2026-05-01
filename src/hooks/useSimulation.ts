import { useCallback, useEffect, useRef, useState } from 'react'
import { DEFAULT_EPOCH_ISO, MAX_COVERAGE_CYCLES } from '../domain/constants'
import { CoverageTracker, makeCoverageStrip, makeInstantFootprint, makeInstantFootprintSegments } from '../domain/coverage'
import { clamp } from '../domain/geo'
import { buildOrbitPath, deriveMetrics, effectiveSwathWidthKm, isPointCoveredByNadirSegment, propagateSatellite } from '../domain/orbit'
import type { CoverageStrip, GeoPoint, SatelliteParameters, SatelliteState, SimulationSnapshot, SimulationStatus } from '../domain/types'

interface EngineState {
  params: SatelliteParameters
  simTimeSeconds: number
  current: SatelliteState
  tracker: CoverageTracker
  coverageCycle: number
  completedCycles: number
  strips: CoverageStrip[]
  groundTrack: GeoPoint[]
  observedStartPointRevisitSeconds: number | null
  targetPoint: GeoPoint
  targetReadyForRevisit: boolean
  nextStripId: number
  segmentSeconds: number
  repeatCycleSeconds: number
  version: number
  effectiveSpeedLimited: boolean
}

const DEFAULT_SPEED = 25000
const MAX_SPEED_MULTIPLIER = 100000
const MAX_SUBSTEPS_PER_FRAME = 90
const MAX_GROUND_TRACK_POINTS = 1600

function pointFromState(state: SatelliteState): GeoPoint {
  return { lat: state.lat, lon: state.lon }
}

function chooseSegmentSeconds(params: SatelliteParameters) {
  if (params.orbitHeightKm > 30000) return 900
  return clamp(effectiveSwathWidthKm(params) / 2.2, 30, 180)
}

function repeatCycleIndex(simTimeSeconds: number, repeatCycleSeconds: number) {
  if (repeatCycleSeconds <= 0) return 0
  return Math.min(MAX_COVERAGE_CYCLES - 1, Math.floor(simTimeSeconds / repeatCycleSeconds))
}

function completedRepeatCycles(simTimeSeconds: number, repeatCycleSeconds: number) {
  if (repeatCycleSeconds <= 0) return 0
  return Math.min(MAX_COVERAGE_CYCLES, Math.floor(simTimeSeconds / repeatCycleSeconds))
}

function repeatCycleProgressPercent(simTimeSeconds: number, repeatCycleSeconds: number) {
  if (repeatCycleSeconds <= 0) return 100
  const totalSeconds = repeatCycleSeconds * MAX_COVERAGE_CYCLES
  if (simTimeSeconds >= totalSeconds) return 100
  return ((simTimeSeconds % repeatCycleSeconds) / repeatCycleSeconds) * 100
}

function createInitialSnapshot(params: SatelliteParameters, speedMultiplier: number): SimulationSnapshot {
  const satellite = propagateSatellite(params, 0)
  const metrics = deriveMetrics(params)
  return {
    version: 0,
    status: 'idle',
    simTimeSeconds: 0,
    speedMultiplier,
    satellite,
    metrics,
    orbitPath: buildOrbitPath(params, 0),
    groundTrack: [pointFromState(satellite)],
    liveFootprint: makeInstantFootprint(satellite, params),
    liveFootprintSegments: makeInstantFootprintSegments(satellite, params),
    coverageStrips: [],
    coveragePercent: 0,
    uniqueCoveragePercent: 0,
    repeatCyclePercent: 0,
    coverageCycle: 0,
    completedCycles: 0,
    observedStartPointRevisitSeconds: null,
    effectiveSpeedLimited: false,
  }
}

function buildSnapshot(engine: EngineState, status: SimulationStatus, speedMultiplier: number): SimulationSnapshot {
  const metrics = deriveMetrics(engine.params)
  const repeatPercent = repeatCycleProgressPercent(engine.simTimeSeconds, engine.repeatCycleSeconds)

  return {
    version: engine.version,
    status,
    simTimeSeconds: engine.simTimeSeconds,
    speedMultiplier,
    satellite: engine.current,
    metrics,
    orbitPath: buildOrbitPath(engine.params, engine.simTimeSeconds),
    groundTrack: engine.groundTrack,
    liveFootprint: makeInstantFootprint(engine.current, engine.params),
    liveFootprintSegments: makeInstantFootprintSegments(engine.current, engine.params),
    coverageStrips: engine.strips,
    coveragePercent: repeatPercent,
    uniqueCoveragePercent: engine.tracker.percent,
    repeatCyclePercent: repeatPercent,
    coverageCycle: engine.coverageCycle,
    completedCycles: engine.completedCycles,
    observedStartPointRevisitSeconds: engine.observedStartPointRevisitSeconds,
    effectiveSpeedLimited: engine.effectiveSpeedLimited,
  }
}

function createEngine(params: SatelliteParameters): EngineState {
  const current = propagateSatellite(params, 0)
  const metrics = deriveMetrics(params)
  const tracker = new CoverageTracker(params)
  tracker.markSegment(current, current)
  const targetPoint = pointFromState(current)

  return {
    params: { ...params },
    simTimeSeconds: 0,
    current,
    tracker,
    coverageCycle: 0,
    completedCycles: 0,
    strips: [],
    groundTrack: [targetPoint],
    observedStartPointRevisitSeconds: params.orbitHeightKm > 30000 ? 0 : null,
    targetPoint,
    targetReadyForRevisit: params.orbitHeightKm > 30000,
    nextStripId: 1,
    segmentSeconds: chooseSegmentSeconds(params),
    repeatCycleSeconds: metrics.repeatCycleSeconds,
    version: 1,
    effectiveSpeedLimited: false,
  }
}

function advanceEngine(engine: EngineState, stepSeconds: number) {
  const previous = engine.current
  const previousCycle = engine.coverageCycle
  const totalRunSeconds = engine.repeatCycleSeconds * MAX_COVERAGE_CYCLES
  engine.simTimeSeconds = Math.min(engine.simTimeSeconds + stepSeconds, totalRunSeconds)
  const current = propagateSatellite(engine.params, engine.simTimeSeconds)
  const currentCycle = repeatCycleIndex(engine.simTimeSeconds, engine.repeatCycleSeconds)

  if (currentCycle !== previousCycle) {
    engine.coverageCycle = currentCycle
    engine.tracker.resetCycle()
  }

  engine.completedCycles = completedRepeatCycles(engine.simTimeSeconds, engine.repeatCycleSeconds)

  const strip = makeCoverageStrip(previous, current, engine.params, currentCycle, engine.nextStripId)
  engine.nextStripId += 1
  engine.strips.push(strip)
  engine.tracker.markSegment(previous, current)

  const currentPoint = pointFromState(current)
  engine.groundTrack.push(currentPoint)
  if (engine.groundTrack.length > MAX_GROUND_TRACK_POINTS) {
    engine.groundTrack.splice(0, engine.groundTrack.length - MAX_GROUND_TRACK_POINTS)
  }

  if (engine.observedStartPointRevisitSeconds === null) {
    const covered = isPointCoveredByNadirSegment(engine.targetPoint, pointFromState(previous), currentPoint, engine.params)
    if (!covered) engine.targetReadyForRevisit = true
    if (covered && engine.targetReadyForRevisit) {
      engine.observedStartPointRevisitSeconds = engine.simTimeSeconds
    }
  }

  engine.current = current
  engine.version += 1
}

export function useSimulation(parameters: SatelliteParameters) {
  const [speedMultiplier, setSpeedMultiplierState] = useState(DEFAULT_SPEED)
  const [snapshot, setSnapshot] = useState(() => createInitialSnapshot(parameters, DEFAULT_SPEED))
  const engineRef = useRef<EngineState | null>(null)
  const animationFrameRef = useRef<number | null>(null)
  const loopRef = useRef<(frameMs: number) => void>(() => undefined)
  const lastFrameMsRef = useRef<number | null>(null)
  const lastPublishMsRef = useRef(0)
  const statusRef = useRef<SimulationStatus>('idle')
  const paramsRef = useRef(parameters)
  const speedRef = useRef(DEFAULT_SPEED)

  const cancelLoop = useCallback(() => {
    if (animationFrameRef.current !== null) {
      window.cancelAnimationFrame(animationFrameRef.current)
      animationFrameRef.current = null
    }
    lastFrameMsRef.current = null
  }, [])

  const publish = useCallback(() => {
    const engine = engineRef.current
    if (!engine) {
      setSnapshot(createInitialSnapshot(paramsRef.current, speedRef.current))
      return
    }
    setSnapshot(buildSnapshot(engine, statusRef.current, speedRef.current))
  }, [])

  const loop = useCallback((frameMs: number) => {
    const engine = engineRef.current
    if (!engine || statusRef.current !== 'running') return

    const lastFrameMs = lastFrameMsRef.current ?? frameMs
    const wallDeltaSeconds = Math.min(0.25, Math.max(0, (frameMs - lastFrameMs) / 1000))
    lastFrameMsRef.current = frameMs
    let remainingSimulationSeconds = wallDeltaSeconds * speedRef.current
    let substeps = 0
    engine.effectiveSpeedLimited = false

    while (remainingSimulationSeconds > 1e-6 && substeps < MAX_SUBSTEPS_PER_FRAME && statusRef.current === 'running') {
      const step = Math.min(remainingSimulationSeconds, engine.segmentSeconds)
      advanceEngine(engine, step)
      remainingSimulationSeconds -= step
      substeps += 1

      if (engine.completedCycles >= MAX_COVERAGE_CYCLES) {
        statusRef.current = 'complete'
        break
      }
    }

    if (remainingSimulationSeconds > 1e-6) engine.effectiveSpeedLimited = true

    if (frameMs - lastPublishMsRef.current > 180 || statusRef.current === 'complete') {
      lastPublishMsRef.current = frameMs
      publish()
    }

    if (statusRef.current === 'running') {
      animationFrameRef.current = window.requestAnimationFrame(loopRef.current)
    } else {
      cancelLoop()
      publish()
    }
  }, [cancelLoop, publish])

  useEffect(() => {
    loopRef.current = loop
  }, [loop])

  useEffect(() => {
    paramsRef.current = parameters
    if (statusRef.current === 'idle') {
      setSnapshot(createInitialSnapshot(parameters, speedRef.current))
    }
  }, [parameters])

  useEffect(() => {
    speedRef.current = speedMultiplier
    const engine = engineRef.current
    if (engine) engine.version += 1
    publish()
  }, [publish, speedMultiplier])

  useEffect(() => cancelLoop, [cancelLoop])

  const start = useCallback(() => {
    if (statusRef.current === 'running' || statusRef.current === 'paused') return
    const engine = createEngine(paramsRef.current)
    engineRef.current = engine
    statusRef.current = 'running'
    lastPublishMsRef.current = performance.now()
    publish()
    animationFrameRef.current = window.requestAnimationFrame(loopRef.current)
  }, [publish])

  const pause = useCallback(() => {
    if (statusRef.current !== 'running') return
    statusRef.current = 'paused'
    cancelLoop()
    publish()
  }, [cancelLoop, publish])

  const resume = useCallback(() => {
    if (statusRef.current !== 'paused') return
    statusRef.current = 'running'
    lastFrameMsRef.current = performance.now()
    animationFrameRef.current = window.requestAnimationFrame(loopRef.current)
    publish()
  }, [publish])

  const reset = useCallback(() => {
    cancelLoop()
    engineRef.current = null
    statusRef.current = 'idle'
    setSnapshot(createInitialSnapshot(paramsRef.current, speedRef.current))
  }, [cancelLoop])

  const setSpeedMultiplier = useCallback((value: number) => {
    setSpeedMultiplierState(clamp(value, 1, MAX_SPEED_MULTIPLIER))
  }, [])

  return {
    snapshot,
    start,
    pause,
    resume,
    reset,
    speedMultiplier,
    setSpeedMultiplier,
    epochIso: DEFAULT_EPOCH_ISO,
  }
}
