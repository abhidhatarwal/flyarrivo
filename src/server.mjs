import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AIRPORTS,
  KNOWN_PLACES,
  LUGGAGE_WEIGHTS,
  VEHICLE_CATEGORIES
} from './data/catalog.mjs';
import { resetStore } from './data/store.mjs';
import { getProfile, signInUser, signOutUser, signUpUser, updateProfile } from './services/profileService.mjs';
import {
  buildQuote,
  cancelBooking,
  createBooking,
  listBookings,
  lookupFlightOrPnr
} from './services/bookingService.mjs';
import { reverseGeocodeAsync, searchLocationsAsync } from './services/geoService.mjs';
import { listPools, matchBookingIntoPool, simulateFlightDelay } from './services/poolService.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const LEAFLET_DIR = path.resolve(__dirname, '../node_modules/leaflet/dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg'
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function serveFileFromDir(baseDir, reqSubPath, res, fallbackToIndex = false) {
  const resolved = path.resolve(baseDir, `.${reqSubPath}`);
  if (!resolved.startsWith(baseDir)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    if (fallbackToIndex) {
      const fallback = path.join(PUBLIC_DIR, 'index.html');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(fallback).pipe(res);
      return;
    }
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const ext = path.extname(resolved);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(resolved).pipe(res);
}

export function createAppServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    try {
      if (pathname === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, service: 'arrivo', phase: 2 });
        return;
      }

      if (pathname === '/api/config' && req.method === 'GET') {
        sendJson(res, 200, {
          googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || null,
          mapMode: process.env.GOOGLE_MAPS_API_KEY ? 'google' : 'leaflet-google-tiles'
        });
        return;
      }

      if (pathname === '/api/catalog' && req.method === 'GET') {
        sendJson(res, 200, {
          airports: AIRPORTS,
          places: KNOWN_PLACES,
          vehicleCategories: VEHICLE_CATEGORIES,
          luggageWeights: LUGGAGE_WEIGHTS
        });
        return;
      }

      if (pathname === '/api/destinations/search' && req.method === 'GET') {
        const q = url.searchParams.get('q') || '';
        const airportCode = url.searchParams.get('airportCode') || 'DEL';
        const results = await searchLocationsAsync(q, airportCode);
        sendJson(res, 200, { results });
        return;
      }

      if (pathname === '/api/destinations/reverse' && req.method === 'GET') {
        const lat = Number(url.searchParams.get('lat'));
        const lng = Number(url.searchParams.get('lng'));
        const fallbackLabel = url.searchParams.get('fallbackLabel') || '';
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          sendJson(res, 400, { error: 'Valid lat and lng are required.' });
          return;
        }
        const result = await reverseGeocodeAsync(lat, lng, fallbackLabel);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/flights/lookup' && req.method === 'GET') {
        const query = url.searchParams.get('query') || '';
        const date = url.searchParams.get('date') || '';
        const result = lookupFlightOrPnr(query, date);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/auth/signin' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = signInUser(body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/auth/signup' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = signUpUser(body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/auth/signout' && req.method === 'POST') {
        const result = signOutUser();
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/profile' && req.method === 'GET') {
        sendJson(res, 200, getProfile());
        return;
      }

      if (pathname === '/api/profile' && req.method === 'PUT') {
        const body = await readJsonBody(req);
        const result = updateProfile(body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/bookings/quote' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = buildQuote(body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/bookings' && req.method === 'GET') {
        sendJson(res, 200, { bookings: listBookings() });
        return;
      }

      if (pathname === '/api/bookings' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = createBooking(body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname.startsWith('/api/bookings/') && req.method === 'DELETE') {
        const id = decodeURIComponent(pathname.replace('/api/bookings/', ''));
        const result = cancelBooking(id);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/pools' && req.method === 'GET') {
        sendJson(res, 200, listPools());
        return;
      }

      if (pathname === '/api/pools/match' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = matchBookingIntoPool(body.bookingId);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/pools/simulate-delay' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = simulateFlightDelay(body.flightNumber, body.delayMinutes);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/test/reset' && req.method === 'POST') {
        const fresh = resetStore();
        sendJson(res, 200, fresh);
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: `API route ${req.method} ${pathname} not found.` });
        return;
      }

      if (pathname.startsWith('/vendor/leaflet/')) {
        const sub = pathname.replace('/vendor/leaflet', '');
        serveFileFromDir(LEAFLET_DIR, sub, res, false);
        return;
      }

      const staticPath = pathname === '/' ? '/index.html' : pathname;
      serveFileFromDir(PUBLIC_DIR, staticPath, res, true);
    } catch (err) {
      if (err instanceof SyntaxError) {
        sendJson(res, 400, { error: 'Invalid JSON request body.' });
        return;
      }
      sendJson(res, 500, { error: 'Internal server error', detail: err.message });
    }
  });
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`Arrivo Phase 1 server listening at http://${host}:${port}`);
  });
}
