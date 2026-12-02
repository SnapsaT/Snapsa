// SnapsaLocation.jsx — everything for sharing a location inside a chat, in ONE file.
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { MapPin, X, Navigation, Crosshair, ChevronLeft, Search, Layers } from 'lucide-react';

const C = { pink: '#FF2D95', dark: '#07030F', card: '#150B28', border: 'rgba(180,76,255,0.30)', gray: '#A59BC4', cyan: '#38f3ff', violet: '#b44cff' };
const MB = (() => { try { return import.meta.env.VITE_MAPBOX_TOKEN || ''; } catch { return ''; } })();

export const parseLoc = (t) => { try { const o = JSON.parse(t); return o && o.v === 1 ? o : null; } catch { return null; } };

/* ───────────────────────── GPS helpers ───────────────────────── */
const isNative = () => { try { return !!window.Capacitor?.isNativePlatform?.(); } catch { return false; } };
const fromCoords = (c) => ({
  lat: c.latitude, lng: c.longitude, acc: Math.round(c.accuracy || 0),
  hd: typeof c.heading === 'number' && !Number.isNaN(c.heading) ? Math.round(c.heading) : null,
  sp: typeof c.speed === 'number' && !Number.isNaN(c.speed) ? Math.max(0, c.speed) : null,
  ts: Date.now(),
});
export const gpsMessage = (e) => {
  const m = String(e?.message || e || '').toLowerCase();
  if (e?.code === 1 || m.includes('denied') || m.includes('permission')) return 'Location permission is off. Turn it on for Snapsa in your phone settings.';
  if (m.includes('unsupported')) return 'This device cannot share location.';
  if (e?.code === 2 || m.includes('disabled') || m.includes('services')) return 'GPS looks switched off. Turn on your phone location and try again.';
  return 'Could not get your location. Move to an open area and try again.';
};
export async function getPos({ high = true, timeout = 15000, maximumAge = 5000 } = {}) {
  if (isNative()) {
    let pluginLoaded = false;
    try {
      const { Geolocation } = await import('@capacitor/geolocation');
      pluginLoaded = true;
      let p = await Geolocation.checkPermissions();
      if (p.location !== 'granted' && p.coarseLocation !== 'granted') p = await Geolocation.requestPermissions();
      if (p.location === 'denied' && p.coarseLocation === 'denied') throw new Error('denied');
      // If the user only granted Approximate (coarseLocation), don't force highAccuracy if it fails
      const wantHigh = high && p.location === 'granted';
      const r = await Geolocation.getCurrentPosition({ enableHighAccuracy: wantHigh, timeout, maximumAge });
      return fromCoords(r.coords);
    } catch (e) {
      if (pluginLoaded) throw e;
    }
  }
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('unsupported'));
    navigator.geolocation.getCurrentPosition((p) => res(fromCoords(p.coords)), rej, { enableHighAccuracy: high, timeout, maximumAge });
  });
}
async function watchPos(cb) {
  if (isNative()) {
    try {
      const { Geolocation } = await import('@capacitor/geolocation');
      const id = await Geolocation.watchPosition({ enableHighAccuracy: true, timeout: 20000, maximumAge: 3000 }, (pos) => { if (pos?.coords) cb(fromCoords(pos.coords)); });
      return () => { try { Geolocation.clearWatch({ id }); } catch {} };
    } catch {}
  }
  if (!navigator.geolocation) return () => {};
  const id = navigator.geolocation.watchPosition((p) => cb(fromCoords(p.coords)), () => {}, { enableHighAccuracy: true, timeout: 20000, maximumAge: 3000 });
  return () => navigator.geolocation.clearWatch(id);
}

const distM = (a, b) => {
  const R = 6371000, rad = (x) => x * Math.PI / 180, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const fmtM = (m) => m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : m < 10000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`;
const fmtT = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim(); };
const ago = (ms) => { const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); return s < 10 ? 'just now' : s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`; };
const left = (until) => { const m = Math.max(0, Math.ceil((until - Date.now()) / 60000)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min left` : `${m} min left`; };

/* ───────────────────────── place search, address and route services ───────────────────────── */
async function jget(url) { try { const r = await fetch(url); return r.ok ? await r.json() : null; } catch { return null; } }
const photonAddr = (p = {}) => [p.name, [p.street, p.housenumber].filter(Boolean).join(' '), p.city || p.district, p.country].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ');
export async function searchPlaces(q, near) {
  if (!q || q.trim().length < 2) return [];
  if (MB) {
    const d = await jget(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?access_token=${MB}&limit=6&autocomplete=true${near ? `&proximity=${near.lng},${near.lat}` : ''}`);
    if (d?.features) return d.features.map((f) => ({ id: f.id, name: f.text || f.place_name, address: f.place_name, lng: f.center[0], lat: f.center[1] }));
  }
  const d = await jget(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6${near ? `&lat=${near.lat}&lon=${near.lng}` : ''}`);
  return (d?.features || []).map((f, i) => ({ id: `${f.properties?.osm_id || i}_${i}`, name: f.properties?.name || photonAddr(f.properties), address: photonAddr(f.properties), lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
}
export async function reverseGeocode(lat, lng) {
  const fallback = { name: 'Dropped pin', address: `${lat.toFixed(5)}, ${lng.toFixed(5)}` };
  if (MB) {
    const d = await jget(`https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${MB}&limit=1`);
    const f = d?.features?.[0];
    if (f) return { name: f.text || fallback.name, address: f.place_name };
  }
  const d = await jget(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`);
  const p = d?.features?.[0]?.properties; return p ? { name: p.name || p.street || fallback.name, address: photonAddr(p) || fallback.address } : fallback;
}
async function fetchRoute(from, to) {
  if (MB) {
    const d = await jget(`https://api.mapbox.com/directions/v5/mapbox/driving/${from.lng},${from.lat};${to.lng},${to.lat}?geometries=geojson&overview=full&access_token=${MB}`);
    const r = d?.routes?.[0];
    if (r) return { meters: r.distance, seconds: r.duration, pts: (r.geometry?.coordinates || []).map(([lng, lat]) => ({ lat, lng })) };
  }
  const d = await jget(`https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`);
  const r = d?.routes?.[0];
  return r ? { meters: r.distance, seconds: r.duration, pts: (r.geometry?.coordinates || []).map(([lng, lat]) => ({ lat, lng })) } : null;
}
const goNav = (lat, lng, label = 'Destination') => {
  try {
    if (isNative()) {
      const w = window.open(`geo:${lat},${lng}?q=${lat},${lng}(${encodeURIComponent(label)})`, '_system');
      if (!w) window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, '_system');
    } else {
      window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, '_blank', 'noopener,noreferrer');
    }
  } catch {}
};

/* ───────────────────────── live sharing engine (runs while the app is open) ───────────────────────── */
const shares = new Map();   // messageId -> { until, name, stopWatch, timer }
const notify = () => { try { window.dispatchEvent(new CustomEvent('snapsa:liveShares', { detail: { count: shares.size } })); } catch {} };
export const getLiveShares = () => [...shares.entries()].map(([id, s]) => ({ id, until: s.until, name: s.name }));

function clearAllLiveShares() {
  for (const s of shares.values()) {
    try { s.stopWatch && s.stopWatch(); } catch {}
    clearTimeout(s.timer);
  }
  if (shares.size) { shares.clear(); notify(); }
}
if (typeof window !== 'undefined') {
  window.addEventListener('snapsa:logout', clearAllLiveShares);
  window.addEventListener('snapsa:forceLogout', clearAllLiveShares);
}

export async function startLiveShare({ snapFetch, messageId, until, name }) {
  const id = String(messageId);
  if (shares.has(id)) return;
  let lastSent = 0, ended = false;
  const finish = () => {
    if (ended) return; ended = true;
    const s = shares.get(id); if (s) { try { s.stopWatch && s.stopWatch(); } catch {} clearTimeout(s.timer); shares.delete(id); }
    notify();
  };
  const entry = { until, name, stopWatch: null, timer: setTimeout(finish, Math.max(1000, until - Date.now())) };
  shares.set(id, entry); notify();
  entry.stopWatch = await watchPos((p) => {
    if (ended || Date.now() - lastSent < 4000) return;
    lastSent = Date.now();
    snapFetch(`/snapsa/location/live/${id}`, { method: 'POST', body: JSON.stringify({ lat: p.lat, lng: p.lng, acc: p.acc, heading: p.hd, speed: p.sp }) })
      .then((r) => { if (r.status === 404 || r.status === 410 || r.status === 401) finish(); }).catch(() => {});
  });
  if (ended) { try { entry.stopWatch && entry.stopWatch(); } catch {} }
}
export async function stopLiveShare({ snapFetch, messageId }) {
  const id = String(messageId), s = shares.get(id);
  if (s) { try { s.stopWatch && s.stopWatch(); } catch {} clearTimeout(s.timer); shares.delete(id); notify(); }
  try { await snapFetch(`/snapsa/location/live/${id}/stop`, { method: 'POST', body: '{}' }); } catch {}
}

export function LiveShareBanner({ snapFetch }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const h = () => tick((x) => x + 1), i = setInterval(h, 20000);
    window.addEventListener('snapsa:liveShares', h);
    return () => { window.removeEventListener('snapsa:liveShares', h); clearInterval(i); };
  }, []);
  const list = getLiveShares();
  if (!list.length) return null;
  return (
    <div style={{ position: 'fixed', top: 'calc(8px + env(safe-area-inset-top,0px))', left: 10, right: 10, zIndex: 9200, display: 'flex', flexDirection: 'column', gap: 6, pointerEvents: 'none' }}>
      {list.map((s) => (
        <div key={s.id} style={{ pointerEvents: 'auto', margin: '0 auto', maxWidth: 420, width: '100%', background: 'rgba(21,11,40,.96)', border: `1px solid ${C.cyan}66`, borderRadius: 14, padding: '8px 10px 8px 12px', display: 'flex', alignItems: 'center', gap: 9, boxShadow: '0 6px 24px rgba(0,0,0,.5)' }}>
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: C.cyan, boxShadow: `0 0 10px ${C.cyan}`, animation: 'snapsaLocPulse 1.4s ease-in-out infinite', flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 0, color: 'white', fontSize: 12.5, lineHeight: 1.25 }}>
            Sharing your live location{s.name ? <> with <b>{s.name}</b></> : null}
            <span style={{ display: 'block', color: C.gray, fontSize: 11 }}>{left(s.until)} · keep Snapsa open</span>
          </span>
          <button onClick={() => stopLiveShare({ snapFetch, messageId: s.id })} style={{ background: C.pink, border: 'none', borderRadius: 999, color: 'white', fontWeight: 800, fontSize: 12, padding: '7px 13px', cursor: 'pointer' }}>Stop</button>
        </div>
      ))}
      <style>{`@keyframes snapsaLocPulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(.75)}}`}</style>
    </div>
  );
}

/* ───────────────────────── map tiles + flat preview ───────────────────────── */
export const tileXY = (lat, lng, z) => { const n = 2 ** z, r = lat * Math.PI / 180; return [(lng + 180) / 360 * n, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n]; };
const tileLL = (X, Y, z) => { const n = 2 ** z; return { lng: X / n * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / n))) * 180 / Math.PI }; };
const mpp = (lat, z) => 156543.03392 * Math.cos(lat * Math.PI / 180) / 2 ** z;
const darkTileUrl = (z, x, y) => `https://${'abcd'[(x + y) & 3]}.basemaps.cartocdn.com/dark_all/${z}/${x}/${y}.png`;
const esriSatUrl = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
const tileUrl = (z, x, y, sat) => sat
  ? (MB
      ? `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/tiles/256/${z}/${x}/${y}@2x?access_token=${MB}`
      : esriSatUrl(z, x, y))
  : darkTileUrl(z, x, y);

export function MapPreview({ lat, lng, soft, radius = 0, w = 232, h = 132, dim = false, sat = false }) {
  const z = soft ? 14 : 16, n = 2 ** z, [X, Y] = tileXY(lat, lng, z);
  const xs = [Math.floor(X) - 1, Math.floor(X), Math.floor(X) + 1];
  const ys = [Math.floor(Y) - 1, Math.floor(Y), Math.floor(Y) + 1].filter((ty) => ty >= 0 && ty < n);
  const rPx = soft && radius ? Math.min(90, radius / mpp(lat, z)) : 0;
  return (
    <div style={{ position: 'relative', width: w, height: h, borderRadius: 12, overflow: 'hidden', background: '#0d1226', perspective: 420 }}>
      <div style={{ position: 'absolute', inset: 0, transform: 'rotateX(38deg) scale(1.55)', transformOrigin: '50% 62%', filter: dim ? 'grayscale(1) brightness(.6)' : 'none' }}>
        {xs.flatMap((tx) => ys.map((ty) => {
          const wx = ((tx % n) + n) % n;
          return (
            <img key={`${tx}_${ty}_${sat ? 's' : 'd'}`} alt="" draggable={false} crossOrigin="anonymous" src={tileUrl(z, wx, ty, sat)}
              onError={(e) => {
                if (sat && MB && !e.currentTarget.dataset.fb) {
                  e.currentTarget.dataset.fb = '1';
                  e.currentTarget.src = esriSatUrl(z, wx, ty);
                }
              }}
              style={{ position: 'absolute', width: 256, height: 256, left: w / 2 + (tx - X) * 256, top: h / 2 + (ty - Y) * 256 }} />
          );
        }))}
        {rPx > 0 && <div style={{ position: 'absolute', left: w / 2 - rPx, top: h / 2 - rPx, width: rPx * 2, height: rPx * 2, borderRadius: '50%', background: 'rgba(180,76,255,.28)', border: '1.5px solid rgba(197,139,255,.8)' }} />}
      </div>
      {!soft && !dim && <div style={{ position: 'absolute', left: w / 2 - 9, top: h / 2 - 26, width: 18, height: 26, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ width: 16, height: 16, borderRadius: '50% 50% 50% 0', transform: 'rotate(-45deg)', background: C.pink, boxShadow: `0 0 14px ${C.pink}`, border: '2px solid white' }} />
      </div>}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(5,2,10,.35) 0%, rgba(5,2,10,0) 40%, rgba(5,2,10,.4) 100%)', pointerEvents: 'none' }} />
    </div>
  );
}

/* ───────────────────────── the 3D map ───────────────────────── */
function Tile({ url, fallbackUrl, position, onPick }) {
  const [tex, setTex] = useState(null);
  useEffect(() => {
    let dead = false, t0 = null;
    const l = new THREE.TextureLoader(); l.setCrossOrigin('anonymous');
    const loadTex = (src, allowFallback) => {
      l.load(
        src,
        (t) => { if (dead) { t.dispose(); return; } t0 = t; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; setTex(t); },
        undefined,
        () => { if (!dead && allowFallback && fallbackUrl && fallbackUrl !== src) loadTex(fallbackUrl, false); }
      );
    };
    loadTex(url, true);
    return () => { dead = true; if (t0) t0.dispose(); };
  }, [url, fallbackUrl]);
  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} onClick={onPick ? (e) => { if (e.delta > 6) return; e.stopPropagation(); onPick(e.point); } : undefined}>
      <planeGeometry args={[1.003, 1.003]} />
      <meshBasicMaterial map={tex || null} color={tex ? '#ffffff' : '#0d1226'} toneMapped={false} />
    </mesh>
  );
}
function Pin({ target, color, soft }) {
  const g = useRef(), crystal = useRef(), r1 = useRef(), r2 = useRef();
  useFrame((s, dt) => {
    const t = s.clock.elapsedTime;
    if (g.current) g.current.position.lerp(target, Math.min(1, dt * 3));
    if (crystal.current) { crystal.current.rotation.y = t * 0.9; crystal.current.position.y = 0.36 + Math.sin(t * 2) * 0.03; }
    [r1, r2].forEach((r, i) => { if (!r.current) return; const k = (t * 0.45 + i * 0.5) % 1; r.current.scale.setScalar(0.25 + k * 1.3); r.current.material.opacity = 0.7 * (1 - k); });
  });
  return (
    <group ref={g}>
      {!soft && (<>
        <mesh ref={crystal} position={[0, 0.36, 0]}><octahedronGeometry args={[0.1, 0]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
        <mesh position={[0, 0.2, 0]}><cylinderGeometry args={[0.012, 0.1, 0.4, 16, 1, true]} /><meshBasicMaterial color={color} transparent opacity={0.25} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} /></mesh>
      </>)}
      <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.045, 24]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
      {[r1, r2].map((r, i) => (
        <mesh key={i} ref={r} position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.46, 0.5, 48]} /><meshBasicMaterial color={color} transparent opacity={0.5} depthWrite={false} side={THREE.DoubleSide} /></mesh>
      ))}
    </group>
  );
}
function PathLine({ pts, color }) {
  const mesh = useMemo(() => {
    if (!pts || pts.length < 2) return null;
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, 0.012, p.z)));
    return new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(240, pts.length * 3), 0.007, 6, false), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
  }, [pts, color]);
  return mesh ? <primitive object={mesh} /> : null;
}
function Scene({ anchor, z, pin, radiusUnits, soft, me, route, trail, sat, onPick }) {
  const [AX, AY] = useMemo(() => tileXY(anchor.lat, anchor.lng, z), [anchor.lat, anchor.lng, z]);
  const cx = Math.floor(AX), cy = Math.floor(AY), n = 2 ** z;
  const toW = (p) => { const [x, y] = tileXY(p.lat, p.lng, z); return new THREE.Vector3(x - AX, 0, y - AY); };
  const tiles = useMemo(() => {
    const out = [];
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      const tx = cx + dx, ty = cy + dy; if (ty < 0 || ty >= n) continue;
      const wx = ((tx % n) + n) % n;
      out.push({
        k: `${tx}_${ty}_${z}_${sat ? 's' : 'd'}`,
        url: tileUrl(z, wx, ty, sat),
        fallbackUrl: sat ? (MB ? esriSatUrl(z, wx, ty) : darkTileUrl(z, wx, ty)) : null,
        pos: [tx + 0.5 - AX, 0, ty + 0.5 - AY],
      });
    }
    return out;
  }, [cx, cy, z, AX, AY, n, sat]);
  const pick = onPick ? (pt) => onPick(tileLL(AX + pt.x, AY + pt.z, z)) : null;
  const pinV = useMemo(() => toW(pin), [pin.lat, pin.lng, AX, AY, z]);   // eslint-disable-line react-hooks/exhaustive-deps
  const meV = me ? toW(me) : null, showMe = meV && Math.abs(meV.x) < 2.5 && Math.abs(meV.z) < 2.5;
  const inView = (v) => Math.abs(v.x) < 2.6 && Math.abs(v.z) < 2.6;
  const routePts = useMemo(() => (route || []).map(toW).filter(inView), [route, AX, AY, z]);   // eslint-disable-line react-hooks/exhaustive-deps
  const trailPts = useMemo(() => (trail || []).map(toW).filter(inView), [trail, AX, AY, z]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <color attach="background" args={['#05020a']} />
      <fog attach="fog" args={['#05020a', 3.4, 7.6]} />
      {tiles.map((t) => <Tile key={t.k} url={t.url} fallbackUrl={t.fallbackUrl} position={t.pos} onPick={pick} />)}
      {radiusUnits > 0 && <mesh position={[pinV.x, 0.003, pinV.z]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[radiusUnits, 64]} /><meshBasicMaterial color={soft ? '#b44cff' : '#38f3ff'} transparent opacity={soft ? 0.28 : 0.14} depthWrite={false} /></mesh>}
      {routePts.length > 1 && <PathLine pts={routePts} color="#4da3ff" />}
      {trailPts.length > 1 && <PathLine pts={trailPts} color="#38f3ff" />}
      {showMe && <mesh position={[meV.x, 0.03, meV.z]}><sphereGeometry args={[0.035, 16, 12]} /><meshBasicMaterial color="#4da3ff" toneMapped={false} /></mesh>}
      <Pin target={pinV} color={soft ? '#c58bff' : '#ff2d95'} soft={soft} />
    </>
  );
}
function Map3D({ lat, lng, acc = 0, radius = 0, mode = 'exact', me = null, route = null, trail = null, sat = false, onPick = null, fitMe = false }) {
  const soft = mode === 'approx';
  const [interacted, setInteracted] = useState(false);

  // Pick a zoom level that fits both pin and `me` inside the 5x5 tile floor when viewing a route
  const z = useMemo(() => {
    const base = soft ? 14 : 16;
    if (!fitMe || soft || !me) return base;
    for (let cand = base; cand >= 9; cand--) {
      const [px, py] = tileXY(lat, lng, cand);
      const [mx, my] = tileXY(me.lat, me.lng, cand);
      if (Math.abs(mx - px) <= 2.1 && Math.abs(my - py) <= 2.1) return cand;
    }
    return 9;
  }, [fitMe, soft, lat, lng, me?.lat, me?.lng]);   // eslint-disable-line react-hooks/exhaustive-deps

  const [anchor, setAnchor] = useState({ lat, lng });
  useEffect(() => {
    const [ax, ay] = tileXY(anchor.lat, anchor.lng, z), [px, py] = tileXY(lat, lng, z);
    if (Math.abs(px - ax) > 1.5 || Math.abs(py - ay) > 1.5) setAnchor({ lat, lng });
  }, [lat, lng, z]);   // eslint-disable-line react-hooks/exhaustive-deps

  const meters = soft ? radius : acc;
  const radiusUnits = meters > 0 ? Math.min(2, meters / (mpp(lat, z) * 256)) : 0;
  return (
    <Canvas dpr={[1, 1.5]} camera={{ position: [0, 1.5, 2.2], fov: 48, near: 0.05, far: 30 }} gl={{ antialias: true, powerPreference: 'high-performance' }} style={{ touchAction: 'none' }}>
      <Scene anchor={anchor} z={z} pin={{ lat, lng }} radiusUnits={radiusUnits} soft={soft} me={me} route={route} trail={trail} sat={sat} onPick={onPick} />
      <OrbitControls
        enablePan={true}
        panSpeed={0.7}
        enableDamping
        dampingFactor={0.08}
        minDistance={0.7}
        maxDistance={5.5}
        minPolarAngle={0.22}
        maxPolarAngle={1.38}
        autoRotate={!onPick && !interacted}
        autoRotateSpeed={0.45}
        onStart={() => setInteracted(true)}
        target={[0, 0.1, 0]}
      />
    </Canvas>
  );
}
class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { bad: false }; }
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch() {}
  render() { return this.state.bad ? this.props.fallback : this.props.children; }
}
const SafeMap = ({ fallback, ...p }) => (
  <Boundary fallback={fallback}>
    <Suspense fallback={<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: C.gray, fontSize: 13 }}>Loading the 3D map…</div>}><Map3D {...p} /></Suspense>
  </Boundary>
);

/* ───────────────────────── chat bubble ───────────────────────── */
export function LocationBubble({ m, isOwn, onOpen }) {
  const o = useMemo(() => parseLoc(m.text), [m.text]);
  const [, tick] = useState(0);
  useEffect(() => { if (!(o && o.mode === 'live' && !o.ended)) return; const i = setInterval(() => tick((x) => x + 1), 15000); return () => clearInterval(i); }, [o]);
  if (!o) return <span style={{ color: 'white', fontSize: 14 }}>📍 Location</span>;
  const live = o.mode === 'live', ended = live && (o.ended || (o.until || 0) <= Date.now());
  const title = o.mode === 'approx' ? 'Approximate area' : live ? (ended ? 'Live location ended' : 'Live location') : (o.name || (o.kind === 'destination' ? 'Destination' : 'Location'));
  const sub = o.mode === 'approx' ? 'Around 1 km. The exact spot is not shared.' : live ? (ended ? 'Sharing has stopped' : `${isOwn ? 'You are sharing' : 'Sharing now'} · ${left(o.until)}`) : (o.addr || 'Exact spot');
  return (
    <button onClick={ended ? undefined : onOpen} style={{ width: 232, textAlign: 'left', background: 'none', border: 'none', padding: 0, cursor: ended ? 'default' : 'pointer', color: 'white', display: 'block' }}>
      {ended
        ? <div style={{ width: 232, height: 74, borderRadius: 12, background: 'rgba(255,255,255,.06)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><MapPin size={26} style={{ color: C.gray }} /></div>
        : <MapPreview lat={o.lat} lng={o.lng} soft={o.mode === 'approx'} radius={o.r} />}
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 7 }}>
        {live && !ended ? <span style={{ width: 8, height: 8, borderRadius: '50%', background: C.cyan, boxShadow: `0 0 8px ${C.cyan}`, flexShrink: 0 }} /> : <MapPin size={14} style={{ color: C.pink, flexShrink: 0 }} />}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
          <div style={{ fontSize: 11, color: isOwn ? 'rgba(255,255,255,.75)' : C.gray, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div>
        </div>
        {!ended && <span style={{ fontSize: 11, fontWeight: 800, color: C.cyan, whiteSpace: 'nowrap' }}>Open 3D ›</span>}
      </div>
      {o.note && <div style={{ marginTop: 6, fontSize: 13, lineHeight: 1.35, wordBreak: 'break-word' }}>{o.note}</div>}
    </button>
  );
}

/* ───────────────────────── share picker (full screen) ───────────────────────── */
const CONSENT_KEY = 'snapsa_loc_consent';
const consentGiven = () => { try { return localStorage.getItem(CONSENT_KEY) === '1'; } catch { return false; } };

export function LocationSheet({ open, onClose, send, snapFetch, otherName, showToast }) {
  const [tab, setTab] = useState('pin');          // pin | live | approx
  const [consent, setConsent] = useState(false);
  const [mins, setMins] = useState(60);
  const [sel, setSel] = useState(null);            // { lat, lng, name, address, kind, acc }
  const [me, setMe] = useState(null);
  const [q, setQ] = useState(''), [results, setResults] = useState([]);
  const [note, setNote] = useState('');
  const [sat, setSat] = useState(false);
  const [busy, setBusy] = useState(false), [gps, setGps] = useState(false), [err, setErr] = useState(''), [preview, setPreview] = useState(false);
  const skipSearchRef = useRef(false);
  const searchSeqRef = useRef(0);
  const geoSeqRef = useRef(0);

  useEffect(() => { if (open) { setConsent(consentGiven()); setPreview(false); setErr(''); setNote(''); setQ(''); setResults([]); } }, [open]);

  const locate = async (apply = true) => {
    setErr(''); setGps(true);
    try {
      const p = await getPos({ high: tab !== 'approx' });
      setMe(p);
      if (apply) {
        const seq = ++geoSeqRef.current;
        setSel({ lat: p.lat, lng: p.lng, name: 'Current location', address: '', kind: 'current', acc: p.acc });
        reverseGeocode(p.lat, p.lng).then((g) => {
          if (seq !== geoSeqRef.current) return;
          setSel((s) => (s && s.kind === 'current' ? { ...s, address: g.address } : s));
        });
      }
      if (p.acc > 100) setErr(`Low GPS accuracy (about ${p.acc} m). You can move the pin by tapping the map.`);
      return p;
    } catch (e) { setErr(gpsMessage(e)); return null; } finally { setGps(false); }
  };
  useEffect(() => { if (open && consent && !me) locate(true); }, [open, consent]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (skipSearchRef.current) { skipSearchRef.current = false; return; }
    if (!open || q.trim().length < 2) { setResults([]); return; }
    const seq = ++searchSeqRef.current;
    const t = setTimeout(async () => {
      const r = await searchPlaces(q, sel || me);
      if (seq === searchSeqRef.current) setResults(r);
    }, 350);
    return () => clearTimeout(t);
  }, [q, open]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;

  const pickPoint = async (ll) => {
    const seq = ++geoSeqRef.current;
    setSel({ lat: ll.lat, lng: ll.lng, name: 'Dropped pin', address: '', kind: 'selected' });
    const g = await reverseGeocode(ll.lat, ll.lng);
    if (seq !== geoSeqRef.current) return;
    setSel((s) => (s && Math.abs(s.lat - ll.lat) < 1e-9 ? { ...s, name: g.name, address: g.address } : s));
  };
  const pickPlace = (p) => {
    geoSeqRef.current++;
    skipSearchRef.current = true;
    setSel({ lat: p.lat, lng: p.lng, name: p.name, address: p.address, kind: 'place' });
    setQ(p.name);
    setResults([]);
  };

  const approxPos = me ? { lat: Math.round(me.lat * 100) / 100, lng: Math.round(me.lng * 100) / 100 } : null;
  const view = tab === 'pin' ? sel : (me ? { lat: tab === 'approx' ? approxPos.lat : me.lat, lng: tab === 'approx' ? approxPos.lng : me.lng, acc: me.acc } : null);
  const canSend = !!view && !busy;

  const freshOrMe = async (high) => {
    try {
      return await getPos({ high, timeout: 7000, maximumAge: 15000 });
    } catch (e) {
      if (me && Date.now() - (me.ts || 0) < 60000) return me;
      throw e;
    }
  };

  const doSend = async () => {
    if (!canSend) return;
    setBusy(true); setErr('');
    try {
      let msg;
      if (tab === 'pin') {
        const kind = note.trim() && sel.kind !== 'current' ? 'destination' : sel.kind;
        msg = await send({ mode: 'exact', kind, lat: sel.lat, lng: sel.lng, acc: sel.acc || 0, name: sel.name, address: sel.address, note: note.trim() });
      } else if (tab === 'approx') {
        const p = await freshOrMe(false);
        msg = await send({ mode: 'approx', lat: p.lat, lng: p.lng, note: note.trim() });
      } else {
        const p = await freshOrMe(true);
        msg = await send({ mode: 'live', lat: p.lat, lng: p.lng, acc: p.acc, minutes: mins, note: note.trim() });
        const o = parseLoc(msg?.text);
        if (msg) startLiveShare({ snapFetch, messageId: msg._id, until: o?.until || Date.now() + mins * 60000, name: otherName });
        showToast?.('Live location started. Keep Snapsa open while you share.', 'success');
      }
      onClose();
    } catch (e) { setErr(e?.message && !/geolocation|position|timeout|denied|unsupported/i.test(e.message) ? e.message : gpsMessage(e)); }
    setBusy(false);
  };

  if (!consent) {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 9250, background: 'rgba(0,0,0,.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <div style={{ background: '#12061f', border: `1px solid ${C.border}`, borderRadius: 20, padding: 22, maxWidth: 360, textAlign: 'center' }}>
          <div style={{ fontSize: 34 }}>📍</div>
          <h3 style={{ color: 'white', margin: '8px 0' }}>Allow location access</h3>
          <p style={{ color: C.gray, fontSize: 13, lineHeight: 1.5, margin: '0 0 16px' }}>Snapsa uses your phone location only when you choose to share it. It goes only to the person in this chat, and only when you press Send. Live sharing ends when the timer runs out or when you press Stop.</p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={onClose} style={{ flex: 1, background: 'rgba(255,255,255,.1)', border: 'none', borderRadius: 12, color: 'white', fontWeight: 700, padding: '11px 0', cursor: 'pointer' }}>Not now</button>
            <button onClick={() => { try { localStorage.setItem(CONSENT_KEY, '1'); } catch {} setConsent(true); }} style={{ flex: 1, background: C.pink, border: 'none', borderRadius: 12, color: 'white', fontWeight: 800, padding: '11px 0', cursor: 'pointer' }}>Allow</button>
          </div>
        </div>
      </div>
    );
  }

  const tabBtn = (id, label) => <button key={id} onClick={() => { setTab(id); setPreview(false); }} style={{ flex: 1, background: tab === id ? C.pink : 'rgba(255,255,255,.08)', color: 'white', border: 'none', borderRadius: 999, padding: '8px 0', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}>{label}</button>;
  const sendLabel = tab === 'live' ? 'Start live sharing' : tab === 'approx' ? 'Send approximate area' : 'Send location';
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9250, background: '#05020a', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 'calc(10px + env(safe-area-inset-top,0px)) 12px 8px' }}>
        <button onClick={onClose} style={{ background: 'rgba(255,255,255,.12)', border: 'none', borderRadius: '50%', width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><X size={18} style={{ color: 'white' }} /></button>
        <h3 style={{ margin: 0, color: 'white', fontSize: 17, flex: 1 }}>Share location</h3>
        <button onClick={() => setSat((v) => !v)} style={{ background: sat ? C.cyan : 'rgba(255,255,255,.1)', color: sat ? '#04101d' : 'white', border: 'none', borderRadius: 999, padding: '7px 12px', fontSize: 12, fontWeight: 800, cursor: 'pointer', display: 'flex', gap: 5, alignItems: 'center' }}><Layers size={13} /> Satellite</button>
      </div>
      <div style={{ display: 'flex', gap: 7, padding: '0 12px 8px' }}>{tabBtn('pin', 'Pin / Place')}{tabBtn('live', 'Live')}{tabBtn('approx', 'Approximate')}</div>
      {tab === 'pin' && (
        <div style={{ padding: '0 12px 8px', position: 'relative', zIndex: 3 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,.08)', borderRadius: 12, padding: '0 10px' }}>
            <Search size={15} style={{ color: C.gray }} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search places, addresses, businesses…" style={{ flex: 1, background: 'none', border: 'none', outline: 'none', color: 'white', fontSize: 14, padding: '11px 0' }} />
            {q && <button onClick={() => { setQ(''); setResults([]); }} aria-label="Clear search" style={{ background: 'none', border: 'none', padding: 4, cursor: 'pointer', display: 'flex' }}><X size={15} style={{ color: C.gray }} /></button>}
          </div>
          {results.length > 0 && (
            <div style={{ position: 'absolute', left: 12, right: 12, top: '100%', background: '#150B28', border: `1px solid ${C.border}`, borderRadius: 12, maxHeight: 240, overflowY: 'auto', boxShadow: '0 10px 30px rgba(0,0,0,.6)' }}>
              {results.map((p) => (
                <button key={p.id} onClick={() => pickPlace(p)} style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid rgba(255,255,255,.06)', padding: '10px 12px', cursor: 'pointer' }}>
                  <div style={{ color: 'white', fontSize: 13.5, fontWeight: 700 }}>{p.name}</div>
                  <div style={{ color: C.gray, fontSize: 11.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.address}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div style={{ flex: 1, position: 'relative', minHeight: 160 }}>
        {view
          ? <SafeMap lat={view.lat} lng={view.lng} acc={tab === 'approx' ? 0 : view.acc || 0} radius={tab === 'approx' ? 900 : 0} mode={tab === 'approx' ? 'approx' : 'exact'} me={tab === 'pin' ? me : null} sat={sat} onPick={tab === 'pin' ? pickPoint : null}
              fallback={<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}><MapPreview lat={view.lat} lng={view.lng} soft={tab === 'approx'} radius={900} sat={sat} w={Math.min(380, window.innerWidth - 24)} h={220} /></div>} />
          : <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: C.gray, fontSize: 13 }}>{gps ? 'Finding you…' : 'Tap ◎ to find your location'}</div>}
        <button onClick={() => locate(tab === 'pin')} disabled={gps} style={{ position: 'absolute', right: 12, bottom: 12, width: 44, height: 44, borderRadius: '50%', background: 'rgba(21,11,40,.92)', border: `1px solid ${C.cyan}66`, color: C.cyan, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><Crosshair size={20} /></button>
        {tab === 'pin' && <div style={{ position: 'absolute', left: 12, bottom: 12, background: 'rgba(21,11,40,.85)', color: C.gray, fontSize: 11, borderRadius: 999, padding: '5px 10px' }}>Tap the map to move the pin</div>}
      </div>
      <div style={{ padding: '10px 14px calc(14px + env(safe-area-inset-bottom,0px))', background: '#0c0514', borderTop: `1px solid ${C.border}` }}>
        {err && <div style={{ background: 'rgba(245,158,11,.15)', color: '#fbbf24', borderRadius: 10, padding: '7px 10px', fontSize: 12, marginBottom: 8 }}>{err}</div>}
        {tab === 'pin' && sel && <div style={{ marginBottom: 8 }}><div style={{ color: 'white', fontWeight: 800, fontSize: 14 }}>{sel.name}</div><div style={{ color: C.gray, fontSize: 12 }}>{sel.address || `${sel.lat.toFixed(5)}, ${sel.lng.toFixed(5)}`}</div></div>}
        {tab === 'live' && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
            <span style={{ color: C.gray, fontSize: 12 }}>Share live for</span>
            {[[15, '15 min'], [60, '1 hour'], [480, '8 hours']].map(([v, l]) => <button key={v} onClick={() => setMins(v)} style={{ background: mins === v ? C.cyan : 'rgba(255,255,255,.08)', color: mins === v ? '#04101d' : 'white', border: 'none', borderRadius: 999, padding: '6px 13px', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>{l}</button>)}
          </div>
        )}
        {tab === 'approx' && <p style={{ color: C.gray, fontSize: 12, margin: '0 0 8px', lineHeight: 1.4 }}>Only the neighbourhood (about 1 km) is shared. Your exact spot never leaves your phone.</p>}
        <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} placeholder="Add a note (optional), like “Meet me at the gate”" style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,.08)', border: 'none', outline: 'none', borderRadius: 12, color: 'white', fontSize: 14, padding: '11px 12px', marginBottom: 9 }} />
        {!preview ? (
          <button disabled={!canSend} onClick={() => setPreview(true)} style={{ width: '100%', background: canSend ? C.pink : 'rgba(255,255,255,.12)', border: 'none', borderRadius: 14, color: 'white', fontWeight: 800, fontSize: 15, padding: '13px 0', cursor: canSend ? 'pointer' : 'default' }}>Preview</button>
        ) : (
          <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
            <div style={{ flexShrink: 0 }}><MapPreview lat={view.lat} lng={view.lng} soft={tab === 'approx'} radius={900} sat={sat} w={110} h={64} /></div>
            <div style={{ flex: 1, minWidth: 0, color: 'white', fontSize: 12.5 }}>
              <b>{tab === 'live' ? `Live for ${mins >= 60 ? mins / 60 + ' h' : mins + ' min'}` : tab === 'approx' ? 'Approximate area' : sel.name}</b>
              <div style={{ color: C.gray, fontSize: 11 }}>To @{otherName || 'this person'}</div>
            </div>
            <button onClick={() => setPreview(false)} style={{ background: 'rgba(255,255,255,.1)', border: 'none', borderRadius: 12, color: 'white', fontWeight: 700, padding: '10px 12px', cursor: 'pointer' }}>Edit</button>
            <button disabled={busy} onClick={doSend} style={{ background: C.pink, border: 'none', borderRadius: 12, color: 'white', fontWeight: 800, padding: '10px 14px', cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>{busy ? 'Sending…' : sendLabel.split(' ')[0]}</button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── full-screen viewer ───────────────────────── */
export function LocationViewer({ m, isOwn, name, snapFetch, onClose }) {
  const o = useMemo(() => parseLoc(m?.text), [m?.text]);
  const [me, setMe] = useState(null), [route, setRoute] = useState(null), [sat, setSat] = useState(false);
  const [trail, setTrail] = useState([]);
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(i); }, []);
  useEffect(() => {
    if (isOwn) return;
    let dead = false, stop = () => {};
    getPos({ high: false }).then((p) => { if (!dead) setMe(p); }).catch(() => {});
    watchPos((p) => { if (!dead) setMe(p); }).then((s) => { if (dead) s(); else stop = s; });
    return () => { dead = true; stop(); };
  }, [isOwn]);
  useEffect(() => {
    if (o && o.mode === 'live' && !o.ended) setTrail((t) => (t.length && t[t.length - 1].lat === o.lat && t[t.length - 1].lng === o.lng ? t : [...t.slice(-120), { lat: o.lat, lng: o.lng }]));
  }, [o?.lat, o?.lng, o?.ended]);   // eslint-disable-line react-hooks/exhaustive-deps
  const meKey = me ? `${me.lat.toFixed(3)},${me.lng.toFixed(3)}` : '', tKey = o ? `${o.lat.toFixed(3)},${o.lng.toFixed(3)}` : '';
  useEffect(() => { let dead = false; if (!isOwn && me && o && o.mode !== 'approx' && !o.ended) fetchRoute(me, o).then((r) => { if (!dead) setRoute(r); }); return () => { dead = true; }; }, [isOwn, meKey, tKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return null;
  const live = o.mode === 'live', soft = o.mode === 'approx', ended = live && (o.ended || (o.until || 0) <= Date.now());
  const straight = !isOwn && me && !ended ? distM(me, o) : null;
  const title = soft ? 'Approximate area' : live ? 'Live location' : (o.name || (o.kind === 'destination' ? 'Destination' : 'Location'));
  const chip = (txt, bg, fg) => <span key={txt} style={{ background: bg, color: fg, borderRadius: 999, padding: '5px 11px', fontSize: 12, fontWeight: 700 }}>{txt}</span>;
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9300, background: '#05020a', display: 'flex', flexDirection: 'column' }}>
      <div style={{ position: 'absolute', inset: 0 }}>
        <SafeMap lat={o.lat} lng={o.lng} acc={o.acc || 0} radius={o.r || 0} mode={o.mode} me={!isOwn && me && !soft ? me : null} fitMe={!isOwn && !soft && !!me} route={route?.pts} trail={trail} sat={sat}
          fallback={<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}><MapPreview lat={o.lat} lng={o.lng} soft={soft} radius={o.r} sat={sat} w={Math.min(380, window.innerWidth - 24)} h={260} /></div>} />
      </div>
      <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 10, padding: 'calc(10px + env(safe-area-inset-top,0px)) 12px 12px', background: 'linear-gradient(180deg, rgba(5,2,10,.92), rgba(5,2,10,0))' }}>
        <button onClick={onClose} style={{ background: 'rgba(255,255,255,.12)', border: 'none', borderRadius: '50%', width: 38, height: 38, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><ChevronLeft size={22} style={{ color: 'white' }} /></button>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ color: 'white', fontWeight: 800, fontSize: 16, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
          <div style={{ color: C.gray, fontSize: 12 }}>{isOwn ? 'You' : name ? `@${name}` : 'Shared with you'}{live && !ended ? ` · updated ${ago(o.upd || new Date(m.createdAt).getTime())}` : ''}</div>
        </div>
        <button onClick={() => setSat((v) => !v)} style={{ background: sat ? C.cyan : 'rgba(255,255,255,.12)', color: sat ? '#04101d' : 'white', border: 'none', borderRadius: 999, padding: '7px 12px', fontSize: 12, fontWeight: 800, cursor: 'pointer', display: 'flex', gap: 5, alignItems: 'center' }}><Layers size={13} /> Satellite</button>
      </div>
      <div style={{ flex: 1 }} />
      <div style={{ position: 'relative', zIndex: 2, padding: '12px 14px calc(14px + env(safe-area-inset-bottom,0px))', background: 'linear-gradient(0deg, rgba(5,2,10,.96) 55%, rgba(5,2,10,0))' }}>
        {(o.addr || o.note) && <div style={{ marginBottom: 8 }}>{o.addr && <div style={{ color: C.gray, fontSize: 12 }}>{o.addr}</div>}{o.note && <div style={{ color: 'white', fontSize: 14, marginTop: 3 }}>“{o.note}”</div>}</div>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
          {route && !soft && !ended && chip(`${fmtT(route.seconds)} drive · ${fmtM(route.meters)}`, 'rgba(77,163,255,.18)', '#9cc9ff')}
          {!route && straight != null && !soft && chip(`About ${fmtM(straight)} from you`, 'rgba(77,163,255,.18)', '#9cc9ff')}
          {straight != null && soft && chip(`About ${fmtM(Math.max(straight, 1000))} away`, 'rgba(77,163,255,.18)', '#9cc9ff')}
          {live && !ended && chip(left(o.until), 'rgba(56,243,255,.15)', C.cyan)}
          {live && !ended && o.sp != null && o.sp > 0.7 && chip(`Moving ${Math.round(o.sp * 3.6)} km/h`, 'rgba(255,255,255,.08)', '#d7d0ea')}
          {!soft && !ended && o.acc > 0 && chip(`Accurate to about ${o.acc} m`, 'rgba(255,255,255,.08)', C.gray)}
          {soft && chip('The exact spot is not shared', 'rgba(180,76,255,.2)', '#d9b5ff')}
          {ended && chip('Live sharing ended', 'rgba(255,255,255,.08)', C.gray)}
        </div>
        <div style={{ display: 'flex', gap: 9 }}>
          {!soft && !ended && <button onClick={() => goNav(o.lat, o.lng, o.name || title)} style={{ flex: 1, background: C.pink, border: 'none', borderRadius: 14, color: 'white', fontWeight: 800, fontSize: 14, padding: '12px 0', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, cursor: 'pointer' }}><Navigation size={16} /> Directions</button>}
          {isOwn && live && !ended && <button onClick={async () => { await stopLiveShare({ snapFetch, messageId: m._id }); onClose(); }} style={{ flex: 1, background: 'rgba(255,255,255,.1)', border: `1px solid ${C.cyan}66`, borderRadius: 14, color: 'white', fontWeight: 800, fontSize: 14, padding: '12px 0', cursor: 'pointer' }}>Stop sharing</button>}
          {(soft || ended) && <button onClick={onClose} style={{ flex: 1, background: 'rgba(255,255,255,.1)', border: 'none', borderRadius: 14, color: 'white', fontWeight: 800, fontSize: 14, padding: '12px 0', cursor: 'pointer' }}>Close</button>}
        </div>
        <p style={{ color: C.gray, fontSize: 10.5, margin: '9px 0 0', textAlign: 'center' }}>Drag to turn · two-finger drag to pan · pinch to zoom · Map © OpenStreetMap © CARTO{sat ? (MB ? ' © Mapbox' : ' © Esri') : ''}</p>
      </div>
    </div>
  );
}