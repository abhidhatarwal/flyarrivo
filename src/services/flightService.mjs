import { AIRPORTS } from '../data/catalog.mjs';
import { readStore, writeStore } from '../data/store.mjs';

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9'
};

const IATA_TO_ICAO = {
  AI: 'AIC',
  '6E': 'IGO',
  UK: 'VTI',
  QP: 'AKJ',
  IX: 'AXB',
  SG: 'SEJ',
  EK: 'UAE',
  SQ: 'SIA',
  BA: 'BAW',
  LH: 'DLH',
  QR: 'QTR',
  EY: 'ETD',
  TK: 'THY',
  AF: 'AFR',
  KL: 'KLM',
  UA: 'UAL',
  AA: 'AAL',
  DL: 'DAL',
  CX: 'CPA',
  NH: 'ANA',
  JL: 'JAL',
  QF: 'QFA',
  WY: 'OMA',
  FZ: 'FDB'
};

function formatTimeTuple(tuple) {
  if (!Array.isArray(tuple) || tuple.length === 0) return '';
  const hh = String(Number(tuple[0] || 0)).padStart(2, '0');
  const mm = String(Number(tuple[1] || 0)).padStart(2, '0');
  return `${hh}:${mm}`;
}

function nextDateIso(isoDate) {
  const base = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? new Date(`${isoDate}T00:00:00Z`) : new Date();
  base.setUTCDate(base.getUTCDate() + 1);
  return base.toISOString().slice(0, 10);
}

/**
 * Parses flight designators irrespective of dashes, spaces, or casing.
 * Examples: "6E6112", "6E-6112", "6E 6112", "ek--512", "ai 302" -> { carrier, num, formatted, compact }.
 */
export function parseFlightDesignator(rawQuery) {
  const compact = String(rawQuery || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const match = /^([A-Z]{2}|[A-Z]\d|\d[A-Z])(\d{1,4}[A-Z]?)$/.exec(compact);
  if (!match) return null;
  const [, carrier, num] = match;
  return {
    carrier,
    num,
    compact: `${carrier}${num}`,
    formatted: `${carrier}-${num}`
  };
}

function extractBalancedJson(str, startIdx) {
  if (startIdx < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = startIdx; i < str.length; i++) {
    const ch = str[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return str.slice(startIdx, i + 1);
    }
  }
  return null;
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
  if (
    !airportObj?.code ||
    !Number.isFinite(Number(airportObj.lat)) ||
    !Number.isFinite(Number(airportObj.lng))
  ) {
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

  const deduped = [];
  const seen = new Set();
  for (const l of legs) {
    const k = `${l.compactNumber}:${l.originCode}:${l.airportCode}:${l.scheduledArrivalTime}`;
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(l);
  }

  const matchedLeg = target ? deduped.find((l) => l.compactNumber === target) || null : null;
  return { legs: deduped, matchedLeg };
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 4500) {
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

async function fetchTextWithTimeout(url, options = {}, timeoutMs = 9500) {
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

async function fetchAdsbdbRoute(designator) {
  const candidates = [designator.compact];
  const icao = IATA_TO_ICAO[designator.carrier];
  if (icao) {
    candidates.push(`${icao}${designator.num}`);
  }
  for (const code of candidates) {
    const json = await fetchJsonWithTimeout(
      `https://api.adsbdb.com/v0/callsign/${encodeURIComponent(code)}`,
      {},
      3500
    );
    if (json?.response?.flightroute?.origin?.iata_code) {
      return json.response.flightroute;
    }
  }
  return null;
}

async function ensureAirportCoords(airportCode, airportNameHint = '', cityHint = '') {
  const existing = getAirportMetadata(airportCode);
  if (existing && Number.isFinite(existing.lat) && Number.isFinite(existing.lng)) {
    return existing;
  }
  if (process.env.DISABLE_REMOTE_GEO === '1') return existing;
  const query = airportNameHint || (cityHint ? `${cityHint} Airport` : `${airportCode} Airport`);
  const rows = await fetchJsonWithTimeout(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`,
    { headers: { 'User-Agent': 'VayoraLinkAirportCabApp/1.0' } },
    3500
  );
  const top = Array.isArray(rows) ? rows[0] : null;
  if (!top) return null;
  const obj = {
    code: airportCode,
    name: airportNameHint || `${airportCode} Airport`,
    city: cityHint || String(top.display_name || airportCode).split(',')[0].trim(),
    terminals: ['T1', 'T2', 'T3'],
    lat: Number(Number(top.lat).toFixed(5)),
    lng: Number(Number(top.lon).toFixed(5))
  };
  cacheAirportMetadata(obj);
  return obj;
}

async function fetchGoogleFlightsQuery(query, expectedCompact = '') {
  const url = `https://www.google.com/travel/flights?q=${encodeURIComponent(query)}`;
  const html = await fetchTextWithTimeout(url, { headers: BROWSER_HEADERS }, 9500);
  const parsed = parseGoogleFlightsHtml(html, expectedCompact);
  return { ...parsed, googleFlightsUrl: url };
}

function normalizeTerminal(rawTerm, defaultTerm = 'T1') {
  if (!rawTerm) return defaultTerm;
  const clean = String(rawTerm).trim().toUpperCase();
  return clean.startsWith('T') ? clean : `T${clean}`;
}

async function fetchLiveFromFlightStats(designator, travelDate) {
  const [yr, mo, dy] = travelDate.split('-').map((x) => Number(x));
  const dateSuffix = yr && mo && dy ? `?year=${yr}&month=${mo}&date=${dy}` : '';
  const urls = [
    `https://www.flightstats.com/v2/flight-tracker/${encodeURIComponent(designator.carrier)}/${encodeURIComponent(designator.num)}`,
    dateSuffix
      ? `https://www.flightstats.com/v2/flight-tracker/${encodeURIComponent(designator.carrier)}/${encodeURIComponent(designator.num)}${dateSuffix}`
      : null
  ].filter(Boolean);

  for (const url of urls) {
    const html = await fetchTextWithTimeout(url, { headers: BROWSER_HEADERS }, 7000);
    const idx = html.indexOf('__NEXT_DATA__ = ');
    if (idx < 0) continue;
    const rawJson = extractBalancedJson(html, html.indexOf('{', idx));
    if (!rawJson) continue;
    try {
      const json = JSON.parse(rawJson);
      const ft = json?.props?.initialState?.flightTracker;
      const f = ft?.flight;
      if (f?.departureAirport?.iata && f?.arrivalAirport?.iata) {
        const dep = f.departureAirport;
        const arr = f.arrivalAirport;
        const airline =
          f.ticketHeader?.carrier?.name ||
          f.resultHeader?.carrier?.name ||
          designator.carrier;
        const scheduledArr =
          arr.times?.estimatedActual?.time24 || arr.times?.scheduled?.time24 || '';
        const scheduledDep = dep.times?.scheduled?.time24 || '';
        if (scheduledArr) {
          const meta = await ensureAirportCoords(arr.iata, arr.name, arr.city);
          const delayMin = Number(f.status?.delay?.arrival?.minutes || 0);
          const statusWord = f.status?.status || 'Scheduled';
          const statusDesc = f.status?.statusDescription ? ` · ${f.status.statusDescription}` : '';
          const flightType =
            dep.country && arr.country && dep.country === arr.country ? 'domestic' : 'international';
          const gfUrl = `https://www.google.com/travel/flights?q=${encodeURIComponent(
            `Flights from ${dep.iata} to ${arr.iata} on ${travelDate}`
          )}`;
          const googleSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(
            `${designator.carrier} ${designator.num} flight status`
          )}`;

          return {
            primary: {
              matchedBy: 'google_flights_live',
              source: 'google_flights',
              pnr: null,
              flightNumber: designator.formatted,
              airline,
              origin: `${dep.iata} (${dep.name || dep.city || dep.iata})`,
              originCode: dep.iata,
              airportCode: arr.iata,
              airportName: meta?.name || arr.name || arr.iata,
              airportCity: meta?.city || arr.city || arr.iata,
              airportLat: meta?.lat ?? null,
              airportLng: meta?.lng ?? null,
              terminal: normalizeTerminal(arr.terminal, meta?.terminals?.[0] || 'T1'),
              flightType,
              departureTerminal: dep.terminal ? normalizeTerminal(dep.terminal, '') : '',
              departureGate: dep.gate || '',
              arrivalGate: arr.gate || '',
              baggageClaim: arr.baggage || '',
              scheduledDepartureTime: scheduledDep,
              scheduledArrivalTime: scheduledArr,
              scheduledArrivalRaw: arr.times?.scheduled?.time24 || scheduledArr,
              estimatedArrivalTime: arr.times?.estimatedActual?.time24 || scheduledArr,
              durationMinutes: 0,
              aircraft: f.additionalFlightInfo?.equipment?.name || '',
              travelDate,
              delayMinutes: delayMin,
              status: delayMin > 0 ? `Delayed +${delayMin}m` : `${statusWord}${statusDesc}`,
              googleFlightsUrl: gfUrl,
              googleSearchUrl
            },
            allLegs: extractOtherDayLegs(ft?.otherDays, designator, airline, travelDate)
          };
        }
      }

      const otherLegs = extractOtherDayLegs(ft?.otherDays, designator, designator.carrier, travelDate);
      if (otherLegs.length > 0) {
        const leg = otherLegs[0];
        const meta = await ensureAirportCoords(leg.airportCode, leg.airportName, leg.airportCity);
        const gfUrl = `https://www.google.com/travel/flights?q=${encodeURIComponent(
          `Flights from ${leg.originCode} to ${leg.airportCode} on ${travelDate}`
        )}`;
        return {
          primary: {
            ...leg,
            matchedBy: 'google_flights_live',
            source: 'google_flights',
            airportLat: meta?.lat ?? null,
            airportLng: meta?.lng ?? null,
            googleFlightsUrl: gfUrl,
            googleSearchUrl: `https://www.google.com/search?q=${encodeURIComponent(
              `${designator.carrier} ${designator.num} flight status`
            )}`
          },
          allLegs: otherLegs
        };
      }
    } catch {
      // continue to next source
    }
  }
  return null;
}

function extractOtherDayLegs(otherDaysObj, designator, fallbackAirline, travelDate) {
  if (!otherDaysObj || typeof otherDaysObj !== 'object') return [];
  const days = Object.values(otherDaysObj);
  const out = [];
  const seen = new Set();
  for (const day of days) {
    for (const fl of day?.flights || []) {
      const dep = fl?.departureAirport;
      const arr = fl?.arrivalAirport;
      const arrTime = fl?.arrivalTime24;
      if (!dep?.iata || !arr?.iata || !arrTime) continue;
      const key = `${dep.iata}->${arr.iata}@${arrTime}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        matchedBy: 'google_flights_live',
        source: 'google_flights',
        pnr: null,
        flightNumber: designator.formatted,
        airline: fallbackAirline,
        origin: `${dep.iata} (${dep.name || dep.city || dep.iata})`,
        originCode: dep.iata,
        airportCode: arr.iata,
        airportName: arr.name || arr.iata,
        airportCity: arr.city || arr.iata,
        terminal: 'T1',
        flightType: dep.country && arr.country && dep.country === arr.country ? 'domestic' : 'international',
        scheduledDepartureTime: fl.departureTime24 || '',
        scheduledArrivalTime: arrTime,
        travelDate,
        delayMinutes: 0,
        status: 'Scheduled · Live'
      });
    }
  }
  return out;
}

async function fetchLiveFlightIfConfigured(flightNumber) {
  const apiKey = process.env.AVIATIONSTACK_API_KEY;
  if (!apiKey) return null;
  const clean = flightNumber.replace('-', '');
  const json = await fetchJsonWithTimeout(
    `http://api.aviationstack.com/v1/flights?access_key=${encodeURIComponent(apiKey)}&flight_iata=${encodeURIComponent(clean)}`,
    {},
    3200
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
    terminal: normalizeTerminal(row.arrival?.terminal, 'T3'),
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
  const qCompact = q.replace(/[^a-z0-9]/g, '');
  const code = String(airportCode || '').trim().toUpperCase();
  return getAllFlightsMerged().filter((f) => {
    if (code && f.airportCode !== code) return false;
    if (!q) return true;
    const fCompact = f.flightNumber.toLowerCase().replace(/[^a-z0-9]/g, '');
    return (
      f.flightNumber.toLowerCase().includes(q) ||
      (qCompact && fCompact.includes(qCompact)) ||
      f.airline.toLowerCase().includes(q) ||
      f.origin.toLowerCase().includes(q) ||
      f.airportCode.toLowerCase().includes(q)
    );
  });
}

function enrichLegWithAirport(leg, airportMeta, travelDate, gfUrl, flightType = 'international') {
  const store = readStore();
  const delay = Number((store.flightDelays || {})[leg.flightNumber] || 0);
  const cleanCode = leg.flightNumber.replace('-', ' ');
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
    googleFlightsUrl: gfUrl,
    googleSearchUrl: `https://www.google.com/search?q=${encodeURIComponent(`${cleanCode} flight status`)}`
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

  const designator = parseFlightDesignator(q);
  if (designator) {
    const exact = await lookupFlightOrPnrAsync(q, date);
    if (!exact.error && exact.data) {
      const items = [exact.data];
      if (Array.isArray(exact.extraLegs)) {
        for (const extra of exact.extraLegs) {
          if (!items.some((x) => x.originCode === extra.originCode && x.scheduledArrivalTime === extra.scheduledArrivalTime)) {
            items.push(extra);
          }
        }
      }
      return [...items, ...local.filter((f) => f.flightNumber !== exact.data.flightNumber)];
    }
    return local;
  }

  // Natural route or city search on Google Flights (e.g. "DXB to DEL", "London to Delhi")
  const gfQuery = q.toLowerCase().includes('flight') ? `${q} on ${date}` : `Flights ${q} on ${date}`;
  const gfRes = await fetchGoogleFlightsQuery(gfQuery);
  const liveLegs = [];
  for (const leg of gfRes.legs.slice(0, 8)) {
    const meta = getAirportMetadata(leg.airportCode);
    liveLegs.push(enrichLegWithAirport(leg, meta, date, gfRes.googleFlightsUrl, 'international'));
  }

  const seen = new Set(local.map((f) => f.flightNumber));
  return [...local, ...liveLegs.filter((l) => !seen.has(l.flightNumber))];
}

export async function lookupFlightOrPnrAsync(rawQuery, travelDate) {
  const query = String(rawQuery || '').trim().toUpperCase();
  if (!query) {
    return { error: 'Enter a Flight Number or route to match live flights.', status: 400 };
  }

  const date =
    travelDate && /^\d{4}-\d{2}-\d{2}$/.test(travelDate)
      ? travelDate
      : new Date().toISOString().slice(0, 10);

  const compact = query.replace(/[^A-Z0-9]/gi, '');
  const designator = parseFlightDesignator(query);

  // 1. Check Admin overrides or user's existing Bookings / PNR records
  const store = readStore();
  const adminFlights = getAllFlightsMerged();
  const adminHit = adminFlights.find(
    (f) => f.flightNumber.replace(/[^A-Z0-9]/gi, '').toUpperCase() === compact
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
        googleFlightsUrl: `https://www.google.com/travel/flights?q=${encodeURIComponent(`${adminHit.flightNumber} on ${date}`)}`,
        googleSearchUrl: `https://www.google.com/search?q=${encodeURIComponent(`${adminHit.flightNumber} flight status`)}`,
        ...adminHit
      }
    };
  }

  const bookingPnrHit = (store.bookings || []).find(
    (b) =>
      b.id?.toUpperCase() === query ||
      (b.pnr && b.pnr.toUpperCase() === compact)
  );
  if (bookingPnrHit) {
    const airportMeta = getAirportMetadata(bookingPnrHit.airportCode);
    return {
      status: 200,
      data: {
        matchedBy: 'booking_pnr',
        source: 'booking_pnr',
        pnr: bookingPnrHit.pnr || bookingPnrHit.id,
        flightNumber: bookingPnrHit.flightNumber,
        airline: bookingPnrHit.flightNumber.split('-')[0],
        origin: bookingPnrHit.airportCode,
        airportCode: bookingPnrHit.airportCode,
        airportName: airportMeta?.name || bookingPnrHit.airportCode,
        airportCity: airportMeta?.city || bookingPnrHit.airportCode,
        airportLat: airportMeta?.lat ?? null,
        airportLng: airportMeta?.lng ?? null,
        terminal: bookingPnrHit.terminal,
        flightType: bookingPnrHit.flightType,
        scheduledArrivalTime: bookingPnrHit.eta?.scheduledArrivalTime || '',
        travelDate: bookingPnrHit.travelDate || date,
        status: bookingPnrHit.status,
        googleFlightsUrl: `https://www.google.com/travel/flights?q=${encodeURIComponent(`${bookingPnrHit.flightNumber} on ${date}`)}`
      }
    };
  }

  if (process.env.DISABLE_REMOTE_GEO === '1') {
    return {
      error: `Flight "${query}" not found in offline test database.`,
      status: 404
    };
  }

  // 2. If input matches a Flight Number (irrespective of dash/spaces): try Live AviationStack -> FlightStats -> ADSBDB + Google Flights
  if (designator) {
    const liveApi = await fetchLiveFlightIfConfigured(designator.formatted);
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
          googleFlightsUrl: `https://www.google.com/travel/flights?q=${encodeURIComponent(`${designator.carrier} ${designator.num} on ${date}`)}`,
          googleSearchUrl: `https://www.google.com/search?q=${encodeURIComponent(`${designator.carrier} ${designator.num} flight status`)}`,
          ...liveApi
        }
      };
    }

    const fsMatch = await fetchLiveFromFlightStats(designator, date);
    if (fsMatch?.primary) {
      return {
        status: 200,
        data: fsMatch.primary,
        extraLegs: fsMatch.allLegs
      };
    }

    // 3. Fallback: ADSBDB route -> Google Flights schedule lookup on date & next day
    const adsbRoute = await fetchAdsbdbRoute(designator);
    if (adsbRoute?.origin?.iata_code && adsbRoute?.destination?.iata_code) {
      const origCode = adsbRoute.origin.iata_code;
      const destCode = adsbRoute.destination.iata_code;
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

      for (const targetDate of [date, nextDateIso(date)]) {
        const gfRes = await fetchGoogleFlightsQuery(
          `Flights from ${origCode} to ${destCode} on ${targetDate}`,
          designator.compact
        );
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

  // 4. Route / natural query against Google Flights (e.g. "DXB to DEL")
  if (query.includes(' TO ') || query.includes(' ')) {
    const gfRes = await fetchGoogleFlightsQuery(`${rawQuery.trim()} flights on ${date}`, designator?.compact || '');
    const pick = gfRes.matchedLeg || gfRes.legs[0] || null;
    if (pick) {
      const meta = await ensureAirportCoords(pick.airportCode, pick.airportName);
      return {
        status: 200,
        data: enrichLegWithAirport(pick, meta, date, gfRes.googleFlightsUrl, 'international')
      };
    }
  }

  // Honest explanation if PNR or non-matching code entered
  if (!designator && /^[A-Z0-9]{5,7}$/.test(compact)) {
    return {
      error: `PNR "${query}" cannot be queried without airline reservation access. Please enter your Flight Number (e.g. EK512, AI302, 6E6112) or route (e.g. DXB to DEL).`,
      status: 404
    };
  }

  return {
    error: `No live flight schedule found for "${query}" on ${date}. Verify the flight number (e.g. EK512, AI302, 6E6112) or search by route (e.g. DXB to DEL).`,
    status: 404
  };
}
