# Copilot instructions for Remote Sensing Satellite Simulator

- Project type: React + TypeScript + Vite web app.
- Main domain: remote sensing satellite orbit, sensor, and coverage visualization.
- Use CesiumJS for the 3D WGS84 globe and Leaflet for the 2D map.
- Keep the simulator nadir-only unless a future task explicitly adds pointing/tilt.
- Use WGS84 ellipsoid math without terrain occlusion for coverage and sub-satellite geometry.
- Orbit propagation should remain efficient and use the existing analytical J2 secular perturbation model unless a higher-fidelity propagator is requested.
- Keep coverage visualization vector-based, with grid-based coverage completion tracking for performance.
- Do not allow parameter edits during active or paused simulations; require reset before editing.
- Validate changes with `npm run lint` and `npm run build`.
