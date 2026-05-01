import { COVERAGE_COLORS } from '../domain/coverage'
import { formatDateFromEpoch, formatDuration, formatNumber } from '../domain/format'
import type { SimulationSnapshot } from '../domain/types'
import { HelpTip, LabelWithHelp, SourceLink } from './Tooltip'
import type { ReactNode } from 'react'

interface MetricsPanelProps {
  satelliteName: string
  snapshot: SimulationSnapshot
  epochIso: string
}

const METRIC_TOOLTIPS = {
  gsd: <>Nadir GSD is the approximate ground size represented by one image pixel directly below the satellite. Smaller GSD means finer visible detail. This value updates from altitude, pixel pitch, and focal length. More: <SourceLink href="https://en.wikipedia.org/wiki/Ground_sample_distance">GSD</SourceLink>.</>,
  temporal: <>Temporal resolution is the revisit time for the simulation start point: how long before the sensor footprint covers that point again. It depends on orbit, swath, repeat cycle, and where the point lies relative to the ground track.</>,
  period: <>Orbit period is the time needed for one full revolution around Earth. Higher satellites generally have longer periods, so they complete fewer orbits per day.</>,
  orbitsPerDay: <>Number of complete revolutions in one mean solar day. This helps explain why a satellite ground track shifts west/east between passes and why repeat cycles take many orbits.</>,
  swath: <>Effective swath is the actual nadir ground width used by the simulation after applying requested swath, detector-limited width, and horizon limits. It controls how wide each captured strip appears.</>,
  fov: <>Sensor field of view is the angular width needed to see the effective swath from the current altitude. Wider FOV sees more ground but can be harder to design with high image quality.</>,
  ifov: <>Instantaneous field of view is the angular size of one detector pixel. Combined with altitude, it becomes GSD on the ground. Reference: <SourceLink href="https://en.wikipedia.org/wiki/Field_of_view">field of view</SourceLink>.</>,
  raan: <>J2 RAAN drift is nodal precession caused by Earth’s equatorial bulge. It is critical for Sun-synchronous and repeat-track remote-sensing orbits. Reference: <SourceLink href="https://en.wikipedia.org/wiki/Nodal_precession">nodal precession</SourceLink>.</>,
  shift: <>Ground-track shift is the longitude offset after each orbit, combining Earth rotation and J2 nodal drift. Repeat-ground-track missions choose orbits where this shift lines up after a known number of orbits.</>,
  repeatCycle: <>Ground-track repeat cycle is the time until the satellite’s ground-track pattern repeats. Remote-sensing missions often describe global mapping cadence this way; Landsat has a well-known 16-day repeat pattern.</>,
  repeatOrbits: <>Number of orbits in the current repeat cycle. Presets use known mission values where available; custom parameter edits trigger an estimated repeat cycle from the simulated ground-track drift.</>,
  latitude: <>Maximum latitude domain that can be imaged by the orbit plus half of the swath width. A high-inclination orbit reaches more polar regions than a low-inclination orbit.</>,
  uniqueCoverage: <>Unique coverage is the fraction of accessible grid cells touched in the current repeat cycle. It may slow near the end because new swaths increasingly overlap areas already imaged.</>,
  repeatCard: <>This progress bar shows where the simulation is within the current ground-track repeat cycle. Overlay colours change at cycle boundaries so students can see how repeated patterns build coverage over time.</>,
  detector: <>Detector architecture selected for the sensor. Linear arrays approximate pushbroom/scanning satellites; TDI improves signal; matrix/frame sensors are more typical for framing or some GEO imagers than wide-swath LEO mapping.</>,
  detectorPixels: <>Total active cross-track detector samples. For stitched arrays this equals modules × pixels per module. More pixels across track can support a wider swath at the same GSD.</>,
  detectorSwath: <>Ground swath implied by detector pixels, pixel size, focal length, altitude, and module gaps. If this is smaller than the requested swath, the detector becomes the limiting factor.</>,
  fillFactor: <>Active detector fraction across the focal plane. Gaps between stitched modules reduce fill factor and are drawn as seams on the coverage map when non-zero.</>,
  dataRate: <>Simplified raw data-rate estimate from pixels, spectral bands, bit depth, and line/frame rate. Real missions also use compression, onboard storage, downlink scheduling, and calibration data.</>,
  exposure: <>Effective exposure proxy from configured exposure time and TDI stages. Longer integration generally improves signal but may increase smear or saturation in a real sensor.</>,
  snr: <>Relative signal-to-noise proxy using quantum efficiency and exposure. It is only for comparing settings in this app, not a calibrated radiometric prediction.</>,
}

const DETECTOR_LABELS = {
  'single-line': 'Single line',
  'stitched-linear-array': 'Stitched linear',
  'matrix-frame': 'Matrix / frame',
  'tdi-linear-array': 'TDI linear',
}

function Metric({ label, value, accent, tooltip }: { label: string; value: string; accent?: boolean; tooltip?: ReactNode }) {
  return (
    <div className={accent ? 'metric accent' : 'metric'}>
      <LabelWithHelp label={label} tooltip={tooltip} />
      <strong>{value}</strong>
    </div>
  )
}

export function MetricsPanel({ satelliteName, snapshot, epochIso }: MetricsPanelProps) {
  const { metrics } = snapshot
  const cycleColor = COVERAGE_COLORS[snapshot.coverageCycle % COVERAGE_COLORS.length]
  const activeCycle = Math.min(snapshot.coverageCycle + 1, 3)

  return (
    <section className="metrics-panel">
      <div className="panel-heading compact-heading">
        <p className="eyebrow">Live telemetry</p>
        <h2>{satelliteName}</h2>
        <p className="microcopy">Nadir-only WGS84 simulation with analytical J2 perturbations, live vector swath coverage, dynamic GSD, and ground-track repeat-cycle progress.</p>
      </div>

      <div className="status-strip">
        <span className={`status-pill ${snapshot.status}`}>{snapshot.status}</span>
        <span>{formatDateFromEpoch(epochIso, snapshot.simTimeSeconds)} UTC</span>
        {snapshot.effectiveSpeedLimited && <span className="warning-pill">speed limited by coverage fidelity</span>}
      </div>

      <div className="metrics-grid">
        <Metric label="Nadir GSD" tooltip={METRIC_TOOLTIPS.gsd} value={`${formatNumber(metrics.gsdMeters, 2)} m`} accent />
        <Metric label="Temporal resolution" tooltip={METRIC_TOOLTIPS.temporal} value={formatDuration(snapshot.observedStartPointRevisitSeconds ?? metrics.estimatedStartPointRevisitSeconds)} accent />
        <Metric label="Orbit period" tooltip={METRIC_TOOLTIPS.period} value={formatDuration(metrics.orbitalPeriodSeconds)} />
        <Metric label="Orbits / day" tooltip={METRIC_TOOLTIPS.orbitsPerDay} value={formatNumber(metrics.orbitsPerDay, 2)} />
        <Metric label="Effective swath" tooltip={METRIC_TOOLTIPS.swath} value={`${formatNumber(metrics.effectiveSwathWidthKm, 1)} km`} />
        <Metric label="Sensor FOV" tooltip={METRIC_TOOLTIPS.fov} value={`${formatNumber(metrics.sensorFovDeg, 2)}°`} />
        <Metric label="IFOV" tooltip={METRIC_TOOLTIPS.ifov} value={`${formatNumber(metrics.ifovMicroradians, 2)} µrad`} />
        <Metric label="Detector type" tooltip={METRIC_TOOLTIPS.detector} value={DETECTOR_LABELS[metrics.detectorArchitecture]} />
        <Metric label="X-track pixels" tooltip={METRIC_TOOLTIPS.detectorPixels} value={formatNumber(metrics.detectorCrossTrackPixels, 0)} />
        <Metric label="Detector swath" tooltip={METRIC_TOOLTIPS.detectorSwath} value={`${formatNumber(metrics.detectorSwathWidthKm, 1)} km`} />
        <Metric label="Fill factor" tooltip={METRIC_TOOLTIPS.fillFactor} value={`${formatNumber(metrics.detectorFillFactor * 100, 1)}%`} />
        <Metric label="Data rate" tooltip={METRIC_TOOLTIPS.dataRate} value={`${formatNumber(metrics.dataRateMbps, 2)} Mbps`} />
        <Metric label="Exposure proxy" tooltip={METRIC_TOOLTIPS.exposure} value={`${formatNumber(metrics.effectiveExposureMs, 2)} ms`} />
        <Metric label="SNR proxy" tooltip={METRIC_TOOLTIPS.snr} value={formatNumber(metrics.snrProxy, 0)} />
        <Metric label="J2 RAAN drift" tooltip={METRIC_TOOLTIPS.raan} value={`${formatNumber(metrics.raanDriftDegPerDay, 3)}°/day`} />
        <Metric label="Ground-track shift" tooltip={METRIC_TOOLTIPS.shift} value={`${formatNumber(metrics.groundTrackShiftDegPerOrbit, 2)}°/orbit`} />
        <Metric label="Repeat cycle" tooltip={METRIC_TOOLTIPS.repeatCycle} value={formatDuration(metrics.repeatCycleSeconds)} />
        <Metric label="Repeat orbits" tooltip={METRIC_TOOLTIPS.repeatOrbits} value={formatNumber(metrics.repeatCycleOrbits, 0)} />
        <Metric label="Latitude domain" tooltip={METRIC_TOOLTIPS.latitude} value={`±${formatNumber(metrics.accessibleLatitudeDeg, 1)}°`} />
        <Metric label="Unique coverage" tooltip={METRIC_TOOLTIPS.uniqueCoverage} value={`${formatNumber(snapshot.uniqueCoveragePercent, 1)}%`} />
      </div>

      <div className="coverage-card">
        <div className="coverage-header">
          <div>
            <span className="label-with-help">Ground-track repeat cycle <HelpTip content={METRIC_TOOLTIPS.repeatCard} /></span>
            <strong style={{ color: cycleColor }}>{activeCycle} of 3</strong>
          </div>
          <strong>{formatNumber(snapshot.repeatCyclePercent, 1)}%</strong>
        </div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${Math.min(100, snapshot.repeatCyclePercent)}%`, background: cycleColor }} />
        </div>
        <p>
          Remote sensing missions usually define the next full pattern as a ground-track repeat cycle. This run uses {metrics.repeatCycleSource}; unique grid coverage this cycle is {formatNumber(snapshot.uniqueCoveragePercent, 1)}%. The detector model is {metrics.detectorDescription}. Overlay colour changes at each repeat-cycle boundary.
        </p>
      </div>
    </section>
  )
}
