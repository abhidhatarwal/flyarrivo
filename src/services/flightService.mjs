import { AIRPORTS } from '../data/catalog.mjs';
import { readStore, writeStore } from '../data/store.mjs';

const GF_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9'
};

function formatTimeTuple(tuple) {
  if (!Array.isArray(tuple) || tuple.length === 0) return '';
  const hh = String(Number(tuple[0] || 0)).padStart(2, '0');
  const mm = String(Number(tuple[1] || 0)).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getAirportMetadata(airportCode) {
  const code = String(airportCode || '').trim().toUpperCase();
  if (!code) return null;
  const store = readStore();
  if (store.airportsCache?.[code]) {
    return store.airportsCache[code];
  }
  return AIRPORTS.find((a) => a.code === code) || null;
}

export function cacheAirportMetadata(airportObj) {
  if (!airportObj?.code || !Number.isFinite(Number(airportObj.lat)) || !Number.isFinite(Number(airportObj.lng))) {
    return;
  }
  const code = String(airportObj.code).trim().toUpperCase();
  const store = readStore();
  store.airportsCache = store.airportsCache || {};
  store.airportsCache[code] = {
    code,
    name: airportObj.name || `${code} International Airport`,
    city: airportObj.city || code,
    terminals: airportObj.terminals || ['T1', 'T2', 'T3'],
    lat: Number(airportObj.lat),
    lng: Number(airportObj.lng)
  };
  writeStore(store);
}

/**
 * Pure parser for Google Flights AF_initDataCallback ds:1 payload.
 */
export function parseGoogleFlightsHtml(html, expectedCompact = '') {
  if (!html || typeof html !== 'string') return { legs: [], matchedLeg: null };
  const target = expectedCompact.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const legs = [];

  for (const blk of html.matchAll(/AF_initDataCallback\(\{([\s\S]*?)\}\);\s*<\/script>/g)) {
    if (!blk[1].includes("key: 'ds:1'") && !blk[1].includes('key: "ds:1"')) continue;
    const m = blk[1].match(/data:\s*(\[[\s\S]*\])\s*,\s*sideChannel:/);
    if (!m) continue;
    try {
      const data = JSON.parse(m[1]);
      const groups = [...(data?.[2]?.[0] || []), ...(data?.[3]?.[0] || [])];
      for (const grp of groups) {
        for (const leg of grp?.[0]?.[2] || []) {
          const airlineCode = String(leg?.[22]?.[0] || '').trim().toUpperCase();
          const num = String(leg?.[22]?.[1] || '').trim().toUpperCase();
          if (!airlineCode || !num) continue;
          const compactNumber = `${airlineCode}${num}`;
          const formattedNumber = `${airlineCode}-${num}`;
          const arrTime = formatTimeTuple(leg?.[10]);
          if (!arrTime) continue;

          legs.push({
            flightNumber: formattedNumber,
            compactNumber,
            airline: String(leg?.[22]?.[3] || airlineCode).trim(),
            originCode: String(leg?.[3] || '').trim().toUpperCase(),
            originName: String(leg?.[4] || leg?.[3] || '').trim(),
            airportCode: String(leg?.[6] || '').trim().toUpperCase(),
            airportName: String(leg?.[5] || leg?.[6] || '').trim(),
            scheduledDepartureTime: formatTimeTuple(leg?.[8]),
            scheduledArrivalTime: arrTime,
            durationMinutes: Number(leg?.[11] || 0),
            aircraft: String(leg?.[17] || '').trim(),
            status: 'Scheduled · Google Flights'
          });
        }
      }
    } catch {
      // ignore malformed callback segment
    }
  }

  // Dedupe legs by flightNumber + originCode + airportCode + arrivalTime
  const deduped = [];
  const seen = new Set();
  for (const l of legs) {
    const k = `${l.compactNumber}:${l.originCode}:${l.airportCode}:${l.scheduledArrivalTime}`;
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(l);
  }

  const matchedLeg = target
    ? deduped.find((l) => l.compactNumber === target) || null
    : null;

  return { legs: deduped, matchedLeg };
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(url, options = {}, timeoutMs = 5500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAdsbdbRoute(compactCode) {
  const json = await fetchJsonWithTimeout(
    `https://api.adsbdb.com/v0/callsign/${encodeURIComponent(compactCode)}`
  );
  return json?.response?.flightroute || null;
}

async function ensureAirportCoords(airportCode, airportNameHint = '') {
  const existing = getAirportMetadata(airportCode);
  if (existing && Number.isFinite(existing.lat) && Number.isFinite(existing.lng)) {
    return existing;
  }
  if (process.env.DISABLE_REMOTE_GEO === '1') return existing;
  const query = airportNameHint || `${airportCode} Airport`;
  const rows = await fetchJsonWithTimeout(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`,
    { headers: { 'User-Agent': 'ArrivoAirportCabApp/1.0' } },
    3000
  );
  const top = Array.isArray(rows) ? rows[0] : null;
  if (!top) return null;
  const obj = {
    code: airportCode,
    name: airportNameHint || `${airportCode} Airport`,
    city: String(top.display_name || airportCode).split(',')[0].trim(),
    terminals: ['T1', 'T2', 'T3'],
    lat: Number(Number(top.lat).toFixed(5)),
    lng: Number(Number(top.lon).toFixed(5))
  };
  cacheAirportMetadata(obj);
  return obj;
}

async function fetchGoogleFlightsQuery(query, expectedCompact = '') {
  const url = `https://www.google.com/travel/flights?q=${encodeURIComponent(query)}`;
  const html = await fetchTextWithTimeout(url, { headers: GF_HEADERS }, 6000);
  const parsed = parseGoogleFlightsHtml(html, expectedCompact);
  return { ...parsed, googleFlightsUrl: url };
}

async function fetchLiveFlightIfConfigured(flightNumber) {
  const apiKey = process.env.AVIATIONSTACK_API_KEY;
  if (!apiKey) return null;
  const clean = flightNumber.replace('-', '');
  const json = await fetchJsonWithTimeout(
    `http://api.aviationstack.com/v1/flights?access_key=${encodeURIComponent(apiKey)}&flight_iata=${encodeURIComponent(clean)}`,
    {},
    2800
  );
  const row = json?.data?.[0];
  if (!row?.arrival) return null;
  const arrIso = row.arrival.estimated || row.arrival.scheduled || '';
  const hhmm = arrIso.length >= 16 ? arrIso.slice(11, 16) : '';
  if (!hhmm) return null;
  return {
    flightNumber,
    airline: row.airline?.name || 'Scheduled Carrier',
    origin: `${row.departure?.iata || ''} (${row.departure?.airport || 'Origin'})`.trim(),
    airportCode: row.arrival?.iata || '',
    airportName: row.arrival?.airport || '',
    terminal: row.arrival?.terminal || 'T3',
    flightType: row.flight?.codeshared ? 'international' : 'domestic',
    scheduledArrivalTime: hhmm,
    scheduledDepartureTime: row.departure?.scheduled?.slice(11, 16) || '',
    status: row.flight_status === 'active' ? 'In Flight · Live' : row.flight_status || 'Scheduled',
    source: 'live_aviation_feed'
  };
}

export function getAllFlightsMerged() {
  const store = readStore();
  const delays = store.flightDelays || {};
  return (store.customFlights || []).map((f) => {
    const delay = Number(delays[f.flightNumber] || 0);
    return {
      ...f,
      source: f.source || 'admin_override',
      delayMinutes: delay,
      status: delay > 0 ? `Delayed +${delay}m` : f.status || 'On Time'
    };
  });
}

export function searchFlights(rawQuery = '', airportCode = '') {
  const q = String(rawQuery || '').trim().toLowerCase();
  const code = String(airportCode || '').trim().toUpperCase();
  return getAllFlightsMerged().filter((f) => {
    if (code && f.airportCode !== code) return false;
    if (!q) return true;
    return (
      f.flightNumber.toLowerCase().includes(q) ||
      f.airline.toLowerCase().includes(q) ||
      f.origin.toLowerCase().includes(q) ||
      f.airportCode.toLowerCase().includes(q)
    );
  });
}

function enrichLegWithAirport(leg, airportMeta, travelDate, gfUrl, flightType = 'international') {
  const store = readStore();
  const delay = Number((store.flightDelays || {})[leg.flightNumber] || 0);
  return {
    matchedBy: 'google_flights',
    source: 'google_flights',
    pnr: null,
    flightNumber: leg.flightNumber,
    airline: leg.airline,
    origin: `${leg.originCode} (${leg.originName})`,
    originCode: leg.originCode,
    airportCode: leg.airportCode,
    airportName: airportMeta?.name || leg.airportName || leg.airportCode,
    airportCity: airportMeta?.city || leg.airportName || leg.airportCode,
    airportLat: airportMeta?.lat ?? null,
    airportLng: airportMeta?.lng ?? null,
    terminal: airportMeta?.terminals?.[0] || 'T3',
    flightType,
    scheduledDepartureTime: leg.scheduledDepartureTime,
    scheduledArrivalTime: leg.scheduledArrivalTime,
    durationMinutes: leg.durationMinutes,
    aircraft: leg.aircraft,
    travelDate,
    delayMinutes: delay,
    status: delay > 0 ? `Delayed +${delay}m` : leg.status || 'Scheduled · Google Flights',
    googleFlightsUrl: gfUrl
  };
}

export async function searchFlightsAsync(rawQuery = '', airportCode = '', travelDate = '') {
  const q = String(rawQuery || '').trim();
  const local = searchFlights(q, airportCode);
  if (!q || process.env.DISABLE_REMOTE_GEO === '1') {
    return local;
  }

  const date =
    travelDate && /^\d{4}-\d{2}-\d{2}$/.test(travelDate)
      ? travelDate
      : new Date().toISOString().slice(0, 10);

  const compact = q.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const isFlightCode = /^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(compact);

  if (isFlightCode) {
    const exact = await lookupFlightOrPnrAsync(q, date);
    if (!exact.error && exact.data) {
      const merged = [exact.data, ...local.filter((f) => f.flightNumber !== exact.data.flightNumber)];
      return merged;
    }
    return local;
  }

  // Natural route or city search on Google Flights (e.g. "DXB to DEL", "London to Delhi")
  const gfQuery = q.toLowerCase().includes('flight') ? `${q} on ${date}` : `Flights ${q} on ${date}`;
  const gfRes = await fetchGoogleFlightsQuery(gfQuery);
  const liveLegs = [];
  for (const leg of gfRes.legs.slice(0, 8)) {
    const meta = getAirportMetadata(leg.airportCode);
    const fType = leg.originCode && leg.airportCode ? 'international' : 'domestic';
    liveLegs.push(enrichLegWithAirport(leg, meta, date, gfRes.googleFlightsUrl, fType));
  }

  const seen = new Set(local.map((f) => f.flightNumber));
  return [...local, ...liveLegs.filter((l) => !seen.has(l.flightNumber))];
}

export async function lookupFlightOrPnrAsync(rawQuery, travelDate) {
  const query = String(rawQuery || '').trim().toUpperCase();
  if (!query) {
    return { error: 'Enter a Flight Number or route to search Google Flights.', status: 400 };
  }

  const date =
    travelDate && /^\d{4}-\d{2}-\d{2}$/.test(travelDate)
      ? travelDate
      : new Date().toISOString().slice(0, 10);

  const normalizedFlight = query.replace(/\s+/g, '-');
  const compact = query.replace(/[^A-Z0-9]/gi, '');

  // 1. Check Admin-managed flight overrides / custom entries
  const adminFlights = getAllFlightsMerged();
  const adminHit = adminFlights.find(
    (f) =>
      f.flightNumber.toUpperCase() === normalizedFlight ||
      f.flightNumber.replace(/[^A-Z0-9]/gi, '').toUpperCase() === compact
  );
  if (adminHit) {
    const airportMeta = getAirportMetadata(adminHit.airportCode);
    return {
      status: 200,
      data: {
        matchedBy: adminHit.source || 'admin_override',
        pnr: null,
        travelDate: date,
        airportName: airportMeta?.name || adminHit.airportCode,
        airportCity: airportMeta?.city || adminHit.airportCode,
        airportLat: airportMeta?.lat ?? null,
        airportLng: airportMeta?.lng ?? null,
        googleFlightsUrl: `https://www.google.com/travel/flights?q=${encodeURIComponent(
          `${adminHit.flightNumber} on ${date}`
        )}`,
        ...adminHit
      }
    };
  }

  // In offline sandbox test mode, skip remote HTTP lookups cleanly
  if (process.env.DISABLE_REMOTE_GEO === '1') {
    return {
      error: `Flight "${query}" not found in offline test database.`,
      status: 404
    };
  }

  // 2. Optional AviationStack Live API if key configured
  if (/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(compact)) {
    const formatted = normalizedFlight.includes('-')
      ? normalizedFlight
      : `${compact.slice(0, 2)}-${compact.slice(2)}`;

    const liveApi = await fetchLiveFlightIfConfigured(formatted);
    if (liveApi) {
      const meta = await ensureAirportCoords(liveApi.airportCode, liveApi.airportName);
      return {
        status: 200,
        data: {
          matchedBy: 'live_api',
          pnr: null,
          travelDate: date,
          airportName: meta?.name || liveApi.airportCode,
          airportCity: meta?.city || liveApi.airportCode,
          airportLat: meta?.lat ?? null,
          airportLng: meta?.lng ?? null,
          googleFlightsUrl: `https://www.google.com/travel/flights?q=${encodeURIComponent(
            `${formatted} on ${date}`
          )}`,
          ...liveApi
        }
      };
    }

    // 3. Live ADSBDB Route + Live Google Flights Schedule Matching
    const adsbRoute = await fetchAdsbdbRoute(compact);
    if (adsbRoute?.origin?.iata_code && adsbRoute?.destination?.iata_code) {
      const origCode = adsbRoute.origin.iata_code;
      const destCode = adsbRoute.destination.iata_code;
      const airlineName = String(adsbRoute.airline?.name || '').replace(/\s+Airlines?$/i, '').trim();
      const flightType =
        adsbRoute.origin.country_iso_name &&
        adsbRoute.destination.country_iso_name &&
        adsbRoute.origin.country_iso_name === adsbRoute.destination.country_iso_name
          ? 'domestic'
          : 'international';

      const airportObj = {
        code: destCode,
        name: adsbRoute.destination.name || `${destCode} Airport`,
        city: adsbRoute.destination.municipality || destCode,
        terminals: ['T1', 'T2', 'T3'],
        lat: Number(adsbRoute.destination.latitude),
        lng: Number(adsbRoute.destination.longitude)
      };
      cacheAirportMetadata(airportObj);

      const candidateQueries = [
        airlineName
          ? `Nonstop ${airlineName} flights from ${origCode} to ${destCode} on ${date}`
          : null,
        `Flights from ${origCode} to ${destCode} on ${date}`
      ].filter(Boolean);

      for (const qText of candidateQueries) {
        const gfRes = await fetchGoogleFlightsQuery(qText, compact);
        if (gfRes.matchedLeg) {
          return {
            status: 200,
            data: enrichLegWithAirport(
              {
                ...gfRes.matchedLeg,
                originName: adsbRoute.origin.name || gfRes.matchedLeg.originName
              },
              airportObj,
              date,
              gfRes.googleFlightsUrl,
              flightType
            )
          };
        }
      }
    }
  }

  // 4. Direct natural query against Google Flights (route or flight code)
  const directQuery = `${rawQuery.trim()} flights on ${date}`;
  const directGf = await fetchGoogleFlightsQuery(directQuery, compact);
  const directPick = directGf.matchedLeg || directGf.legs[0] || null;
  if (directPick) {
    const meta = await ensureAirportCoords(directPick.airportCode, directPick.airportName);
    return {
      status: 200,
      data: enrichLegWithAirport(directPick, meta, date, directGf.googleFlightsUrl, 'international')
    };
  }

  return {
    error: `No live Google Flights match found for "${query}" on ${date}. Check the flight code (e.g. EK-512, AI-102, BA-257) or search by route (e.g. DXB to DEL).`,
    status: 404
  };
}
