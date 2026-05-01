import { useEffect, useRef } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { COVERAGE_COLORS } from '../domain/coverage'
import type { GeoPoint, SimulationSnapshot } from '../domain/types'
import { HelpTip, SourceLink } from './Tooltip'

interface MapViewProps {
  snapshot: SimulationSnapshot
}

function hexToRgba(hex: string, alpha: number) {
  const value = hex.replace('#', '')
  const red = parseInt(value.slice(0, 2), 16)
  const green = parseInt(value.slice(2, 4), 16)
  const blueChannel = parseInt(value.slice(4, 6), 16)
  return `rgba(${red}, ${green}, ${blueChannel}, ${alpha})`
}

function prepareCanvas(map: L.Map, canvas: HTMLCanvasElement) {
  const size = map.getSize()
  const dpr = window.devicePixelRatio || 1
  const topLeft = map.containerPointToLayerPoint([0, 0])
  L.DomUtil.setPosition(canvas, topLeft)
  canvas.width = Math.max(1, Math.floor(size.x * dpr))
  canvas.height = Math.max(1, Math.floor(size.y * dpr))
  canvas.style.width = `${size.x}px`
  canvas.style.height = `${size.y}px`
  const context = canvas.getContext('2d')
  if (!context) return null
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.clearRect(0, 0, size.x, size.y)
  return context
}

function unwrapPolygon(points: GeoPoint[]) {
  if (points.length === 0) return points
  const unwrapped: GeoPoint[] = [{ ...points[0] }]
  let referenceLon = points[0].lon

  for (let index = 1; index < points.length; index += 1) {
    let lon = points[index].lon
    while (lon - referenceLon > 180) lon -= 360
    while (lon - referenceLon < -180) lon += 360
    unwrapped.push({ lat: points[index].lat, lon })
    referenceLon = lon
  }

  return unwrapped
}

function drawPolygon(context: CanvasRenderingContext2D, map: L.Map, points: GeoPoint[], fillStyle: string, strokeStyle: string, lineWidth = 0.65) {
  if (points.length < 3) return
  const unwrappedPoints = unwrapPolygon(points)
  for (const offset of [-360, 0, 360]) {
    context.beginPath()
    unwrappedPoints.forEach((point, index) => {
      const projected = map.latLngToContainerPoint([point.lat, point.lon + offset])
      if (index === 0) context.moveTo(projected.x, projected.y)
      else context.lineTo(projected.x, projected.y)
    })
    context.closePath()
    context.fillStyle = fillStyle
    context.fill()
    context.lineWidth = lineWidth
    context.strokeStyle = strokeStyle
    context.stroke()
  }
}

function drawPolyline(context: CanvasRenderingContext2D, map: L.Map, points: GeoPoint[], strokeStyle: string, lineWidth: number) {
  if (points.length < 2) return
  for (const offset of [-360, 0, 360]) {
    context.beginPath()
    let previousX: number | null = null
    points.forEach((point, index) => {
      const projected = map.latLngToContainerPoint([point.lat, point.lon + offset])
      if (index === 0 || (previousX !== null && Math.abs(projected.x - previousX) > map.getSize().x * 0.45)) {
        context.moveTo(projected.x, projected.y)
      } else {
        context.lineTo(projected.x, projected.y)
      }
      previousX = projected.x
    })
    context.strokeStyle = strokeStyle
    context.lineWidth = lineWidth
    context.lineJoin = 'round'
    context.lineCap = 'round'
    context.stroke()
  }
}

function drawSatellite(context: CanvasRenderingContext2D, map: L.Map, point: GeoPoint) {
  const projected = map.latLngToContainerPoint([point.lat, point.lon])
  context.save()
  context.shadowBlur = 18
  context.shadowColor = '#f59e0b'
  context.fillStyle = '#ffffff'
  context.beginPath()
  context.arc(projected.x, projected.y, 4.5, 0, Math.PI * 2)
  context.fill()
  context.strokeStyle = '#1f2937'
  context.lineWidth = 2
  context.stroke()
  context.restore()
}

function drawOverlay(map: L.Map, canvas: HTMLCanvasElement, snapshot: SimulationSnapshot) {
  const context = prepareCanvas(map, canvas)
  if (!context) return

  const maxDrawnStrips = 14000
  const stride = Math.max(1, Math.ceil(snapshot.coverageStrips.length / maxDrawnStrips))

  for (let index = 0; index < snapshot.coverageStrips.length; index += stride) {
    const strip = snapshot.coverageStrips[index]
    const color = COVERAGE_COLORS[strip.cycle % COVERAGE_COLORS.length]
    if (strip.segments?.length) {
      drawPolygon(context, map, strip.polygon, 'rgba(17, 17, 17, 0.08)', hexToRgba(color, 0.34), 0.45)
      strip.segments.forEach((segment) => drawPolygon(context, map, segment, hexToRgba(color, 0.32), hexToRgba(color, 0.86), 0.85))
    } else {
      drawPolygon(context, map, strip.polygon, hexToRgba(color, 0.34), hexToRgba(color, 0.92), 1.15)
    }
  }

  drawPolygon(context, map, snapshot.liveFootprint, hexToRgba('#ffffff', 0.16), 'rgba(17, 17, 17, 0.95)', 3)
  if (snapshot.liveFootprintSegments.length) {
    snapshot.liveFootprintSegments.forEach((segment) => drawPolygon(context, map, segment, hexToRgba('#a3ff12', 0.24), hexToRgba('#a3ff12', 1), 1.5))
  } else {
    drawPolygon(context, map, snapshot.liveFootprint, hexToRgba('#a3ff12', 0.2), hexToRgba('#a3ff12', 1), 1.8)
  }
  drawPolyline(context, map, snapshot.groundTrack, 'rgba(17, 17, 17, 0.95)', 4)
  drawPolyline(context, map, snapshot.groundTrack, 'rgba(255, 255, 255, 0.96)', 1.8)
  drawSatellite(context, map, { lat: snapshot.satellite.lat, lon: snapshot.satellite.lon })
}

export function MapView({ snapshot }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const snapshotRef = useRef(snapshot)

  useEffect(() => {
    snapshotRef.current = snapshot
    if (mapRef.current && canvasRef.current) drawOverlay(mapRef.current, canvasRef.current, snapshot)
  }, [snapshot])

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, {
      center: [15, 0],
      zoom: 2,
      minZoom: 2,
      maxZoom: 8,
      worldCopyJump: true,
      preferCanvas: true,
      zoomControl: false,
    })

    L.control.zoom({ position: 'bottomright' }).addTo(map)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 8,
      detectRetina: true,
    }).addTo(map)

    const canvas = L.DomUtil.create('canvas', 'coverage-canvas', map.getPanes().overlayPane) as HTMLCanvasElement
    canvasRef.current = canvas
    mapRef.current = map

    const redraw = () => {
      if (canvasRef.current) drawOverlay(map, canvasRef.current, snapshotRef.current)
    }
    map.on('move zoom resize zoomend moveend', redraw)
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false })
      redraw()
    })
    resizeObserver.observe(containerRef.current)
    redraw()

    return () => {
      resizeObserver.disconnect()
      map.off('move zoom resize zoomend moveend', redraw)
      map.remove()
      mapRef.current = null
      canvasRef.current = null
    }
  }, [])

  return (
    <section className="panel map-panel">
      <div className="visual-heading">
        <div>
          <p className="eyebrow">2D coverage view</p>
          <h2 className="label-with-help">Where the sensor has imaged Earth <HelpTip content={<>This map flattens the mission into an easy-to-read coverage history. Each coloured strip is a sensor swath collected along the ground track; colours change when a new repeat cycle begins. The bright green outline is the current footprint, and thin seams appear when a stitched detector array has module gaps. Background reading: <SourceLink href="https://en.wikipedia.org/wiki/Swath_width">swath width</SourceLink>, <SourceLink href="https://en.wikipedia.org/wiki/Ground_track">ground track</SourceLink>, and <SourceLink href="https://landsat.gsfc.nasa.gov/satellites/landsat-9/">NASA Landsat 9</SourceLink>.</>} /></h2>
        </div>
        <span className="map-badge label-with-help">Map context <HelpTip content={<>The 2D map uses OpenStreetMap tiles only as geographic context for countries, coastlines, and landmarks. Orbit propagation, footprint shape, and coverage completion are computed separately with WGS84 geometry. Source: <SourceLink href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</SourceLink>.</>} /></span>
      </div>
      <div className="map-container" ref={containerRef} />
    </section>
  )
}
