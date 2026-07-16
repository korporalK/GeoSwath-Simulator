import { useEffect, useRef } from 'react'
import Map from '@arcgis/core/Map'
import SceneView from '@arcgis/core/views/SceneView'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer'
import Graphic from '@arcgis/core/Graphic'
import Point from '@arcgis/core/geometry/Point'
import Polyline from '@arcgis/core/geometry/Polyline'
import Polygon from '@arcgis/core/geometry/Polygon'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol'
import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol'
import PointSymbol3D from '@arcgis/core/symbols/PointSymbol3D'
import IconSymbol3DLayer from '@arcgis/core/symbols/IconSymbol3DLayer'
import TextSymbol from '@arcgis/core/symbols/TextSymbol'
import '@arcgis/core/assets/esri/themes/dark/main.css'

import type { SimulationSnapshot } from '../domain/types'
import { HelpTip, SourceLink } from './Tooltip'

interface GlobeViewProps {
  snapshot: SimulationSnapshot
  satelliteName: string
}

export function GlobeView({ snapshot, satelliteName }: GlobeViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<SceneView | null>(null)
  const graphicsLayerRef = useRef<GraphicsLayer | null>(null)

  // Initialize the 3D SceneView
  useEffect(() => {
    if (!containerRef.current || viewRef.current) return

    const sceneMap = new Map({
      basemap: 'satellite',
    })

    const graphicsLayer = new GraphicsLayer()
    sceneMap.add(graphicsLayer)
    graphicsLayerRef.current = graphicsLayer

    const view = new SceneView({
      container: containerRef.current,
      map: sceneMap,
      camera: {
        position: {
          x: -25, // Longitude
          y: 22,  // Latitude
          z: 24000000, // Elevation in meters (24,000 km)
        },
        heading: 0,
        tilt: 0,
      },
      ui: {
        components: [], // Clean, minimal visual layout matching original dashboard
      },
      environment: {
        lighting: {
          directShadowsEnabled: false,
        },
      },
    })

    viewRef.current = view

    return () => {
      if (viewRef.current) {
        viewRef.current.destroy()
        viewRef.current = null
      }
      graphicsLayerRef.current = null
    }
  }, [])

  // Update graphics when snapshot or satellite parameters change
  useEffect(() => {
    const graphicsLayer = graphicsLayerRef.current
    if (!graphicsLayer) return

    graphicsLayer.removeAll()

    // 1. J2 propagated orbit path
    if (snapshot.orbitPath && snapshot.orbitPath.length > 1) {
      const orbitPolyline = new Polyline({
        paths: [snapshot.orbitPath.map((p) => [p.lon, p.lat, Math.max(0, p.heightKm * 1000)])],
        hasZ: true,
        spatialReference: { wkid: 4326 },
      })
      const orbitGraphic = new Graphic({
        geometry: orbitPolyline,
        symbol: new SimpleLineSymbol({
          color: [255, 140, 0, 0.95], // High-contrast orange (#ff8c00)
          width: 2.6,
        }),
      })
      graphicsLayer.add(orbitGraphic)
    }

    // 2. Ground track polyline
    if (snapshot.groundTrack && snapshot.groundTrack.length > 1) {
      const groundTrackPolyline = new Polyline({
        paths: [snapshot.groundTrack.map((p) => [p.lon, p.lat, 1200])],
        hasZ: true,
        spatialReference: { wkid: 4326 },
      })
      const groundTrackGraphic = new Graphic({
        geometry: groundTrackPolyline,
        symbol: new SimpleLineSymbol({
          color: [255, 255, 255, 0.85], // White line
          width: 2.4,
        }),
      })
      graphicsLayer.add(groundTrackGraphic)
    }

    // 3. Sensor Footprint
    if (snapshot.liveFootprintSegments && snapshot.liveFootprintSegments.length > 0) {
      // Stitched linear detector array with module gaps
      snapshot.liveFootprintSegments.forEach((segment) => {
        if (segment.length >= 3) {
          const poly = new Polygon({
            rings: [segment.map((p) => [p.lon, p.lat, 250])],
            hasZ: true,
            spatialReference: { wkid: 4326 },
          })
          graphicsLayer.add(
            new Graphic({
              geometry: poly,
              symbol: new SimpleFillSymbol({
                color: [163, 255, 18, 0.24], // Translucent active swath green (#a3ff12)
                outline: new SimpleLineSymbol({
                  color: [255, 45, 149, 0.98], // Glowing pink swath edge (#ff2d95)
                  width: 1.8,
                }),
              }),
            }),
          )
        }
      })
    } else if (snapshot.liveFootprint && snapshot.liveFootprint.length >= 3) {
      // Single continuous sensor footprint
      const poly = new Polygon({
        rings: [snapshot.liveFootprint.map((p) => [p.lon, p.lat, 250])],
        hasZ: true,
        spatialReference: { wkid: 4326 },
      })
      graphicsLayer.add(
        new Graphic({
          geometry: poly,
          symbol: new SimpleFillSymbol({
            color: [163, 255, 18, 0.16], // #a3ff12
            outline: new SimpleLineSymbol({
              color: [255, 45, 149, 0.98], // #ff2d95
              width: 2.5,
            }),
          }),
        }),
      )
    }

    // 4. Nadir sensor line (Satellite to subpoint)
    const nadirPolyline = new Polyline({
      paths: [
        [
          [snapshot.satellite.lon, snapshot.satellite.lat, snapshot.satellite.heightKm * 1000],
          [snapshot.satellite.lon, snapshot.satellite.lat, 0],
        ],
      ],
      hasZ: true,
      spatialReference: { wkid: 4326 },
    })
    const nadirGraphic = new Graphic({
      geometry: nadirPolyline,
      symbol: new SimpleLineSymbol({
        color: [255, 242, 0, 0.95], // Glowing yellow nadir line (#fff200)
        width: 3.2,
      }),
    })
    graphicsLayer.add(nadirGraphic)

    // 5. Satellite Location & Text Label
    const satPoint = new Point({
      longitude: snapshot.satellite.lon,
      latitude: snapshot.satellite.lat,
      z: snapshot.satellite.heightKm * 1000,
      spatialReference: { wkid: 4326 },
    })

    const satGraphic = new Graphic({
      geometry: satPoint,
      symbol: new PointSymbol3D({
        symbolLayers: [
          new IconSymbol3DLayer({
            size: 11,
            resource: { primitive: 'circle' },
            material: { color: 'white' },
            outline: { color: '#ff8c00', size: 3 },
          }),
        ],
      }),
    })
    graphicsLayer.add(satGraphic)

    const labelGraphic = new Graphic({
      geometry: satPoint,
      symbol: new TextSymbol({
        color: 'white',
        haloColor: 'black',
        haloSize: '2px',
        text: satelliteName,
        font: {
          size: 13,
          weight: 'bold',
          family: 'sans-serif',
        },
        yoffset: 14,
      }),
    })
    graphicsLayer.add(labelGraphic)
  }, [snapshot, satelliteName])

  return (
    <section className="panel globe-panel">
      <div className="visual-heading">
        <div>
          <p className="eyebrow">3D orbit view</p>
          <h2 className="label-with-help">
            How the satellite moves and points{' '}
            <HelpTip
              content={
                <>
                  This view connects the spacecraft to Earth in 3D. The orange curve is the propagated orbit, the white point is the satellite, the bright line points straight down to nadir, and the glowing footprint is the ground area being imaged right now. The orbit includes the main J2 effect from Earth’s equatorial bulge, which is why real mapping orbits slowly drift instead of repeating perfectly every revolution. Learn more from{' '}
                  <SourceLink href="https://earthobservatory.nasa.gov/features/RemoteSensing">NASA Earth Observatory remote sensing basics</SourceLink> and <SourceLink href="https://en.wikipedia.org/wiki/Nodal_precession">nodal precession</SourceLink>.
                </>
              }
            />
          </h2>
        </div>
        <span className="map-badge label-with-help">
          Real Earth imagery{' '}
          <HelpTip
            content={
              <>
                The globe background uses public Esri World Imagery for visual context, so coastlines, deserts, forests, and cities look more like Earth from space. The simulation calculations still use WGS84 ellipsoid geometry, not the imagery pixels or terrain elevation. Sources:{' '}
                <SourceLink href="https://www.esri.com/en-us/arcgis/products/arcgis-living-atlas/maps/world-imagery">Esri World Imagery</SourceLink> and <SourceLink href="https://earth-info.nga.mil/index.php?dir=wgs84&action=wgs84">NGA WGS 84</SourceLink>.
              </>
            }
          />
        </span>
      </div>
      <div className="globe-container" ref={containerRef} />
    </section>
  )
}
