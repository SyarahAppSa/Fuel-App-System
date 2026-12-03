// خريطة التتبع (Leaflet + خرائط CARTO المبنية على OpenStreetMap)
import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export const STATUS_COLOR = { active: '#079455', stale: '#98a2b3', pending: '#dc6803', off: '#d0d5dd' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function pin({ color = '#000098', label, moving, heading, selected }) {
  const arrow = moving && heading != null ? `<i class="tm-arrow" style="transform:rotate(${heading}deg)"></i>` : '';
  return L.divIcon({ className: 'tm-pin-wrap', iconSize: [0, 0], html: `<div class="tm-pin${selected ? ' sel' : ''}" style="--c:${color}">${arrow}<span class="tm-dot"></span>${label ? `<b class="tm-lbl">${esc(label)}</b>` : ''}</div>` });
}

/**
 * markers: [{ key, lat, lng, color, label, title, moving, heading, selected, onClick }]
 * paths: [{ points: [[lat,lng]], color, dashed, weight }]
 * circles: [{ lat, lng, radius, color, label }]
 * fitKey: يتغير ليعيد ضبط حدود الخريطة على المحتوى
 */
export function TrackMap({ markers = [], paths = [], circles = [], height = 460, fitKey, onMapClick, cursor, focus }) {
  const el = useRef(null); const map = useRef(null); const layer = useRef(null); const fitted = useRef(null);
  const click = useRef(onMapClick); click.current = onMapClick;
  useEffect(() => {
    map.current = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([24.7, 46.7], 9);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', { maxZoom: 19, subdomains: 'abcd', attribution: '© OpenStreetMap © CARTO' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    map.current.on('click', (e) => click.current?.(e.latlng));
    const ro = new ResizeObserver(() => map.current?.invalidateSize()); ro.observe(el.current);
    return () => { ro.disconnect(); map.current.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    const g = layer.current; if (!g) return; g.clearLayers(); const b = [];
    for (const c of circles) { L.circle([c.lat, c.lng], { radius: c.radius, color: c.color || '#000098', weight: 1.5, fillOpacity: 0.08, dashArray: c.dashed ? '4 4' : null }).bindTooltip(esc(c.label || ''), { direction: 'top' }).addTo(g); b.push([c.lat, c.lng]); }
    for (const p of paths) { if (p.points.length < 2) continue; L.polyline(p.points, { color: p.color || '#000098', weight: p.weight || 4, opacity: 0.85, dashArray: p.dashed ? '6 8' : null }).addTo(g); b.push(...p.points); }
    for (const m of markers) {
      if (m.lat == null) continue;
      const mk = L.marker([m.lat, m.lng], { icon: pin(m), zIndexOffset: m.selected ? 1000 : 0 }).addTo(g);
      if (m.title) mk.bindTooltip(m.title, { direction: 'top', offset: [0, -14] });
      if (m.onClick) mk.on('click', m.onClick);
      b.push([m.lat, m.lng]);
    }
    if (fitKey !== fitted.current && b.length) { fitted.current = fitKey; b.length === 1 ? map.current.setView(b[0], 14) : map.current.fitBounds(b, { padding: [40, 40], maxZoom: 15 }); }
  }, [JSON.stringify(markers.map((m) => [m.key, m.lat, m.lng, m.color, m.selected, m.label])), JSON.stringify(paths.map((p) => [p.points.length, p.points[0], p.points[p.points.length - 1], p.color, p.dashed])), JSON.stringify(circles), fitKey]);
  useEffect(() => { if (focus?.lat != null) map.current?.setView([focus.lat, focus.lng], focus.zoom || Math.max(map.current.getZoom(), 13)); }, [focus?.key]);
  return <div ref={el} dir="ltr" className="track-map" style={{ height, cursor: cursor || undefined }} />;
}
