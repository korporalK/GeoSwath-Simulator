# Remote Sensing Satellite Simulator

A browser-based educational and engineering-style simulator for Landsat-like remote sensing missions. It combines a CesiumJS 3D globe, a Leaflet 2D coverage map, and live orbit/sensor calculations so students and developers can see how orbit geometry, detector design, GSD, swath width, revisit time, and repeat cycles interact.

The app is intentionally interactive rather than a high-fidelity mission analysis tool. It is best used to explain concepts, compare parameter trade-offs, and prototype visual behavior for nadir-pointing Earth-observation satellites.

## Core capabilities

- React + TypeScript + Vite single-page web app.
- CesiumJS 3D WGS84 globe with public Esri World Imagery context.
- Leaflet 2D map with OpenStreetMap context and live vector coverage overlays.
- Analytical orbit propagation with Keplerian motion plus secular J2 perturbation rates.
- Nadir-only sensor model for remote-sensing coverage and sub-satellite geometry.
- Dynamic sensor metrics:
  - nadir GSD / spatial resolution
  - IFOV
  - sensor FOV
  - detector-limited swath
  - raw data-rate estimate
  - effective exposure and relative SNR proxy
- Dynamic orbit and coverage metrics:
  - orbital period
  - orbits per day
  - J2 RAAN drift
  - ground-track shift per orbit
  - ground-track repeat cycle
  - start-point temporal resolution / revisit
  - repeat-cycle progress and unique coverage diagnostics
- Detector architecture presets and controls:
  - single CCD line / scanner
  - stitched linear CCD array
  - TDI linear array
  - matrix / frame CCD or CMOS
- Resizable Mission setup, 3D orbit, and 2D coverage panels.
- Neutral light/dark themes.
- Detailed educational tooltips with external reference links.
- First-run welcome guide with an optional “do not show again” preference.

## Included mission presets

Preset values are mission-inspired and intended for simulation/teaching. They are not a complete specification of the real spacecraft or instruments.

- Landsat 9
- Landsat 8
- Sentinel-2A
- Sentinel-3A
- Terra MODIS
- GOES-16
- Himawari-9
- Meteosat MTG-I
- Inclined geosynchronous demo

Preset repeat cycles use known/reference values where available. When a user edits orbit, optics, detector, or coverage parameters, the app treats the result as a custom satellite and estimates repeat-cycle behavior dynamically.

## Quick start

Requirements:

- Node.js compatible with the Vite/dependency versions in `package.json`.
- npm.

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

One-click run on Windows:

1. Double-click `Run Simulator.cmd` in the project root.
2. If a compatible Node.js/npm is not installed, the script downloads a portable Node.js LTS runtime into `.runtime/` inside this project.
3. The script installs dependencies if `node_modules` is missing.
4. It starts the Vite development server and opens the simulator in the browser.

The portable Node.js runtime is local to this repository, does not require administrator rights, and is ignored by Git. Internet access is required the first time if Node.js or dependencies are missing.

Command-line equivalent:

```bash
npm start
```

Run lint checks:

```bash
npm run lint
```

Build for production:

```bash
npm run build
```

Preview the production build:

```bash
npm run preview
```

## Project structure

```text
src/
  App.tsx                    Main layout, theme, tabs, resizers, welcome modal
  App.css                    App layout, panels, tooltips, modal, light/dark styling
  main.tsx                   React entry point
  index.css                  Global theme variables and browser resets
  components/
    ControlPanel.tsx         Mission setup, orbit/sensor/detector controls
    GlobeView.tsx            Cesium 3D orbit, satellite, nadir line, live footprint
    MapView.tsx              Leaflet 2D map and canvas coverage overlay
    MetricsPanel.tsx         Live telemetry and repeat-cycle progress
    Tooltip.tsx              Shared rich tooltip and source-link components
  data/
    presets.ts               Mission and detector presets
  domain/
    constants.ts             Earth constants, epoch, coverage-cycle constants
    coverage.ts              Swath corridors, detector segments, coverage tracker
    format.ts                Number/date/duration formatting helpers
    geo.ts                   WGS84/geodesy and great-circle helpers
    orbit.ts                 Orbit propagation, J2 drift, derived metrics
    types.ts                 Shared TypeScript domain types
  hooks/
    useSimulation.ts         Simulation engine, animation loop, lifecycle controls
```

## Simulation model and assumptions

### Scope

The simulator is designed around remote-sensing visualization and concept exploration. It prioritizes responsiveness, understandable geometry, and live educational feedback over full flight-dynamics or radiometric fidelity.

### Orbit model

- Propagation uses an analytical two-body model with secular J2 corrections for RAAN and argument-of-perigee drift.
- Earth rotation is included when converting from inertial position to Earth-fixed/geodetic coordinates.
- WGS84 ellipsoid constants are used for geodetic conversion and surface geometry.
- Presets can provide known repeat-cycle values, such as Landsat-style 16-day / 233-orbit repeat behavior.
- Custom configurations estimate a repeat cycle from the simulated ground-track shift and swath geometry.
- This is not SGP4, numerical integration, covariance analysis, or an operational orbit-determination system.

### Earth and viewing geometry

- Earth is represented as a WGS84 ellipsoid.
- Terrain elevation, buildings, atmosphere, clouds, refraction, and terrain occlusion are not modeled.
- The first implementation is strictly nadir-only: the sensor points straight down to the sub-satellite point.
- Off-nadir pointing, roll steering, agile tasking, target scheduling, and cloud avoidance are future extensions.

### Sensor, optics, and GSD

Nadir ground sample distance is calculated dynamically as:

```text
GSD = orbit_height * detector_pixel_pitch / focal_length
```

Where:

- `orbit_height` is the satellite height above the ellipsoid.
- `detector_pixel_pitch` is the physical detector pixel size.
- `focal_length` is the optical focal length.

This is a first-order nadir approximation. Real spatial resolution also depends on optics, modulation transfer function, detector sampling, platform motion, processing, atmosphere, and viewing angle.

### Detector model

The detector model is simplified but intentionally explicit because detector layout changes both sensor performance and visual coverage.

- Single-line detectors model a basic scanner or one active pushbroom row.
- Stitched linear arrays model multiple CCD/CMOS modules tiled across track.
- TDI linear arrays model multiple integration stages to improve signal.
- Matrix/frame detectors model 2D focal planes, useful for framing or GEO-style imagers.
- Module gaps reduce fill factor and appear as seams in the 2D coverage overlay.
- Data rate is a raw estimate based on samples, bands, bit depth, and line/frame rate. It excludes compression, onboard storage, calibration packets, downlink scheduling, and packet overhead.
- SNR is a relative educational proxy, not calibrated radiometry.

### Coverage and revisit model

- The visual coverage layer is vector-based: each simulation step creates a swath strip tied to the nadir ground track and effective swath width.
- Unique coverage is tracked separately with a configurable WGS84 grid for performance.
- Coverage color changes at each ground-track repeat-cycle boundary.
- Runs stop after three repeat cycles by design.
- Unique coverage can slow near the end of a cycle because new swaths increasingly overlap already-covered cells.
- Temporal resolution is calculated for the simulation start point and updates with observed revisit once a run reaches the second pass over that point.

### GEO/GSO behavior

- Geostationary-like presets are modeled as nadir-viewing full-disk/large-footprint cases.
- Inclined geosynchronous examples show a daily ground-track repeat pattern.
- The same simplified WGS84/nadir assumptions apply.

## Data and imagery sources

The simulator uses public web map/imagery services for visual context only. Orbit, footprint, and coverage calculations do not depend on imagery pixels.

- 3D globe imagery: Esri World Imagery tiles.
- 2D basemap: OpenStreetMap tiles.
- Mission-inspired educational references: NASA/USGS/ESA-style public mission facts where applicable.

When adding or changing imagery sources, verify attribution, usage limits, and whether the source is appropriate for a public web application.

## User interaction rules

- Mission parameters are editable only when the simulation is idle.
- During running or paused states, parameters are locked to keep the run internally consistent.
- Use Reset to unlock parameters and start a new mission configuration.
- The side panel contains Mission setup and Live telemetry tabs.
- The `?` guide button reopens the onboarding modal.
- Tooltip links open in a new browser tab.

## Developer workflow

Before submitting changes, run:

```bash
npm run lint
npm run build
```

Useful scripts:

- `npm run dev` — start Vite in development mode.
- `npm start` — start Vite on `127.0.0.1` and open the browser.
- `npm run lint` — run ESLint.
- `npm run build` — run TypeScript build and Vite production build.
- `npm run preview` — preview the production build locally.

Windows launcher files:

- `Run Simulator.cmd` — double-click launcher for non-developer use.
- `scripts/start-simulator.ps1` — implementation used by the launcher; checks for compatible Node/npm, downloads a local portable Node.js runtime if needed, installs dependencies if needed, then runs `npm start`.

## Contribution guidelines

Keep changes aligned with the current simulator scope:

- Keep the simulator nadir-only unless the feature explicitly adds pointing/tilt.
- Keep WGS84 ellipsoid geometry unless a task explicitly adds terrain/elevation modeling.
- Keep coverage visualization vector-based and performant.
- Keep the analytical J2 model unless a higher-fidelity propagator is requested.
- Preserve parameter locking during active/paused simulations.
- Prefer small, focused changes and avoid broad reformatting.
- Add or update TypeScript types in `src/domain/types.ts` when domain data changes.
- Add new satellite presets in `src/data/presets.ts` with complete detector configuration.
- If a new metric is added, update both the domain calculation and the telemetry/help text.
- If a new control is added, include a clear tooltip explaining what it means and why it matters.
- Validate layout changes at narrow side-panel width and with both light and dark themes.

Suggested manual checks after significant changes:

1. Start the dev server.
2. Load the default Landsat 9 preset.
3. Open the welcome guide and several tooltips.
4. Start, pause, resume, and reset the simulation.
5. Confirm parameters lock while running/paused and unlock after reset.
6. Resize the side, globe, and map panels.
7. Switch light/dark theme.
8. Compare the 3D live footprint against the 2D coverage strip.
9. Try at least one LEO preset and one GEO/GSO preset.

## Known limitations

- No off-nadir pointing, roll steering, target scheduling, or tasking logic.
- No terrain occlusion, cloud cover, atmosphere, lighting constraints, or solar geometry.
- No calibrated radiometry or full detector noise model.
- No orbital maneuvers, drag, station keeping, ephemeris import, or SGP4/TLE propagation.
- No persistent mission database; coverage is in memory for the current browser session.
- Preset values are mission-inspired and educational, not authoritative instrument specifications.

## Roadmap ideas

- Optional off-nadir pointing and roll steering.
- TLE/SGP4 mode for real satellite tracks.
- Sun-synchronous local-time diagnostics.
- Cloud-mask or day/night overlays.
- Export coverage history as GeoJSON.
- Import custom target areas and compute revisit statistics.
- More detailed detector/radiometry and downlink modeling.
- Automated tests for orbit, geodesy, and coverage helpers.
