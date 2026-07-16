import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import './App.css'
import { ControlPanel } from './components/ControlPanel'
import { GlobeView } from './components/GlobeView'
import { MapView } from './components/MapView'
import { MetricsPanel } from './components/MetricsPanel'
import { SourceLink } from './components/Tooltip'
import { getDefaultParameters } from './data/presets'
import type { SatelliteParameters } from './domain/types'
import { useSimulation } from './hooks/useSimulation'

type SidePanelTab = 'setup' | 'telemetry'
type ThemeMode = 'light' | 'dark'

const SIDE_PANEL_MIN_PX = 300
const SIDE_PANEL_MAX_PX = 560
const VISUAL_AREA_MIN_PX = 560
const GLOBE_SPLIT_MIN_PERCENT = 28
const GLOBE_SPLIT_MAX_PERCENT = 72
const WELCOME_DISMISSED_KEY = 'remote-sensing-welcome-dismissed'

function clampValue(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function App() {
  const [parameters, setParameters] = useState<SatelliteParameters>(() => getDefaultParameters())
  const [activeSideTab, setActiveSideTab] = useState<SidePanelTab>('setup')
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const storedTheme = window.localStorage.getItem('remote-sensing-theme')
    return storedTheme === 'dark' ? 'dark' : 'light'
  })
  const [showWelcomeModal, setShowWelcomeModal] = useState(() => window.localStorage.getItem(WELCOME_DISMISSED_KEY) !== 'true')
  const [hideWelcomeOnClose, setHideWelcomeOnClose] = useState(false)
  const [sidePanelWidth, setSidePanelWidth] = useState(SIDE_PANEL_MIN_PX)
  const [globePanelPercent, setGlobePanelPercent] = useState(58)
  const dashboardRef = useRef<HTMLElement | null>(null)
  const visualGridRef = useRef<HTMLElement | null>(null)
  const simulation = useSimulation(parameters)
  const { snapshot } = simulation
  const locked = snapshot.status !== 'idle'

  useEffect(() => {
    window.localStorage.setItem('remote-sensing-theme', themeMode)
  }, [themeMode])

  const closeWelcomeModal = useCallback(() => {
    if (hideWelcomeOnClose) window.localStorage.setItem(WELCOME_DISMISSED_KEY, 'true')
    setShowWelcomeModal(false)
  }, [hideWelcomeOnClose])

  const openWelcomeModal = useCallback(() => {
    setHideWelcomeOnClose(false)
    setShowWelcomeModal(true)
  }, [])

  useEffect(() => {
    if (!showWelcomeModal) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeWelcomeModal()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [closeWelcomeModal, showWelcomeModal])

  const handleParametersChange = (nextParameters: SatelliteParameters) => {
    if (!locked) setParameters(nextParameters)
  }

  const startSidePanelResize = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const dashboard = dashboardRef.current
    if (!dashboard) return

    event.preventDefault()
    const bounds = dashboard.getBoundingClientRect()
    const maxSideWidth = Math.max(
      SIDE_PANEL_MIN_PX,
      Math.min(SIDE_PANEL_MAX_PX, bounds.width - VISUAL_AREA_MIN_PX),
    )

    document.body.classList.add('is-resizing-panels')

    const handlePointerMove = (moveEvent: PointerEvent) => {
      setSidePanelWidth(clampValue(moveEvent.clientX - bounds.left, SIDE_PANEL_MIN_PX, maxSideWidth))
    }

    const stopResize = () => {
      document.body.classList.remove('is-resizing-panels')
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', stopResize)
      window.removeEventListener('pointercancel', stopResize)
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', stopResize)
    window.addEventListener('pointercancel', stopResize)
  }, [])

  const startVisualSplitResize = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const visualGrid = visualGridRef.current
    if (!visualGrid) return

    event.preventDefault()
    const bounds = visualGrid.getBoundingClientRect()
    document.body.classList.add('is-resizing-panels')

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const splitPercent = ((moveEvent.clientX - bounds.left) / Math.max(1, bounds.width)) * 100
      setGlobePanelPercent(clampValue(splitPercent, GLOBE_SPLIT_MIN_PERCENT, GLOBE_SPLIT_MAX_PERCENT))
    }

    const stopResize = () => {
      document.body.classList.remove('is-resizing-panels')
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', stopResize)
      window.removeEventListener('pointercancel', stopResize)
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', stopResize)
    window.addEventListener('pointercancel', stopResize)
  }, [])

  const handleSidePanelResizeKeyDown = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    setSidePanelWidth((width) => clampValue(
      width + (event.key === 'ArrowRight' ? 18 : -18),
      SIDE_PANEL_MIN_PX,
      SIDE_PANEL_MAX_PX,
    ))
  }, [])

  const handleVisualSplitResizeKeyDown = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    setGlobePanelPercent((percent) => clampValue(
      percent + (event.key === 'ArrowRight' ? 2 : -2),
      GLOBE_SPLIT_MIN_PERCENT,
      GLOBE_SPLIT_MAX_PERCENT,
    ))
  }, [])

  const layoutStyle = {
    '--side-panel-width': `${sidePanelWidth}px`,
    '--globe-panel-size': `${globePanelPercent}fr`,
    '--map-panel-size': `${100 - globePanelPercent}fr`,
  } as CSSProperties & Record<string, string>

  return (
    <div className="app-shell" data-theme={themeMode}>
      <main className="dashboard" ref={dashboardRef} style={layoutStyle}>
        <aside className="panel side-panel">
          <div className="side-panel-topbar">
            <div className="side-tabs" role="tablist" aria-label="Mission controls and telemetry">
              <button
                className={activeSideTab === 'setup' ? 'side-tab active' : 'side-tab'}
                type="button"
                role="tab"
                aria-selected={activeSideTab === 'setup'}
                onClick={() => setActiveSideTab('setup')}
              >
                Mission setup
              </button>
              <button
                className={activeSideTab === 'telemetry' ? 'side-tab active' : 'side-tab'}
                type="button"
                role="tab"
                aria-selected={activeSideTab === 'telemetry'}
                onClick={() => setActiveSideTab('telemetry')}
              >
                Live telemetry
              </button>
            </div>
            <button
              className="guide-toggle"
              type="button"
              aria-label="Open simulator welcome guide"
              onClick={openWelcomeModal}
            >
              <span aria-hidden="true">?</span>
            </button>
            <button
              className="theme-toggle"
              type="button"
              aria-label={`Switch to ${themeMode === 'light' ? 'dark' : 'light'} mode`}
              onClick={() => setThemeMode((mode) => (mode === 'light' ? 'dark' : 'light'))}
            >
              <span aria-hidden="true">{themeMode === 'light' ? '☾' : '☀'}</span>
            </button>
          </div>

          <div className="side-panel-body">
            {activeSideTab === 'setup' ? (
              <ControlPanel
                parameters={parameters}
                locked={locked}
                status={snapshot.status}
                speedMultiplier={simulation.speedMultiplier}
                onParametersChange={handleParametersChange}
                onSpeedChange={simulation.setSpeedMultiplier}
                onStart={simulation.start}
                onPause={simulation.pause}
                onResume={simulation.resume}
                onReset={simulation.reset}
              />
            ) : (
              <MetricsPanel
                satelliteName={parameters.name}
                snapshot={snapshot}
                epochIso={simulation.epochIso}
              />
            )}
          </div>

          <div className="side-panel-footer">
            <div className="esri-india-brand">
              <svg className="esri-logo-icon" viewBox="0 0 40 40" width="22" height="22">
                <path d="M20 2C10.1 2 2 10.1 2 20s8.1 18 18 18 18-8.1 18-18S29.9 2 20 2zm0 4c2.5 0 4.8.8 6.7 2.2L12.3 22.7c-1-1.7-1.5-3.6-1.5-5.7 0-6.1 4.9-11 11-11h8.2zM20 34c-2.5 0-4.8-.8-6.7-2.2l14.4-14.5c1 1.7 1.5 3.6 1.5 5.7 0 6.1-4.9 11-11 11h-8.2z" fill="#0079c1"/>
              </svg>
              <span className="esri-wordmark">esri<span className="india-sub"> India</span></span>
            </div>
            <span className="esri-footer-tech">ArcGIS Maps SDK</span>
          </div>
        </aside>

        <button
          className="panel-resizer dashboard-resizer"
          type="button"
          role="separator"
          aria-label="Resize mission side panel"
          aria-orientation="vertical"
          aria-valuemin={SIDE_PANEL_MIN_PX}
          aria-valuemax={SIDE_PANEL_MAX_PX}
          aria-valuenow={sidePanelWidth}
          onPointerDown={startSidePanelResize}
          onKeyDown={handleSidePanelResizeKeyDown}
        />

        <section className="visual-grid" ref={visualGridRef}>
          <GlobeView snapshot={snapshot} satelliteName={parameters.name} />
          <button
            className="panel-resizer visual-resizer"
            type="button"
            role="separator"
            aria-label="Resize globe and map panels"
            aria-orientation="vertical"
            aria-valuemin={GLOBE_SPLIT_MIN_PERCENT}
            aria-valuemax={GLOBE_SPLIT_MAX_PERCENT}
            aria-valuenow={Math.round(globePanelPercent)}
            onPointerDown={startVisualSplitResize}
            onKeyDown={handleVisualSplitResizeKeyDown}
          />
          <MapView snapshot={snapshot} />
        </section>
      </main>

      {showWelcomeModal ? (
        <div className="welcome-modal-backdrop" role="presentation">
          <section
            className="welcome-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="welcome-title"
            aria-describedby="welcome-description"
          >
            <div className="welcome-modal-header">
              <div>
                <p className="eyebrow">Welcome guide</p>
                <h2 id="welcome-title">Remote sensing satellite simulator</h2>
                <p id="welcome-description">
                  Explore how a Landsat-like Earth-observation satellite moves, points its nadir sensor, and gradually builds map coverage over repeat cycles.
                </p>
              </div>
              <button className="modal-close" type="button" aria-label="Close welcome guide" onClick={closeWelcomeModal}>×</button>
            </div>

            <div className="welcome-modal-body">
              <div className="welcome-feature-grid">
                <article>
                  <span>01</span>
                  <h3>Mission setup</h3>
                  <p>Pick a preset or adjust altitude, inclination, optics, swath, and detector architecture before starting the simulation.</p>
                </article>
                <article>
                  <span>02</span>
                  <h3>3D orbit view</h3>
                  <p>Watch the spacecraft, nadir line, and glowing live footprint on a satellite-imagery globe.</p>
                </article>
                <article>
                  <span>03</span>
                  <h3>2D coverage view</h3>
                  <p>See swath strips accumulate on the map and change colour when a new ground-track repeat cycle begins.</p>
                </article>
                <article>
                  <span>04</span>
                  <h3>Live telemetry</h3>
                  <p>Track GSD, revisit time, swath limits, RAAN drift, detector fill factor, data rate, and coverage progress.</p>
                </article>
              </div>

              <div className="welcome-learn-grid">
                <section>
                  <h3>How to use it</h3>
                  <ol>
                    <li>Select a mission preset such as Landsat 9, Sentinel, MODIS, or a GEO/GSO example.</li>
                    <li>Review the help icons to learn what each parameter means and how it affects coverage.</li>
                    <li>Press Start, then use Pause, Resume, Reset, and the speed slider to inspect important moments.</li>
                    <li>Compare the 3D footprint with the 2D swath history to understand orbit-to-map geometry.</li>
                  </ol>
                </section>
                <section>
                  <h3>Good to know</h3>
                  <ul>
                    <li>Parameters are locked while running or paused so each run has a consistent mission definition.</li>
                    <li>The model is nadir-only and uses WGS84 ellipsoid geometry without terrain occlusion.</li>
                    <li>Unique coverage can slow near the end of a cycle because new swaths overlap already-imaged cells.</li>
                    <li>For background, see <SourceLink href="https://earthobservatory.nasa.gov/features/RemoteSensing">NASA remote sensing basics</SourceLink> and <SourceLink href="https://landsat.gsfc.nasa.gov/satellites/landsat-9/">NASA Landsat 9</SourceLink>.</li>
                  </ul>
                </section>
              </div>
            </div>

            <div className="welcome-modal-footer">
              <label className="welcome-checkbox">
                <input
                  type="checkbox"
                  checked={hideWelcomeOnClose}
                  onChange={(event) => setHideWelcomeOnClose(event.target.checked)}
                />
                <span>Do not show this automatically again</span>
              </label>
              <button className="primary" type="button" onClick={closeWelcomeModal}>Start exploring</button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  )
}

export default App
