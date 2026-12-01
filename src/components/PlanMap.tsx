/**
 * Map of a plan's ideas, numbered by vote rank. Leaflet touches `window` at
 * import time, so it is loaded inside the effect (this page is client-only,
 * but the dynamic import also keeps it out of the main bundle).
 */

import { useEffect, useRef } from 'react'
import type { Map as LeafletMap, LayerGroup } from 'leaflet'
import 'leaflet/dist/leaflet.css'

export interface MapPin {
  id: string
  rank: number
  title: string
  lat: number
  lon: number
  top: boolean
}

export function PlanMap({ pins }: { pins: MapPin[] }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<LeafletMap | null>(null)
  const layer = useRef<LayerGroup | null>(null)

  useEffect(() => {
    let cancelled = false
    void import('leaflet').then((L) => {
      if (cancelled || !el.current) return
      if (!map.current) {
        map.current = L.map(el.current, { scrollWheelZoom: false })
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 18,
          attribution: '&copy; OpenStreetMap contributors',
        }).addTo(map.current)
        layer.current = L.layerGroup().addTo(map.current)
      }
      layer.current?.clearLayers()
      for (const p of pins) {
        const icon = L.divIcon({
          className: '',
          html: `<div style="width:30px;height:30px;border-radius:999px;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;font:700 13px Inter,sans-serif;background:${p.top ? '#ffc447' : '#3d81e9'};color:${p.top ? '#1f2140' : '#fff'}">${p.rank}</div>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        })
        L.marker([p.lat, p.lon], { icon, title: p.title })
          .bindTooltip(`#${p.rank} ${p.title.replace(/</g, '&lt;')}`)
          .addTo(layer.current!)
      }
      if (pins.length === 1) map.current.setView([pins[0].lat, pins[0].lon], 14)
      else if (pins.length > 1) map.current.fitBounds(L.latLngBounds(pins.map((p) => [p.lat, p.lon])), { padding: [30, 30] })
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

  return <div ref={el} className="h-64 w-full overflow-hidden rounded-xl" aria-label="Map of ideas" />
}
