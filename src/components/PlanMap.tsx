/**
 * Map of a plan's ideas, numbered by vote rank. Vector tiles come from
 * OpenFreeMap (free, no API key, OpenStreetMap data) and render with
 * MapLibre GL. MapLibre is imported inside the effect so it stays out of the
 * main bundle and never runs during prerender.
 *
 * Clicking a pin calls onSelect with its idea id; clicking empty map clears it.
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

function pinElement(pin: MapPin, selected: boolean, onClick: () => void): HTMLElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.textContent = String(pin.rank)
  el.title = `#${pin.rank} ${pin.title}`
  el.setAttribute('aria-label', `Show ${pin.title}`)
  const size = selected ? 34 : 26
  el.style.cssText =
    `width:${size}px;height:${size}px;border-radius:999px;border:${selected ? 3 : 2}px solid #fff;` +
    `box-shadow:${selected ? '0 0 0 4px rgba(61,129,233,.35),' : ''}0 2px 6px rgba(31,33,64,.35);` +
    `display:flex;align-items:center;justify-content:center;font:700 ${selected ? 14 : 12}px Inter,sans-serif;cursor:pointer;` +
    'transition:width .15s,height .15s;' +
    `background:${pin.top ? '#ffc447' : '#3d81e9'};color:${pin.top ? '#1f2140' : '#fff'}`
  el.addEventListener('click', (e) => {
    e.stopPropagation()
    onClick()
  })
  return el
}

export function PlanMap({
  pins,
  selectedId,
  onSelect,
}: {
  pins: MapPin[]
  selectedId: string | null
  onSelect: (id: string | null) => void
}) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MapLibreMap | null>(null)
  const markers = useRef<Marker[]>([])
  const fittedKey = useRef('')
  const onSelectRef = useRef(onSelect)

  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])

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
        map.current.on('click', () => onSelectRef.current(null))
      }
      for (const m of markers.current) m.remove()
      // Selected pin is added last so it draws above its neighbours.
      const ordered = [...pins].sort((a, b) => Number(a.id === selectedId) - Number(b.id === selectedId))
      markers.current = ordered.map((p) =>
        new maplibregl.Marker({ element: pinElement(p, p.id === selectedId, () => onSelectRef.current(p.id)) })
          .setLngLat([p.lon, p.lat])
          .addTo(map.current!),
      )

      // Re-frame only when the set of pins changes, not on every selection.
      const key = pins.map((p) => `${p.id}:${p.lat},${p.lon}`).join('|')
      if (key !== fittedKey.current) {
        fittedKey.current = key
        if (pins.length === 1) {
          map.current.jumpTo({ center: [pins[0].lon, pins[0].lat], zoom: 14 })
        } else if (pins.length > 1) {
          const bounds = new maplibregl.LngLatBounds()
          for (const p of pins) bounds.extend([p.lon, p.lat])
          map.current.fitBounds(bounds, { padding: 40, maxZoom: 15, duration: 0 })
        }
      }
    })
    return () => {
      cancelled = true
    }
  }, [pins, selectedId])

  useEffect(
    () => () => {
      map.current?.remove()
      map.current = null
    },
    [],
  )

  return <div ref={el} className="h-72 w-full overflow-hidden rounded-xl" aria-label="Map of ideas" />
}
