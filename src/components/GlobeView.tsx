import { useEffect, useRef } from 'react'
import {
  CallbackPositionProperty,
  CallbackProperty,
  Cartesian2,
  Cartesian3,
  Color,
  EllipsoidTerrainProvider,
  ImageryLayer,
  LabelStyle,
  PolygonHierarchy,
  PolylineGlowMaterialProperty,
  UrlTemplateImageryProvider,
  VerticalOrigin,
  Viewer,
} from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import type { GeoPoint, SatelliteState, SimulationSnapshot } from '../domain/types'
import { HelpTip, SourceLink } from './Tooltip'

interface GlobeViewProps {
  snapshot: SimulationSnapshot
  satelliteName: string
}

function stateToCartesian(state: SatelliteState) {
  return Cartesian3.fromDegrees(state.lon, state.lat, Math.max(0, state.heightKm * 1000))
}

function pointToSurface(point: GeoPoint, heightMeters = 0) {
  return Cartesian3.fromDegrees(point.lon, point.lat, heightMeters)
}

function pointsToSurface(points: GeoPoint[], heightMeters = 0) {
  return points.map((point) => pointToSurface(point, heightMeters))
}

function closedPolyline(positions: Cartesian3[]) {
  if (positions.length < 2) return positions
  return [...positions, positions[0]]
}

export function GlobeView({ snapshot, satelliteName }: GlobeViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewerRef = useRef<Viewer | null>(null)
  const satellitePositionRef = useRef(stateToCartesian(snapshot.satellite))
  const subpointPositionRef = useRef(pointToSurface({ lat: snapshot.satellite.lat, lon: snapshot.satellite.lon }))
  const orbitPositionsRef = useRef(snapshot.orbitPath.map(stateToCartesian))
  const groundTrackPositionsRef = useRef(pointsToSurface(snapshot.groundTrack, 1200))
  const footprintPositionsRef = useRef(pointsToSurface(snapshot.liveFootprint, 250))
  const labelTextRef = useRef(satelliteName)

  useEffect(() => {
    satellitePositionRef.current = stateToCartesian(snapshot.satellite)
    subpointPositionRef.current = pointToSurface({ lat: snapshot.satellite.lat, lon: snapshot.satellite.lon })
    orbitPositionsRef.current = snapshot.orbitPath.map(stateToCartesian)
    groundTrackPositionsRef.current = pointsToSurface(snapshot.groundTrack, 1200)
    footprintPositionsRef.current = pointsToSurface(snapshot.liveFootprint, 250)
    labelTextRef.current = satelliteName
    viewerRef.current?.scene.requestRender()
  }, [satelliteName, snapshot])

  useEffect(() => {
    if (!containerRef.current || viewerRef.current) return

    const satelliteImageryProvider = new UrlTemplateImageryProvider({
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      credit: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
      maximumLevel: 19,
    })

    const viewer = new Viewer(containerRef.current, {
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      fullscreenButton: false,
      geocoder: false,
      homeButton: false,
      infoBox: false,
      sceneModePicker: false,
      selectionIndicator: false,
      navigationHelpButton: false,
      scene3DOnly: true,
      shouldAnimate: true,
      terrainProvider: new EllipsoidTerrainProvider(),
      baseLayer: new ImageryLayer(satelliteImageryProvider),
      targetFrameRate: 45,
      useBrowserRecommendedResolution: true,
    })

    viewer.scene.globe.enableLighting = true
    viewer.scene.globe.depthTestAgainstTerrain = false
    viewer.camera.setView({ destination: Cartesian3.fromDegrees(-25, 22, 24_000_000) })

    viewer.entities.add({
      name: 'J2 propagated orbit path',
      polyline: {
        positions: new CallbackProperty(() => orbitPositionsRef.current, false),
        width: 2.6,
        material: new PolylineGlowMaterialProperty({ glowPower: 0.24, color: Color.fromCssColorString('#ff8c00').withAlpha(0.98) }),
      },
    })

    viewer.entities.add({
      name: 'Ground track',
      polyline: {
        positions: new CallbackProperty(() => groundTrackPositionsRef.current, false),
        width: 2.4,
        material: Color.WHITE.withAlpha(0.9),
      },
    })

    viewer.entities.add({
      name: 'Sensor footprint',
      polygon: {
        hierarchy: new CallbackProperty(() => new PolygonHierarchy(footprintPositionsRef.current), false),
        material: Color.fromCssColorString('#a3ff12').withAlpha(0.16),
        outline: false,
      },
    })

    viewer.entities.add({
      name: 'Glowing swath footprint halo',
      polyline: {
        positions: new CallbackProperty(() => closedPolyline(footprintPositionsRef.current), false),
        width: 8,
        material: new PolylineGlowMaterialProperty({
          glowPower: 0.38,
          color: Color.fromCssColorString('#ff2d95').withAlpha(0.98),
        }),
      },
    })

    viewer.entities.add({
      name: 'High contrast swath footprint edge',
      polyline: {
        positions: new CallbackProperty(() => closedPolyline(footprintPositionsRef.current), false),
        width: 2.8,
        material: Color.fromCssColorString('#fff200').withAlpha(1),
      },
    })

    viewer.entities.add({
      name: 'Nadir sensor line',
      polyline: {
        positions: new CallbackProperty(() => [satellitePositionRef.current, subpointPositionRef.current], false),
        width: 3.2,
        material: new PolylineGlowMaterialProperty({
          glowPower: 0.26,
          color: Color.fromCssColorString('#fff200').withAlpha(0.95),
        }),
      },
    })

    viewer.entities.add({
      name: 'Satellite',
      position: new CallbackPositionProperty(() => satellitePositionRef.current, false),
      point: {
        pixelSize: 11,
        color: Color.WHITE,
        outlineColor: Color.fromCssColorString('#ff8c00'),
        outlineWidth: 3,
      },
      label: {
        text: new CallbackProperty(() => labelTextRef.current, false),
        font: '600 13px Inter, system-ui, sans-serif',
        fillColor: Color.WHITE,
        outlineColor: Color.BLACK,
        outlineWidth: 3,
        style: LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: VerticalOrigin.BOTTOM,
        pixelOffset: new Cartesian2(0, -18),
      },
    })

    viewerRef.current = viewer

    const resizeObserver = new ResizeObserver(() => {
      viewer.resize()
      viewer.scene.requestRender()
    })
    resizeObserver.observe(containerRef.current)

    return () => {
      resizeObserver.disconnect()
      viewer.destroy()
      viewerRef.current = null
    }
  }, [])

  return (
    <section className="panel globe-panel">
      <div className="visual-heading">
        <div>
          <p className="eyebrow">3D orbit view</p>
          <h2 className="label-with-help">How the satellite moves and points <HelpTip content={<>This view connects the spacecraft to Earth in 3D. The orange curve is the propagated orbit, the white point is the satellite, the bright line points straight down to nadir, and the glowing footprint is the ground area being imaged right now. The orbit includes the main J2 effect from Earth’s equatorial bulge, which is why real mapping orbits slowly drift instead of repeating perfectly every revolution. Learn more from <SourceLink href="https://earthobservatory.nasa.gov/features/RemoteSensing">NASA Earth Observatory remote sensing basics</SourceLink> and <SourceLink href="https://en.wikipedia.org/wiki/Nodal_precession">nodal precession</SourceLink>.</>} /></h2>
        </div>
        <span className="map-badge label-with-help">Real Earth imagery <HelpTip content={<>The globe background uses public Esri World Imagery for visual context, so coastlines, deserts, forests, and cities look more like Earth from space. The simulation calculations still use WGS84 ellipsoid geometry, not the imagery pixels or terrain elevation. Sources: <SourceLink href="https://www.esri.com/en-us/arcgis/products/arcgis-living-atlas/maps/world-imagery">Esri World Imagery</SourceLink> and <SourceLink href="https://earth-info.nga.mil/index.php?dir=wgs84&action=wgs84">NGA WGS 84</SourceLink>.</>} /></span>
      </div>
      <div className="globe-container" ref={containerRef} />
    </section>
  )
}
