import { AIRPORTS, PNR_REGISTRY } from '../data/catalog.mjs';
import { SCHEDULED_FLIGHTS_DB } from '../data/flightsCatalog.mjs';
import { readStore } from '../data/store.mjs';

export function getAllFlightsMerged() {
  const store = readStore();
  const byNum = new Map();
  for (const f of store.customFlights || []) {
    byNum.set(f.flightNumber.toUpperCase(), { ...f, source: 'admin_override' });
  }
  for (const f of SCHEDULED_FLIGHTS_DB) {
    const key = f.flightNumber.toUpperCase();
    if (!byNum.has(key)) {
      byNum.set(key, { ...f, source: 'scheduled_db' });
    }
  }
  const delays = store.flightDelays || {};
  return Array.from(byNum.values()).map((f) => {
    const delay = Number(delays[f.flightNumber] || 0);
    return {
      ...f,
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

async function fetchLiveFlightIfConfigured(flightNumber) {
  const apiKey = process.env.AVIATIONSTACK_API_KEY;
  if (!apiKey) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2200);
  try {
    const clean = flightNumber.replace('-', '');
    const res = await fetch(
      `http://api.aviationstack.com/v1/flights?access_key=${encodeURIComponent(apiKey)}&flight_iata=${encodeURIComponent(clean)}`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const row = json?.data?.[0];
    if (!row?.arrival) return null;
    const arrIso = row.arrival.estimated || row.arrival.scheduled || '';
    const hhmm = arrIso.length >= 16 ? arrIso.slice(11, 16) : '22:15';
    return {
      flightNumber,
      airline: row.airline?.name || 'Scheduled Carrier',
      origin: `${row.departure?.iata || 'INT'} (${row.departure?.airport || 'Origin'})`,
      airportCode: row.arrival?.iata || 'DEL',
      terminal: row.arrival?.terminal || 'T3',
      flightType: row.flight?.codeshared ? 'international' : 'domestic',
      scheduledArrivalTime: hhmm,
      status: row.flight_status === 'active' ? 'In Flight · Live' : row.flight_status || 'Scheduled',
      source: 'live_aviation_feed'
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupFlightOrPnrAsync(rawQuery, travelDate) {
  const query = String(rawQuery || '').trim().toUpperCase();
  if (!query) {
    return { error: 'Enter a PNR number or Flight Number.', status: 400 };
  }

  const date =
    travelDate && /^\d{4}-\d{2}-\d{2}$/.test(travelDate)
      ? travelDate
      : new Date().toISOString().slice(0, 10);

  const flights = getAllFlightsMerged();
  const pnrEntry = PNR_REGISTRY[query];
  if (pnrEntry) {
    const flight = flights.find((f) => f.flightNumber === pnrEntry.flightNumber);
    const airport = AIRPORTS.find((a) => a.code === flight.airportCode);
    return {
      status: 200,
      data: {
        matchedBy: 'pnr',
        pnr: pnrEntry.pnr,
        travelDate: date,
        airportName: airport?.name || flight.airportCode,
        ...flight
      }
    };
  }

  const normalizedFlight = query.replace(/\s+/g, '-');
  const exactFlight = flights.find(
    (f) =>
      f.flightNumber.toUpperCase() === normalizedFlight ||
      f.flightNumber.replace('-', '') === query.replace('-', '')
  );

  if (exactFlight) {
    const airport = AIRPORTS.find((a) => a.code === exactFlight.airportCode);
    return {
      status: 200,
      data: {
        matchedBy: 'flight',
        pnr: null,
        travelDate: date,
        airportName: airport?.name || exactFlight.airportCode,
        ...exactFlight
      }
    };
  }

  if (/^[A-Z0-9]{2,3}-?\d{2,4}$/.test(normalizedFlight)) {
    const formatted = normalizedFlight.includes('-')
      ? normalizedFlight
      : `${normalizedFlight.slice(0, 2)}-${normalizedFlight.slice(2)}`;
    const live = await fetchLiveFlightIfConfigured(formatted);
    if (live) {
      const airport = AIRPORTS.find((a) => a.code === live.airportCode) || AIRPORTS[0];
      return {
        status: 200,
        data: {
          matchedBy: 'live_api',
          pnr: null,
          travelDate: date,
          airportName: airport.name,
          ...live
        }
      };
    }

    const airport = AIRPORTS[0];
    return {
      status: 200,
      data: {
        matchedBy: 'custom_flight',
        pnr: null,
        flightNumber: formatted,
        airline: 'Scheduled Carrier',
        origin: 'Scheduled Arrival',
        airportCode: airport.code,
        terminal: 'T3',
        flightType: 'domestic',
        scheduledArrivalTime: '22:20',
        status: 'On Time',
        travelDate: date,
        airportName: airport.name
      }
    };
  }

  return {
    error: `Flight or PNR "${query}" not found. Try AI-302, EK-512, QP-1124, or PNR8842AI.`,
    status: 404
  };
}
