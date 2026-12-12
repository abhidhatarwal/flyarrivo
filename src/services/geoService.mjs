import { AIRPORTS, KNOWN_PLACES } from '../data/catalog.mjs';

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
  const lat = Number((airport.lat + Math.sin(angle) * radiusDeg).toFixed(5));
  const lng = Number((airport.lng + Math.cos(angle) * radiusDeg).toFixed(5));
  return {
    id: `custom-${h.toString(16)}`,
    airportCode: airport.code,
    corridorId: `custom-${Math.floor((h % 360) / 45)}`,
    label: clean,
    area: `Preferred Location · ${airport.city}`,
    lat,
    lng,
    source: 'preferred',
    isCustom: true
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 2000) {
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
    const url =
      `https://maps.googleapis.com/maps/api/place/textsearch/json` +
      `?query=${encodeURIComponent(query)}` +
      `&location=${airport.lat},${airport.lng}&radius=45000` +
      `&key=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithTimeout(url, {}, 2500);
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data.results)) return [];
    return data.results.slice(0, 6).map((item) => ({
      id: `gmap-${item.place_id}`,
      airportCode: airport.code,
      corridorId: 'google-maps',
      label: item.name,
      area: item.formatted_address || airport.city,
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
    const viewbox = [
      (airport.lng - 0.55).toFixed(3),
      (airport.lat + 0.45).toFixed(3),
      (airport.lng + 0.55).toFixed(3),
      (airport.lat - 0.45).toFixed(3)
    ].join(',');
    const url =
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5` +
      `&q=${encodeURIComponent(`${query}, ${airport.city}`)}` +
      `&viewbox=${viewbox}`;
    const res = await fetchWithTimeout(
      url,
      { headers: { 'User-Agent': 'ArrivoAirportCabApp/1.0' } },
      1800
    );
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows.map((row) => {
      const parts = String(row.display_name || '').split(',').map((s) => s.trim());
      const title = parts.slice(0, 2).join(', ') || query;
      const area = parts.slice(2, 4).join(', ') || airport.city;
      return {
        id: `osm-${row.place_id}`,
        airportCode: airport.code,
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

export async function searchLocationsAsync(rawQuery, airportCode) {
  const cleanQuery = String(rawQuery || '').trim();
  const q = cleanQuery.toLowerCase();
  const airport = AIRPORTS.find((a) => a.code === airportCode) || AIRPORTS[0];

  const localMatches = KNOWN_PLACES.filter((p) => {
    if (!q) return p.airportCode === airport.code;
    return (
      p.label.toLowerCase().includes(q) ||
      p.area.toLowerCase().includes(q) ||
      p.corridorId.toLowerCase().includes(q)
    );
  })
    .sort((a, b) => (a.airportCode === airport.code ? 0 : 1) - (b.airportCode === airport.code ? 0 : 1))
    .map((p) => ({ ...p, source: 'directory' }));

  let remoteMatches = [];
  if (cleanQuery.length >= 2) {
    remoteMatches = process.env.GOOGLE_MAPS_API_KEY
      ? await searchGooglePlaces(cleanQuery, airport)
      : await searchOsmNominatim(cleanQuery, airport);
  }

  // Merge remote map results first, then local directory matches (deduped by label)
  const seen = new Set();
  const merged = [];
  for (const item of [...remoteMatches, ...localMatches]) {
    const key = item.label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= 7) break;
  }

  // Always allow user to enter their exact preferred location
  if (cleanQuery.length >= 2) {
    const preferredBase = remoteMatches[0] || localMatches[0];
    merged.push({
      ...(preferredBase
        ? {
            id: `pref-${hashString(q).toString(16)}`,
            airportCode: airport.code,
            corridorId: 'preferred',
            label: cleanQuery,
            area: `Preferred Location · ${preferredBase.area || airport.city}`,
            lat: preferredBase.lat,
            lng: preferredBase.lng,
            source: 'preferred',
            isCustom: true
          }
        : synthesizeCustomPlace(cleanQuery, airport))
    });
  }

  return merged;
}

export async function reverseGeocodeAsync(lat, lng, fallbackLabel) {
  if (process.env.GOOGLE_MAPS_API_KEY) {
    try {
      const url =
        `https://maps.googleapis.com/maps/api/geocode/json` +
        `?latlng=${lat},${lng}&key=${encodeURIComponent(process.env.GOOGLE_MAPS_API_KEY)}`;
      const res = await fetchWithTimeout(url, {}, 2000);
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
        { headers: { 'User-Agent': 'ArrivoAirportCabApp/1.0' } },
        1800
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
    source: 'coordinates'
  };
}
