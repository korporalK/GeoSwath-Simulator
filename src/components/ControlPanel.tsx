import type { ChangeEvent } from 'react'
import type { ReactNode } from 'react'
import { SATELLITE_PRESETS, findPreset } from '../data/presets'
import { formatCompact, formatNumber } from '../domain/format'
import type { DetectorArchitecture, SatelliteParameters, SimulationStatus } from '../domain/types'
import { HelpTip, LabelWithHelp, SourceLink } from './Tooltip'

interface ControlPanelProps {
  parameters: SatelliteParameters
  locked: boolean
  status: SimulationStatus
  speedMultiplier: number
  onParametersChange: (parameters: SatelliteParameters) => void
  onSpeedChange: (speed: number) => void
  onStart: () => void
  onPause: () => void
  onResume: () => void
  onReset: () => void
}

interface NumberFieldProps {
  label: string
  value: number
  unit?: string
  min?: number
  max?: number
  step?: number
  locked: boolean
  tooltip?: ReactNode
  onChange: (value: number) => void
}

type DetectorNumberKey = Exclude<keyof SatelliteParameters['detector'], 'architecture'>

function NumberField({ label, value, unit, min, max, step = 1, locked, tooltip, onChange }: NumberFieldProps) {
  return (
    <label className="field">
      <LabelWithHelp label={label} tooltip={tooltip} />
      <div className="field-input">
        <input
          type="number"
          value={Number.isFinite(value) ? value : 0}
          min={min}
          max={max}
          step={step}
          disabled={locked}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        {unit && <em>{unit}</em>}
      </div>
    </label>
  )
}

const MAX_SPEED_MULTIPLIER = 100000

const DETECTOR_OPTIONS: Array<{ value: DetectorArchitecture; label: string }> = [
  { value: 'single-line', label: 'Single CCD line / scanner' },
  { value: 'stitched-linear-array', label: 'Stitched linear CCD array' },
  { value: 'tdi-linear-array', label: 'TDI linear array' },
  { value: 'matrix-frame', label: 'Matrix / frame CCD or CMOS' },
]

const CONTROL_TOOLTIPS = {
  preset: <>Choose a known mission to start from realistic orbit, swath, detector, and repeat-cycle values. As soon as a parameter is edited, the app treats it as a custom satellite and estimates repeat-cycle behavior dynamically. Learn more: <SourceLink href="https://landsat.gsfc.nasa.gov/satellites/landsat-9/">NASA Landsat 9</SourceLink>.</>,
  orbitGeometry: <>These values control the path traced by the satellite over Earth. The app uses a fast analytical orbit model with Earth oblateness, so students can see how altitude, inclination, and J2 drift shape remote-sensing coverage.</>,
  orbitHeight: <>Altitude above the WGS84 ellipsoid. Higher altitude usually increases footprint size and orbital period, but it also makes each detector pixel cover more ground, so spatial resolution becomes coarser for the same optics. Reference: <SourceLink href="https://en.wikipedia.org/wiki/Orbital_altitude">orbital altitude</SourceLink>.</>,
  inclination: <>Orbit tilt relative to the equator. Near-polar orbits can observe high latitudes; low-inclination orbits stay closer to the tropics. Many Earth-observation missions use high inclinations for global coverage. Reference: <SourceLink href="https://en.wikipedia.org/wiki/Orbital_inclination">orbital inclination</SourceLink>.</>,
  swathWidth: <>Requested ground width imaged on each pass. Wider swaths cover more area and improve revisit, but a real instrument must support that width with optics, detectors, and acceptable image quality. The simulator limits the effective swath by detector width and the horizon.</>,
  focalLength: <>Sensor focal length. For the same altitude and detector pixel pitch, a longer focal length reduces IFOV and improves nadir GSD, but it also narrows the optical field of view unless the detector array is wider.</>,
  pixelPitch: <>Physical detector pixel size. This is essential for calculating GSD: smaller pixels sample a smaller angle for the same focal length, improving spatial detail at nadir.</>,
  eccentricity: <>Orbit shape. Zero is circular; larger values make altitude and ground speed vary during each orbit. Most Landsat-like mapping missions are nearly circular so image scale and swath geometry stay stable.</>,
  optics: <>Optics and detector sampling together determine how the satellite turns incoming light into pixels. GSD depends on altitude, pixel pitch, and focal length; detector layout then controls swath width and data volume.</>,
  coverageGrid: <>The coverage grid is only a fast bookkeeping layer for estimating unique area covered. It does not change the vector swath drawn on the map. Use finer grids for more detailed diagnostics, or coarser grids for speed.</>,
  speed: <>Simulation speed multiplies mission time. High values are useful for seeing multi-day repeat cycles quickly; the engine may automatically limit effective speed if needed to avoid skipping coverage geometry.</>,
  gsd: <>Ground sample distance is the approximate ground size represented by one nadir image pixel. This simulator uses $GSD \approx altitude × pixel\ pitch / focal\ length$. Reference: <SourceLink href="https://en.wikipedia.org/wiki/Ground_sample_distance">ground sample distance</SourceLink>.</>,
  detectorArchitecture: <>Detector architecture describes how pixels are arranged in the focal plane. Pushbroom remote-sensing satellites commonly use one or more linear arrays across track; TDI arrays add rows to improve signal. Matrix/frame imagers are useful for framing and weather/GEO imagers, but are less typical for wide-swath LEO mapping. Reference: <SourceLink href="https://en.wikipedia.org/wiki/Push_broom_scanner">pushbroom scanner</SourceLink>.</>,
  moduleCount: <>Number of detector modules tiled across track. Modern focal planes often stitch multiple CCD/CMOS modules to reach a wide swath while maintaining fine GSD.</>,
  pixelsPerModule: <>Active detector samples across track in each module. Multiplying pixels by GSD gives the detector-limited swath contribution, before gaps and horizon limits are applied.</>,
  moduleGap: <>Inactive pixel-equivalent spacing between adjacent modules. Non-zero gaps appear as seams in the 2D coverage overlay, helping show why detector packaging can affect coverage continuity.</>,
  alongTrackPixels: <>Rows in the flight direction. Linear pushbroom sensors usually use one active imaging row, TDI uses multiple rows for integration, and matrix/frame sensors use many rows to capture an area frame.</>,
  tdiStages: <>Time-delay integration stages. A TDI sensor shifts charge or samples in step with ground motion so the same target is integrated longer, improving signal-to-noise without changing nominal GSD. Reference: <SourceLink href="https://en.wikipedia.org/wiki/Time-delay_integration">time-delay integration</SourceLink>.</>,
  spectralBands: <>Number of spectral channels read out by the instrument. More bands are scientifically valuable, but they increase raw data rate because each ground sample may be recorded multiple times at different wavelengths.</>,
  bitDepth: <>Bits stored per sample. Higher bit depth can preserve more radiometric detail, but also increases data volume. Compression and onboard processing are not included in the simple data-rate estimate.</>,
  lineRate: <>Line rate for pushbroom/TDI sensors, or frame cadence for matrix sensors. It controls how often the detector is read out and therefore strongly affects raw data rate.</>,
  exposure: <>Nominal exposure time used in the relative SNR proxy. Longer exposure collects more photons, but real satellites are constrained by ground motion, smear, illumination, and detector saturation.</>,
  quantumEfficiency: <>Simplified detector efficiency term for the relative SNR proxy. Real radiometry also depends on optics, atmosphere, solar angle, target reflectance, electronics, and calibration, so this is intentionally educational rather than calibrated.</>,
}

export function ControlPanel({
  parameters,
  locked,
  status,
  speedMultiplier,
  onParametersChange,
  onSpeedChange,
  onStart,
  onPause,
  onResume,
  onReset,
}: ControlPanelProps) {
  const makeCustomParameters = (nextParameters: SatelliteParameters) => {
    const { repeatCycleDays, repeatCycleOrbits, repeatCycleSource, ...baseParameters } = nextParameters
    void repeatCycleDays
    void repeatCycleOrbits
    void repeatCycleSource

    return {
      ...baseParameters,
      presetId: parameters.presetId.endsWith('-custom') ? parameters.presetId : `${parameters.presetId}-custom`,
      name: parameters.name.includes('custom') ? parameters.name : `${parameters.name} custom`,
    }
  }

  const updateNumber = (key: keyof SatelliteParameters) => (value: number) => {
    onParametersChange(makeCustomParameters({ ...parameters, [key]: value }))
  }

  const updateDetectorNumber = (key: DetectorNumberKey) => (value: number) => {
    onParametersChange(makeCustomParameters({
      ...parameters,
      detector: {
        ...parameters.detector,
        [key]: value,
      },
    }))
  }

  const handleDetectorArchitectureChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const architecture = event.target.value as DetectorArchitecture
    onParametersChange(makeCustomParameters({
      ...parameters,
      detector: {
        ...parameters.detector,
        architecture,
        moduleCount: architecture === 'single-line' ? 1 : Math.max(2, parameters.detector.moduleCount),
        alongTrackPixels: architecture === 'matrix-frame' ? Math.max(64, parameters.detector.alongTrackPixels) : parameters.detector.alongTrackPixels,
        tdiStages: architecture === 'tdi-linear-array' ? Math.max(4, parameters.detector.tdiStages) : parameters.detector.tdiStages,
      },
    }))
  }

  const handlePresetChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const preset = findPreset(event.target.value)
    if (preset) onParametersChange({ ...preset, detector: { ...preset.detector } })
  }

  const speedSliderValue = Math.log10(speedMultiplier)
  const canStart = status === 'idle'
  const canPause = status === 'running'
  const canResume = status === 'paused'
  const hasSelectedPreset = SATELLITE_PRESETS.some((preset) => preset.presetId === parameters.presetId)

  return (
    <section className="control-panel">
      <div className="panel-heading">
        <p className="eyebrow">Mission setup</p>
        <h2>Satellite and sensor</h2>
      </div>

      <div className="form-section">
        <div className="section-title">
          <strong>Preset</strong>
          <HelpTip content={CONTROL_TOOLTIPS.preset} />
        </div>
        <label className="field">
          <span>Mission preset</span>
          <select value={parameters.presetId} disabled={locked} onChange={handlePresetChange}>
            {!hasSelectedPreset && <option value={parameters.presetId}>{parameters.name}</option>}
            {SATELLITE_PRESETS.map((preset) => (
              <option key={preset.presetId} value={preset.presetId}>
                {preset.name} — {preset.sensor}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="form-section">
        <div className="section-title">
          <strong>Orbit geometry</strong>
          <HelpTip content={CONTROL_TOOLTIPS.orbitGeometry} />
        </div>
        <div className="form-grid">
          <NumberField label="Orbit height" tooltip={CONTROL_TOOLTIPS.orbitHeight} value={parameters.orbitHeightKm} unit="km" min={200} max={45000} step={1} locked={locked} onChange={updateNumber('orbitHeightKm')} />
          <NumberField label="Inclination" tooltip={CONTROL_TOOLTIPS.inclination} value={parameters.inclinationDeg} unit="°" min={0} max={180} step={0.01} locked={locked} onChange={updateNumber('inclinationDeg')} />
          <NumberField label="Eccentricity" tooltip={CONTROL_TOOLTIPS.eccentricity} value={parameters.eccentricity} min={0} max={0.2} step={0.0001} locked={locked} onChange={updateNumber('eccentricity')} />
          <NumberField label="Swath request" tooltip={CONTROL_TOOLTIPS.swathWidth} value={parameters.swathWidthKm} unit="km" min={1} max={20000} step={1} locked={locked} onChange={updateNumber('swathWidthKm')} />
        </div>
      </div>

      <div className="form-section">
        <div className="section-title">
          <strong>Optics and sampling</strong>
          <HelpTip content={CONTROL_TOOLTIPS.optics} />
        </div>
        <div className="form-grid">
          <NumberField label="Focal length" tooltip={CONTROL_TOOLTIPS.focalLength} value={parameters.focalLengthMm} unit="mm" min={1} max={10000} step={1} locked={locked} onChange={updateNumber('focalLengthMm')} />
          <NumberField label="Pixel pitch" tooltip={CONTROL_TOOLTIPS.pixelPitch} value={parameters.pixelPitchMicrometers} unit="µm" min={0.1} max={500} step={0.1} locked={locked} onChange={updateNumber('pixelPitchMicrometers')} />
        </div>
      </div>

      <div className="form-section">
        <div className="section-title">
          <strong>Detector architecture</strong>
          <HelpTip content={CONTROL_TOOLTIPS.detectorArchitecture} />
        </div>
        <label className="field">
          <LabelWithHelp label="Detector type" tooltip={CONTROL_TOOLTIPS.detectorArchitecture} />
          <select value={parameters.detector.architecture} disabled={locked} onChange={handleDetectorArchitectureChange}>
            {DETECTOR_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <div className="form-grid">
          <NumberField label="CCD modules" tooltip={CONTROL_TOOLTIPS.moduleCount} value={parameters.detector.moduleCount} min={1} max={64} step={1} locked={locked || parameters.detector.architecture === 'single-line'} onChange={updateDetectorNumber('moduleCount')} />
          <NumberField label="Pixels / module" tooltip={CONTROL_TOOLTIPS.pixelsPerModule} value={parameters.detector.pixelsPerModule} min={1} max={100000} step={1} locked={locked} onChange={updateDetectorNumber('pixelsPerModule')} />
          <NumberField label="Module gap" tooltip={CONTROL_TOOLTIPS.moduleGap} value={parameters.detector.moduleGapPixels} unit="px" min={0} max={500} step={1} locked={locked || parameters.detector.architecture === 'single-line'} onChange={updateDetectorNumber('moduleGapPixels')} />
          <NumberField label="Along-track rows" tooltip={CONTROL_TOOLTIPS.alongTrackPixels} value={parameters.detector.alongTrackPixels} min={1} max={20000} step={1} locked={locked} onChange={updateDetectorNumber('alongTrackPixels')} />
          <NumberField label="TDI stages" tooltip={CONTROL_TOOLTIPS.tdiStages} value={parameters.detector.tdiStages} min={1} max={256} step={1} locked={locked || parameters.detector.architecture !== 'tdi-linear-array'} onChange={updateDetectorNumber('tdiStages')} />
          <NumberField label="Spectral bands" tooltip={CONTROL_TOOLTIPS.spectralBands} value={parameters.detector.spectralBands} min={1} max={512} step={1} locked={locked} onChange={updateDetectorNumber('spectralBands')} />
          <NumberField label="Bit depth" tooltip={CONTROL_TOOLTIPS.bitDepth} value={parameters.detector.bitDepth} unit="bit" min={1} max={32} step={1} locked={locked} onChange={updateDetectorNumber('bitDepth')} />
          <NumberField label="Line / frame rate" tooltip={CONTROL_TOOLTIPS.lineRate} value={parameters.detector.lineRateHz} unit="Hz" min={0.001} max={20000} step={0.001} locked={locked} onChange={updateDetectorNumber('lineRateHz')} />
          <NumberField label="Exposure" tooltip={CONTROL_TOOLTIPS.exposure} value={parameters.detector.exposureTimeMs} unit="ms" min={0.001} max={1000} step={0.001} locked={locked} onChange={updateDetectorNumber('exposureTimeMs')} />
          <NumberField label="QE proxy" tooltip={CONTROL_TOOLTIPS.quantumEfficiency} value={parameters.detector.quantumEfficiency} min={0.01} max={1} step={0.01} locked={locked} onChange={updateDetectorNumber('quantumEfficiency')} />
        </div>
      </div>

      <div className="form-section">
        <div className="section-title">
          <strong>Coverage engine</strong>
          <HelpTip content={CONTROL_TOOLTIPS.coverageGrid} />
        </div>
        <label className="field">
          <span>Coverage grid</span>
          <select
            value={parameters.coverageResolutionDeg}
            disabled={locked}
            onChange={(event) => updateNumber('coverageResolutionDeg')(Number(event.target.value))}
          >
            <option value={0.5}>0.5° high detail</option>
            <option value={1}>1° balanced</option>
            <option value={2}>2° fast</option>
            <option value={4}>4° coarse</option>
          </select>
        </label>
      </div>

      <div className="hint-card">
        <strong className="label-with-help">GSD model <HelpTip content={CONTROL_TOOLTIPS.gsd} /></strong>
        <span>Calculated live from altitude, detector pixel pitch, and focal length.</span>
      </div>

      <div className="transport-card">
        <div className="speed-readout">
          <span className="label-with-help">Simulation speed <HelpTip content={CONTROL_TOOLTIPS.speed} /></span>
          <strong>{formatCompact(speedMultiplier, 1)}×</strong>
        </div>
        <input
          aria-label="Simulation speed"
          type="range"
          min={0}
          max={Math.log10(MAX_SPEED_MULTIPLIER)}
          step={0.01}
          value={speedSliderValue}
          onChange={(event) => onSpeedChange(10 ** Number(event.target.value))}
        />
        <div className="speed-scale">
          <span>1×</span>
          <span>100k×</span>
        </div>
      </div>

      <div className="button-row">
        <button className="primary" type="button" disabled={!canStart} onClick={onStart}>
          Start
        </button>
        <button type="button" disabled={!canPause} onClick={onPause}>
          Pause
        </button>
        <button type="button" disabled={!canResume} onClick={onResume}>
          Resume
        </button>
        <button type="button" onClick={onReset}>
          Reset
        </button>
      </div>

      {locked && <p className="lock-note">Parameters are locked while the simulation is active. Reset to edit them.</p>}
      <p className="microcopy">Nominal sensor values are presets; calculated spatial resolution now reads {formatNumber(parameters.orbitHeightKm * 1000 * (parameters.pixelPitchMicrometers * 1e-6) / (parameters.focalLengthMm * 1e-3), 1)} m at nadir.</p>
    </section>
  )
}
