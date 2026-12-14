import { AIRPORTS, KNOWN_PLACES } from '../data/catalog.mjs';
import { getAirportMetadata } from './flightService.mjs';

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function synthesizeCustomPlace(query, airport) {
  const clean = String(query || '').trim();
  const h = hashString(clean.toLowerCase());
  const angle = ((h % 360) * Math.PI) / 180;
  const radiusDeg = 0.06 + ((h % 180) / 180) * 0.14;
  const baseLat = Number(airport?.lat || 28.5562);
  const baseLng = Number(airport?.lng || 77.1);
  const lat = Number((baseLat + Math.sin(angle) * radiusDeg).toFixed(5));
  const lng = Number((baseLng + Math.cos(angle) * radiusDeg).toFixed(5));
  return {
    id: `custom-${h.toString(16)}`,
    airportCode: airport?.code || 'DEL',
    corridorId: `custom-${Math.floor((h % 360) / 45)}`,
    label: clean,
    area: `Custom Location · ${airport?.city || 'Arrival City'}`,
    lat,
    lng,
    source: 'preferred',
    isCustom: true
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function searchGooglePlaces(query, airport) {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) return [];
  try {
    const locationBias = Number.isFinite(airport?.lat)
      ? `&location=${airport.lat},${airport.lng}&radius=55000`
      : '';
    const url =
      `https://maps.googleapis.com/maps/api/place/textsearch/json` +
      `?query=${encodeURIComponent(query)}${locationBias}` +
      `&key=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithTimeout(url, {}, 3000);
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data.results)) return [];
    return data.results.slice(0, 6).map((item) => ({
      id: `gmap-${item.place_id}`,
      airportCode: airport?.code || 'INT',
      corridorId: 'google-maps',
      label: item.name,
      area: item.formatted_address || airport?.city || '',
      lat: Number(item.geometry.location.lat.toFixed(5)),
      lng: Number(item.geometry.location.lng.toFixed(5)),
      source: 'google_maps',
      isCustom: false
    }));
  } catch {
    return [];
  }
}

async function searchOsmNominatim(query, airport) {
  if (process.env.DISABLE_REMOTE_GEO === '1') return [];
  try {
    const hasCoords = Number.isFinite(airport?.lat) && Number.isFinite(airport?.lng);
    const viewboxParam = hasCoords
      ? `&viewbox=${[
          (airport.lng - 0.65).toFixed(3),
          (airport.lat + 0.55).toFixed(3),
          (airport.lng + 0.65).toFixed(3),
          (airport.lat - 0.55).toFixed(3)
        ].join(',')}`
      : '';
    const scopedQ = airport?.city && !query.toLowerCase().includes(airport.city.toLowerCase())
      ? `${query}, ${airport.city}`
      : query;
    const url =
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6` +
      `&q=${encodeURIComponent(scopedQ)}${viewboxParam}`;
    const res = await fetchWithTimeout(
      url,
      { headers: { 'User-Agent': 'VayoraLinkAirportCabApp/1.0' } },
      2800
    );
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows.map((row) => {
      const parts = String(row.display_name || '').split(',').map((s) => s.trim());
      const title = parts.slice(0, 2).join(', ') || query;
      const area = parts.slice(2, 4).join(', ') || airport?.city || '';
      return {
        id: `osm-${row.place_id}`,
        airportCode: airport?.code || 'INT',
        corridorId: 'map-search',
        label: title,
        area,
        lat: Number(Number(row.lat).toFixed(5)),
        lng: Number(Number(row.lon).toFixed(5)),
        source: 'map_geocoder',
        isCustom: false
      };
    });
  } catch {
    return [];
  }
}

async function searchPhoton(query, airport) {
  if (process.env.DISABLE_REMOTE_GEO === '1') return [];
  try {
    const bias = Number.isFinite(airport?.lat)
      ? `&lat=${airport.lat}&lon=${airport.lng}`
      : '';
    const url = `https://photon.komoot.io/api/?limit=5&q=${encodeURIComponent(query)}${bias}`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'VayoraLinkAirportCabApp/1.0' } }, 2500);
    if (!res.ok) return [];
    const json = await res.json();
    const feats = Array.isArray(json?.features) ? json.features : [];
    return feats
      .map((f, idx) => {
        const coords = f.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) return null;
        const p = f.properties || {};
        const label = [p.name, p.street, p.district || p.city].filter(Boolean).slice(0, 2).join(', ') || query;
        const area = [p.city, p.state, p.country].filter(Boolean).join(', ');
        return {
          id: `photon-${p.osm_id || idx}`,
          airportCode: airport?.code || 'INT',
          corridorId: 'map-search',
          label,
          area,
          lat: Number(Number(coords[1]).toFixed(5)),
          lng: Number(Number(coords[0]).toFixed(5)),
          source: 'map_geocoder',
          isCustom: false
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function searchLocationsAsync(rawQuery, airportCode) {
  const cleanQuery = String(rawQuery || '').trim();
  if (!cleanQuery || cleanQuery.length < 2) {
    return [];
  }

  const airport =
    getAirportMetadata(airportCode) ||
    AIRPORTS.find((a) => a.code === airportCode) ||
    AIRPORTS[0];

  // Offline sandbox test mode only
  if (process.env.DISABLE_REMOTE_GEO === '1') {
    const q = cleanQuery.toLowerCase();
    const offlineMatches = KNOWN_PLACES.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.area.toLowerCase().includes(q) ||
        p.corridorId.toLowerCase().includes(q)
    )
      .slice(0, 6)
      .map((p) => ({ ...p, source: 'test_fixture' }));
    if (offlineMatches.length > 0) return offlineMatches;
    return [synthesizeCustomPlace(cleanQuery, airport)];
  }

  let remoteMatches = [];
  if (process.env.GOOGLE_MAPS_API_KEY) {
    remoteMatches = await searchGooglePlaces(cleanQuery, airport);
  }
  if (remoteMatches.length === 0) {
    remoteMatches = await searchOsmNominatim(cleanQuery, airport);
  }
  if (remoteMatches.length === 0) {
    remoteMatches = await searchPhoton(cleanQuery, airport);
  }

  const seen = new Set();
  const deduped = [];
  for (const item of remoteMatches) {
    const key = `${item.label.toLowerCase()}:${item.lat.toFixed(3)}:${item.lng.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
    if (deduped.length >= 7) break;
  }
  return deduped;
}

export async function reverseGeocodeAsync(lat, lng, fallbackLabel) {
  if (process.env.GOOGLE_MAPS_API_KEY) {
    try {
      const url =
        `https://maps.googleapis.com/maps/api/geocode/json` +
        `?latlng=${lat},${lng}&key=${encodeURIComponent(process.env.GOOGLE_MAPS_API_KEY)}`;
      const res = await fetchWithTimeout(url, {}, 2500);
      if (res.ok) {
        const data = await res.json();
        const addr = data.results?.[0]?.formatted_address;
        if (addr) return { label: addr, source: 'google_maps' };
      }
    } catch {
      // fall through
    }
  }

  if (process.env.DISABLE_REMOTE_GEO !== '1') {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
      const res = await fetchWithTimeout(
        url,
        { headers: { 'User-Agent': 'VayoraLinkAirportCabApp/1.0' } },
        2500
      );
      if (res.ok) {
        const data = await res.json();
        if (data.display_name) {
          const shortParts = String(data.display_name).split(',').map((s) => s.trim()).slice(0, 3);
          return { label: shortParts.join(', '), source: 'map_geocoder' };
        }
      }
    } catch {
      // fall through
    }
  }

  return {
    label: fallbackLabel ? `${fallbackLabel} (Pinned Location)` : `Pinned (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    source: 'pin'
  };
}
