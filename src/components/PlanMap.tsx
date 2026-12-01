/**
 * Map of a plan's ideas, numbered by vote rank. Vector tiles come from
 * OpenFreeMap (free, no API key, OpenStreetMap data) and render with
 * MapLibre GL. MapLibre is imported inside the effect so it stays out of the
 * main bundle and never runs during prerender.
 */

import { useEffect, useRef } from 'react'
import type { Map as MapLibreMap, Marker } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'

export interface MapPin {
  id: string
  rank: number
  title: string
  lat: number
  lon: number
  top: boolean
}

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'

function pinElement(pin: MapPin): HTMLElement {
  const el = document.createElement('div')
  el.textContent = String(pin.rank)
  el.title = `#${pin.rank} ${pin.title}`
  el.style.cssText =
    'width:26px;height:26px;border-radius:999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(31,33,64,.35);' +
    'display:flex;align-items:center;justify-content:center;font:700 12px Inter,sans-serif;cursor:default;' +
    `background:${pin.top ? '#ffc447' : '#3d81e9'};color:${pin.top ? '#1f2140' : '#fff'}`
  return el
}

export function PlanMap({ pins }: { pins: MapPin[] }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MapLibreMap | null>(null)
  const markers = useRef<Marker[]>([])

  useEffect(() => {
    let cancelled = false
    void import('maplibre-gl').then(({ default: maplibregl }) => {
      if (cancelled || !el.current) return
      if (!map.current) {
        map.current = new maplibregl.Map({
          container: el.current,
          style: STYLE_URL,
          center: [pins[0]?.lon ?? -84.39, pins[0]?.lat ?? 33.75],
          zoom: 11,
          cooperativeGestures: true,
          attributionControl: { compact: true },
        })
        map.current.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left')
      }
      for (const m of markers.current) m.remove()
      markers.current = pins.map((p) =>
        new maplibregl.Marker({ element: pinElement(p) }).setLngLat([p.lon, p.lat]).addTo(map.current!),
      )
      if (pins.length === 1) {
        map.current.jumpTo({ center: [pins[0].lon, pins[0].lat], zoom: 14 })
      } else if (pins.length > 1) {
        const bounds = new maplibregl.LngLatBounds()
        for (const p of pins) bounds.extend([p.lon, p.lat])
        map.current.fitBounds(bounds, { padding: 40, maxZoom: 15, duration: 0 })
      }
    })
    return () => {
      cancelled = true
    }
  }, [pins])

  useEffect(
    () => () => {
      map.current?.remove()
      map.current = null
    },
    [],
  )

  return <div ref={el} className="h-72 w-full overflow-hidden rounded-xl" aria-label="Map of ideas" />
}
