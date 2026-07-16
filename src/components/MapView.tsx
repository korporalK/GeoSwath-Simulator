import { useEffect, useRef } from 'react'
import Map from '@arcgis/core/Map'
import MapViewClass from '@arcgis/core/views/MapView'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer'
import Graphic from '@arcgis/core/Graphic'
import Point from '@arcgis/core/geometry/Point'
import Polyline from '@arcgis/core/geometry/Polyline'
import Polygon from '@arcgis/core/geometry/Polygon'
import Zoom from '@arcgis/core/widgets/Zoom'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol'
import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol'

import { COVERAGE_COLORS } from '../domain/coverage'
import type { GeoPoint, SimulationSnapshot } from '../domain/types'
import { HelpTip, SourceLink } from './Tooltip'

interface MapViewProps {
  snapshot: SimulationSnapshot
}

function hexToRgba(hex: string, alpha: number): [number, number, number, number] {
  const value = hex.replace('#', '')
  const red = parseInt(value.slice(0, 2), 16)
  const green = parseInt(value.slice(2, 4), 16)
  const blueChannel = parseInt(value.slice(4, 6), 16)
  return [red, green, blueChannel, alpha]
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

export function MapView({ snapshot }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<MapViewClass | null>(null)
  const historicalStripsLayerRef = useRef<GraphicsLayer | null>(null)
  const activeLayerRef = useRef<GraphicsLayer | null>(null)
  const lastRenderedIndexRef = useRef<number>(0)

  // Initialize the 2D MapView
  useEffect(() => {
    if (!containerRef.current || viewRef.current) return

    const map2d = new Map({
      basemap: 'dark-gray-vector', // Elegant high-contrast dark theme matching the dashboard
    })

    const historicalStripsLayer = new GraphicsLayer()
    const activeLayer = new GraphicsLayer()

    map2d.add(historicalStripsLayer)
    map2d.add(activeLayer)

    historicalStripsLayerRef.current = historicalStripsLayer
    activeLayerRef.current = activeLayer

    const view = new MapViewClass({
      container: containerRef.current,
      map: map2d,
      center: [0, 15],
      zoom: 2,
      constraints: {
        minZoom: 2,
        maxZoom: 8,
      },
      ui: {
        components: [], // Remove standard top-left zoom for custom bottom-right zoom
      },
    })

    // Custom Zoom widget placement matching Leaflet
    const zoomWidget = new Zoom({ view })
    view.ui.add(zoomWidget, 'bottom-right')

    viewRef.current = view

    return () => {
      if (viewRef.current) {
        viewRef.current.destroy()
        viewRef.current = null
      }
      historicalStripsLayerRef.current = null
      activeLayerRef.current = null
      lastRenderedIndexRef.current = 0
    }
  }, [])

  // Process dynamic/incremental graphic updates
  useEffect(() => {
    const historicalStripsLayer = historicalStripsLayerRef.current
    const activeLayer = activeLayerRef.current
    if (!historicalStripsLayer || !activeLayer) return

    // 1. Check for simulation reset
    if (snapshot.coverageStrips.length === 0) {
      historicalStripsLayer.removeAll()
      lastRenderedIndexRef.current = 0
    }

    // 2. Incrementally draw newly added historic coverage strips (O(1) amortized)
    const totalStrips = snapshot.coverageStrips.length
    const startIndex = lastRenderedIndexRef.current

    if (totalStrips > startIndex) {
      const newGraphics: Graphic[] = []

      for (let i = startIndex; i < totalStrips; i++) {
        const strip = snapshot.coverageStrips[i]
        const colorHex = COVERAGE_COLORS[strip.cycle % COVERAGE_COLORS.length]

        if (strip.segments && strip.segments.length > 0) {
          // Stitched segments with camera/detector gaps
          // Underlying swath background poly (faint dark fill)
          if (strip.polygon.length >= 3) {
            const bgRing = unwrapPolygon(strip.polygon).map((p) => [p.lon, p.lat])
            const bgPoly = new Polygon({
              rings: [bgRing],
              spatialReference: { wkid: 4326 },
            })
            newGraphics.push(
              new Graphic({
                geometry: bgPoly,
                symbol: new SimpleFillSymbol({
                  color: [17, 17, 17, 0.08],
                  outline: new SimpleLineSymbol({
                    color: hexToRgba(colorHex, 0.34),
                    width: 0.45,
                  }),
                }),
              }),
            )
          }

          // Render active individual modules/segments
          strip.segments.forEach((segment) => {
            if (segment.length >= 3) {
              const ring = unwrapPolygon(segment).map((p) => [p.lon, p.lat])
              const segPoly = new Polygon({
                rings: [ring],
                spatialReference: { wkid: 4326 },
              })
              newGraphics.push(
                new Graphic({
                  geometry: segPoly,
                  symbol: new SimpleFillSymbol({
                    color: hexToRgba(colorHex, 0.32),
                    outline: new SimpleLineSymbol({
                      color: hexToRgba(colorHex, 0.86),
                      width: 0.85,
                    }),
                  }),
                }),
              )
            }
          })
        } else {
          // Regular unified sensor swath
          if (strip.polygon.length >= 3) {
            const ring = unwrapPolygon(strip.polygon).map((p) => [p.lon, p.lat])
            const poly = new Polygon({
              rings: [ring],
              spatialReference: { wkid: 4326 },
            })
            newGraphics.push(
              new Graphic({
                geometry: poly,
                symbol: new SimpleFillSymbol({
                  color: hexToRgba(colorHex, 0.34),
                  outline: new SimpleLineSymbol({
                    color: hexToRgba(colorHex, 0.92),
                    width: 1.15,
                  }),
                }),
              }),
            )
          }
        }
      }

      // Add all new batch-created graphics to the historical layer at once
      historicalStripsLayer.addMany(newGraphics)
      lastRenderedIndexRef.current = totalStrips
    }

    // 3. Re-draw highly dynamic live elements (active satellite, active footprint, active ground track)
    activeLayer.removeAll()

    // Active Ground Track (Black outline + White inner polyline)
    if (snapshot.groundTrack && snapshot.groundTrack.length > 1) {
      const trackPath = snapshot.groundTrack.map((p) => [p.lon, p.lat])
      const trackPolyline = new Polyline({
        paths: [trackPath],
        spatialReference: { wkid: 4326 },
      })

      // Ground Track outer high contrast outline
      activeLayer.add(
        new Graphic({
          geometry: trackPolyline,
          symbol: new SimpleLineSymbol({
            color: [17, 17, 17, 0.95],
            width: 4,
          }),
        }),
      )

      // Ground Track inner dashed/continuous line
      activeLayer.add(
        new Graphic({
          geometry: trackPolyline,
          symbol: new SimpleLineSymbol({
            color: [255, 255, 255, 0.96],
            width: 1.8,
          }),
        }),
      )
    }

    // Active Sensor Footprint (Glowing Neon Green)
    if (snapshot.liveFootprintSegments && snapshot.liveFootprintSegments.length > 0) {
      // Background outline shape
      if (snapshot.liveFootprint.length >= 3) {
        const bgRing = unwrapPolygon(snapshot.liveFootprint).map((p) => [p.lon, p.lat])
        const bgPoly = new Polygon({
          rings: [bgRing],
          spatialReference: { wkid: 4326 },
        })
        activeLayer.add(
          new Graphic({
            geometry: bgPoly,
            symbol: new SimpleFillSymbol({
              color: [255, 255, 255, 0.16],
              outline: new SimpleLineSymbol({
                color: [17, 17, 17, 0.95],
                width: 3,
              }),
            }),
          }),
        )
      }

      // Individual active segments
      snapshot.liveFootprintSegments.forEach((segment) => {
        if (segment.length >= 3) {
          const ring = unwrapPolygon(segment).map((p) => [p.lon, p.lat])
          const segPoly = new Polygon({
            rings: [ring],
            spatialReference: { wkid: 4326 },
          })
          activeLayer.add(
            new Graphic({
              geometry: segPoly,
              symbol: new SimpleFillSymbol({
                color: [163, 255, 18, 0.24],
                outline: new SimpleLineSymbol({
                  color: [163, 255, 18, 1],
                  width: 1.5,
                }),
              }),
            }),
          )
        }
      })
    } else if (snapshot.liveFootprint && snapshot.liveFootprint.length >= 3) {
      const ring = unwrapPolygon(snapshot.liveFootprint).map((p) => [p.lon, p.lat])
      const poly = new Polygon({
        rings: [ring],
        spatialReference: { wkid: 4326 },
      })
      activeLayer.add(
        new Graphic({
          geometry: poly,
          symbol: new SimpleFillSymbol({
            color: [163, 255, 18, 0.2],
            outline: new SimpleLineSymbol({
              color: [163, 255, 18, 1],
              width: 1.8,
            }),
          }),
        }),
      )
    }

    // Active Satellite Location Point Graphic
    const satPoint = new Point({
      longitude: snapshot.satellite.lon,
      latitude: snapshot.satellite.lat,
      spatialReference: { wkid: 4326 },
    })
    activeLayer.add(
      new Graphic({
        geometry: satPoint,
        symbol: new SimpleMarkerSymbol({
          style: 'circle',
          color: 'white',
          size: '9px',
          outline: new SimpleLineSymbol({
            color: '#1f2937',
            width: 2,
          }),
        }),
      }),
    )
  }, [snapshot])

  return (
    <section className="panel map-panel">
      <div className="visual-heading">
        <div>
          <p className="eyebrow">2D coverage view</p>
          <h2 className="label-with-help">
            Where the sensor has imaged Earth{' '}
            <HelpTip
              content={
                <>
                  This map flattens the mission into an easy-to-read coverage history. Each coloured strip is a sensor swath collected along the ground track; colours change when a new repeat cycle begins. The bright green outline is the current footprint, and thin seams appear when a stitched detector array has module gaps. Background reading:{' '}
                  <SourceLink href="https://en.wikipedia.org/wiki/Swath_width">swath width</SourceLink>,{' '}
                  <SourceLink href="https://en.wikipedia.org/wiki/Ground_track">ground track</SourceLink>, and{' '}
                  <SourceLink href="https://landsat.gsfc.nasa.gov/satellites/landsat-9/">NASA Landsat 9</SourceLink>.
                </>
              }
            />
          </h2>
        </div>
        <span className="map-badge label-with-help">
          ArcGIS Map Context{' '}
          <HelpTip
            content={
              <>
                The 2D map uses Esri ArcGIS Vector Tiles as a high-contrast backdrop for countries, coastlines, and landmarks. Orbit propagation, footprint shape, and coverage completion are computed separately with WGS84 geometry.{' '}
                Source:{' '}
                <SourceLink href="https://www.esri.com/en-us/arcgis/products/arcgis-living-atlas">Esri Living Atlas</SourceLink>.
              </>
            }
          />
        </span>
      </div>
      <div className="map-container" ref={containerRef} />
    </section>
  )
}
