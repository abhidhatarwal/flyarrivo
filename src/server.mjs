import crypto from 'node:crypto';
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
import {
  flushRemoteStore,
  getStorageMode,
  hydrateRemoteStore,
  readStore,
  resetStore,
  writeStore
} from './data/store.mjs';
import {
  buildAuthCookies,
  changeUserPassword,
  clearAuthCookies,
  completePasswordReset,
  getProfileForRequest,
  requestPasswordReset,
  resolveSessionUser,
  sendSignupEmailOtp,
  sendVerificationOtp,
  signInUser,
  signOutUser,
  signUpUser,
  updateDriverDocuments,
  updateProfile,
  verifySignupEmailOtp,
  verifyVerificationOtp
} from './services/profileService.mjs';
import {
  buildQuote,
  cancelBookingWithRefund,
  createBooking,
  listBookings,
  lookupFlightOrPnr
} from './services/bookingService.mjs';
import { searchFlightsAsync } from './services/flightService.mjs';
import { reverseGeocodeAsync, searchLocationsAsync } from './services/geoService.mjs';
import { listPools, matchBookingIntoPool } from './services/poolService.mjs';
import {
  advanceTripProgress,
  createTripShare,
  dispatchPoolCab,
  listPoolMessages,
  payPoolShare,
  postPoolMessage,
  triggerSosAlert,
  verifyBoardingOtp
} from './services/dispatchService.mjs';
import {
  adminAddOrUpdateFlight,
  adminBackfillPool,
  adminDispatchPool,
  adminResolveSos,
  adminReviewDriver,
  adminToggleUserKyc,
  adminUpdateFlightDelay,
  getAdminOverview
} from './services/adminService.mjs';
import {
  driverAcceptPool,
  driverArriveAtBay,
  driverDropNextStop,
  driverVerifyBoard,
  getDriverQueue,
  updateDriverLocation
} from './services/driverService.mjs';
import {
  createPoolPaymentOrder,
  getPaymentGatewayConfig,
  verifyAndCapturePayment
} from './services/paymentService.mjs';
import {
  clearTestInbox,
  getLastTestInboxCode,
  getNotificationProviderStatus,
  listNotificationsForUser
} from './services/notificationsService.mjs';
import {
  createHotelConciergeTransfer,
  getAirlineTransferOffer,
  listCorporatePolicies,
  upsertCorporatePolicy
} from './services/b2bService.mjs';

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
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg'
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      return req.body.trim() ? JSON.parse(req.body) : {};
    }
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
  }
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
      if (fs.existsSync(fallback)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(fallback));
        return;
      }
    }
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const ext = path.extname(resolved);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  res.end(fs.readFileSync(resolved));
}

function requireUser(req, res) {
  const { user } = resolveSessionUser(req);
  if (!user) {
    sendJson(res, 401, { error: 'Please sign in to continue.' });
    return null;
  }
  return user;
}

function requireAdmin(req, res) {
  const user = requireUser(req, res);
  if (!user) return null;
  if (user.role !== 'admin') {
    sendJson(res, 403, { error: 'Admin access required.' });
    return null;
  }
  return user;
}

function requireDriver(req, res) {
  const user = requireUser(req, res);
  if (!user) return null;
  if (user.role !== 'driver' && user.role !== 'admin') {
    sendJson(res, 403, { error: 'Driver partner access required.' });
    return null;
  }
  return user;
}

function isHttpsRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
  return proto.includes('https') || process.env.VERCEL_ENV === 'production';
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPublicTripTrackPage(pool) {
  if (!pool) {
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Trip Not Found · Vayora Link</title></head><body style="font-family:-apple-system,sans-serif;background:#faf6ec;color:#071636;padding:32px 16px;text-align:center;"><h1>Trip Link Not Found</h1><p>This Vayora Link shared ride link may have expired or is invalid.</p><a href="/" style="color:#0b214d;font-weight:700;">Open Vayora Link</a></body></html>`;
  }
  const driver = pool.dispatch?.driverName || 'Assigned Driver';
  const vehicle = pool.dispatch ? `${pool.dispatch.vehicleModel} · ${pool.dispatch.licensePlate}` : 'Dispatching';
  const stage = pool.trip?.stage || pool.status || 'SCHEDULED';
  const loc = pool.dispatch?.driverLocation;
  const locHtml = loc
    ? `<div style="margin:12px 0;padding:10px 12px;border-radius:10px;background:#e7eef9;color:#071636;font-size:13px;"><strong>Live Cab GPS:</strong> ${escapeHtml(loc.lat)}, ${escapeHtml(loc.lng)} · ${escapeHtml(loc.speedKmph || 30)} km/h <br/><a href="https://maps.google.com/?q=${escapeHtml(loc.lat)},${escapeHtml(loc.lng)}" target="_blank" rel="noopener" style="color:#0b214d;font-weight:700;">Open Live Pin in Maps →</a></div>`
    : `<div style="margin:12px 0;padding:10px 12px;border-radius:10px;background:#f0eadb;color:#4d5a73;font-size:13px;">Live cab GPS awaiting driver update · Page auto-refreshes every 15s.</div>`;
  const stopsHtml = (pool.stops || [])
    .map(
      (s, i) =>
        `<li style="margin:6px 0;"><strong>Stop ${i + 1}:</strong> ${escapeHtml(s.dropAreaLabel || 'Drop Point')} · ${escapeHtml(s.displayName || 'Traveler')}</li>`
    )
    .join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta http-equiv="refresh" content="15"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Live Trip ${escapeHtml(pool.id)} · Vayora Link</title></head><body style="margin:0;font-family:-apple-system,sans-serif;background:#071636;color:#faf6ec;min-height:100vh;padding:24px 16px;"><div style="max-width:460px;margin:0 auto;background:#fffdf9;color:#0c172e;border-radius:16px;padding:20px;box-shadow:0 10px 30px rgba(0,0,0,0.3);"><div style="font-size:12px;font-weight:800;letter-spacing:0.08em;color:#0b214d;">VAYORA LINK LIVE TRIP</div><h1 style="margin:6px 0 4px;font-size:20px;">${escapeHtml(pool.airportCode)} ${escapeHtml(pool.terminal || '')} · ${escapeHtml(stage)}</h1><p style="margin:0 0 14px;color:#4d5a73;font-size:14px;">Pool ${escapeHtml(pool.id)} · Driver: <strong>${escapeHtml(driver)}</strong> (${escapeHtml(vehicle)})</p>${locHtml}<div style="background:#faf6ec;border:1px solid #dcd5c3;border-radius:12px;padding:12px;"><div style="font-weight:700;margin-bottom:6px;">Scheduled Stops</div><ol style="margin:0;padding-left:18px;font-size:14px;">${stopsHtml}</ol></div><p style="margin:14px 0 0;font-size:13px;color:#4d5a73;">24/7 Safety Desk: +91 11 4000 9112 · Passenger Helpline: 1800-112-900</p></div></body></html>`;
}

export async function handleAppRequest(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const secureCookie = isHttpsRequest(req);

  try {
    if (pathname.startsWith('/api/') || pathname.startsWith('/track/')) {
      await hydrateRemoteStore();
    }

    if (pathname === '/api/health' && req.method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        service: 'vayora-link',
        phase: 5,
        storage: getStorageMode()
      });
      return;
    }

    if (pathname.startsWith('/track/') && req.method === 'GET') {
      const shareToken = decodeURIComponent(pathname.slice('/track/'.length)).trim().toUpperCase();
      const store = readStore();
      const pool = (store.pools || []).find(
        (p) => String(p.trip?.shareToken || '').toUpperCase() === shareToken
      );
      res.writeHead(pool ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderPublicTripTrackPage(pool));
      return;
    }

      if (pathname === '/api/config' && req.method === 'GET') {
        const gw = getPaymentGatewayConfig();
        sendJson(res, 200, {
          googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || null,
          mapMode: process.env.GOOGLE_MAPS_API_KEY ? 'google' : 'leaflet-google-tiles',
          paymentGateway: {
            provider: gw.provider,
            configured: gw.configured,
            razorpayKeyId: gw.razorpayKeyId
          },
          notifications: getNotificationProviderStatus(),
          aviationStackConfigured: Boolean(process.env.AVIATIONSTACK_API_KEY)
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

      // Auth Routes
      if (pathname === '/api/auth/signin' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = signInUser(body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data, {
          'Set-Cookie': buildAuthCookies(result.fullUser, result.token, { isSecure: secureCookie })
        });
        return;
      }

      if (pathname === '/api/auth/signup/send-otp' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await sendSignupEmailOtp(body.email);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/auth/signup/verify-otp' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = verifySignupEmailOtp(body.email, body.code);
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
        sendJson(res, result.status, result.data, {
          'Set-Cookie': buildAuthCookies(result.fullUser, result.token, { isSecure: secureCookie })
        });
        return;
      }

      if (pathname === '/api/auth/signout' && req.method === 'POST') {
        const { token } = resolveSessionUser(req);
        const result = signOutUser(token);
        sendJson(res, result.status, result.data, {
          'Set-Cookie': clearAuthCookies({ isSecure: secureCookie })
        });
        return;
      }

      if (pathname === '/api/auth/send-otp' && req.method === 'POST') {
        const user = requireUser(req, res);
        if (!user) return;
        const body = await readJsonBody(req);
        const result = await sendVerificationOtp(user.id, body.channel || 'phone');
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/auth/verify-otp' && req.method === 'POST') {
        const user = requireUser(req, res);
        if (!user) return;
        const body = await readJsonBody(req);
        const result = verifyVerificationOtp(user.id, body.code);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data, {
          'Set-Cookie': buildAuthCookies(result.fullUser, crypto.randomBytes(24).toString('hex'), { isSecure: secureCookie })
        });
        return;
      }

      if (pathname === '/api/auth/forgot-password' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await requestPasswordReset(body.identifier);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/auth/reset-password' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = completePasswordReset(body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/auth/change-password' && req.method === 'POST') {
        const user = requireUser(req, res);
        if (!user) return;
        const body = await readJsonBody(req);
        const result = changeUserPassword(user.id, body.currentPassword, body.newPassword);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/notifications' && req.method === 'GET') {
        const { user } = resolveSessionUser(req);
        if (!user) {
          sendJson(res, 200, { notifications: [] });
          return;
        }
        sendJson(res, 200, { notifications: listNotificationsForUser(user.id) });
        return;
      }

      // Profile
      if (pathname === '/api/profile' && req.method === 'GET') {
        sendJson(res, 200, getProfileForRequest(req));
        return;
      }

      if (pathname === '/api/profile' && req.method === 'PUT') {
        const { user, token } = resolveSessionUser(req);
        if (!user) {
          sendJson(res, 401, { error: 'Please sign in to continue.' });
          return;
        }
        const body = await readJsonBody(req);
        const result = updateProfile(user.id, body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data, {
          'Set-Cookie': buildAuthCookies(result.fullUser, token || crypto.randomBytes(24).toString('hex'), { isSecure: secureCookie })
        });
        return;
      }

      // Flights & Geo Search
      if (pathname === '/api/flights/lookup' && req.method === 'GET') {
        const query = url.searchParams.get('query') || '';
        const date = url.searchParams.get('date') || '';
        const result = await lookupFlightOrPnr(query, date);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/flights/search' && req.method === 'GET') {
        const q = url.searchParams.get('q') || '';
        const airportCode = url.searchParams.get('airportCode') || '';
        const date = url.searchParams.get('date') || '';
        const flights = await searchFlightsAsync(q, airportCode, date);
        sendJson(res, 200, { flights });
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

      // Bookings
      if (pathname === '/api/bookings/quote' && req.method === 'POST') {
        const { user } = resolveSessionUser(req);
        const body = await readJsonBody(req);
        const result = buildQuote(body, user);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/bookings' && req.method === 'GET') {
        const { user } = resolveSessionUser(req);
        if (!user) {
          sendJson(res, 200, { bookings: [] });
          return;
        }
        sendJson(res, 200, { bookings: listBookings(user.id) });
        return;
      }

      if (pathname === '/api/bookings' && req.method === 'POST') {
        const user = requireUser(req, res);
        if (!user) return;
        const body = await readJsonBody(req);
        const result = createBooking(body, user);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname.startsWith('/api/bookings/') && req.method === 'DELETE') {
        const user = requireUser(req, res);
        if (!user) return;
        const id = decodeURIComponent(pathname.replace('/api/bookings/', ''));
        const result = await cancelBookingWithRefund(id, user.id, user.role === 'admin');
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      // Pools (Phase 2) & Dispatch / Safety / Payment (Phase 3)
      if (pathname === '/api/pools' && req.method === 'GET') {
        const { user } = resolveSessionUser(req);
        if (!user) {
          sendJson(res, 200, { pools: [], flightDelays: {} });
          return;
        }
        sendJson(res, 200, listPools(user.id));
        return;
      }

      if (pathname === '/api/pools/match' && req.method === 'POST') {
        const user = requireUser(req, res);
        if (!user) return;
        const body = await readJsonBody(req);
        const result = matchBookingIntoPool(body.bookingId);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        // Automatically pre-assign cab before landing (Phase 3!)
        const dispatched = dispatchPoolCab(result.data.id, user.id, user.role === 'admin');
        sendJson(res, 200, dispatched.data || result.data);
        return;
      }

      if (pathname === '/api/payments/create-order' && req.method === 'POST') {
        const user = requireUser(req, res);
        if (!user) return;
        const body = await readJsonBody(req);
        const result = await createPoolPaymentOrder(body.poolId, body.paymentMethod, user);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/payments/verify' && req.method === 'POST') {
        const user = requireUser(req, res);
        if (!user) return;
        const body = await readJsonBody(req);
        const result = await verifyAndCapturePayment(body.poolId, body, user);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      const poolChatMatch = /^\/api\/pools\/([^/]+)\/messages$/.exec(pathname);
      if (poolChatMatch) {
        const user = requireUser(req, res);
        if (!user) return;
        const poolId = decodeURIComponent(poolChatMatch[1]);
        if (req.method === 'GET') {
          const result = listPoolMessages(poolId, user);
          if (result.error) {
            sendJson(res, result.status, { error: result.error });
            return;
          }
          sendJson(res, result.status, result.data);
          return;
        }
        if (req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = postPoolMessage(poolId, body.message, user);
          if (result.error) {
            sendJson(res, result.status, { error: result.error });
            return;
          }
          sendJson(res, result.status, result.data);
          return;
        }
      }

      const poolActionMatch = /^\/api\/pools\/([^/]+)\/(dispatch|verify-otp|advance-trip|share|sos|pay)$/.exec(pathname);
      if (poolActionMatch && req.method === 'POST') {
        const user = requireUser(req, res);
        if (!user) return;
        const poolId = decodeURIComponent(poolActionMatch[1]);
        const action = poolActionMatch[2];
        const body = await readJsonBody(req);

        let result;
        if (action === 'dispatch') {
          result = dispatchPoolCab(poolId, user.id, user.role === 'admin');
        } else if (action === 'verify-otp') {
          result = verifyBoardingOtp(poolId, body.otp, user.id);
        } else if (action === 'advance-trip') {
          result = advanceTripProgress(poolId, user.id);
        } else if (action === 'share') {
          result = createTripShare(poolId, user.id);
        } else if (action === 'sos') {
          result = await triggerSosAlert(poolId, body.note, user);
        } else if (action === 'pay') {
          result = await payPoolShare(poolId, body.paymentMethod, user);
        }

        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      // Admin Operations Endpoints
      if (pathname === '/api/admin/overview' && req.method === 'GET') {
        const admin = requireAdmin(req, res);
        if (!admin) return;
        sendJson(res, 200, getAdminOverview());
        return;
      }

      const adminKycMatch = /^\/api\/admin\/users\/([^/]+)\/kyc$/.exec(pathname);
      if (adminKycMatch && req.method === 'POST') {
        const admin = requireAdmin(req, res);
        if (!admin) return;
        const body = await readJsonBody(req);
        const result = adminToggleUserKyc(decodeURIComponent(adminKycMatch[1]), body.kycVerified);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      const adminDrvReviewMatch = /^\/api\/admin\/users\/([^/]+)\/driver-review$/.exec(pathname);
      if (adminDrvReviewMatch && req.method === 'POST') {
        const admin = requireAdmin(req, res);
        if (!admin) return;
        const body = await readJsonBody(req);
        const result = adminReviewDriver(decodeURIComponent(adminDrvReviewMatch[1]), body.status, body.note);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/admin/flights' && req.method === 'POST') {
        const admin = requireAdmin(req, res);
        if (!admin) return;
        const body = await readJsonBody(req);
        const result = adminAddOrUpdateFlight(body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/admin/flights/delay' && req.method === 'POST') {
        const admin = requireAdmin(req, res);
        if (!admin) return;
        const body = await readJsonBody(req);
        const result = adminUpdateFlightDelay(body.flightNumber, body.delayMinutes);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      const adminDispatchMatch = /^\/api\/admin\/pools\/([^/]+)\/dispatch$/.exec(pathname);
      if (adminDispatchMatch && req.method === 'POST') {
        const admin = requireAdmin(req, res);
        if (!admin) return;
        const result = adminDispatchPool(decodeURIComponent(adminDispatchMatch[1]));
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      const adminSosMatch = /^\/api\/admin\/sos\/([^/]+)\/resolve$/.exec(pathname);
      if (adminSosMatch && req.method === 'POST') {
        const admin = requireAdmin(req, res);
        if (!admin) return;
        const result = adminResolveSos(decodeURIComponent(adminSosMatch[1]));
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      const adminBookDelMatch = /^\/api\/admin\/bookings\/([^/]+)$/.exec(pathname);
      if (adminBookDelMatch && req.method === 'DELETE') {
        const admin = requireAdmin(req, res);
        if (!admin) return;
        const result = await cancelBookingWithRefund(decodeURIComponent(adminBookDelMatch[1]), null, true);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      const adminBackfillMatch = /^\/api\/admin\/bookings\/([^/]+)\/backfill$/.exec(pathname);
      if (adminBackfillMatch && req.method === 'POST') {
        const admin = requireAdmin(req, res);
        if (!admin) return;
        const result = adminBackfillPool(decodeURIComponent(adminBackfillMatch[1]));
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      // Phase 4: Driver Partner Portal Routes
      if (pathname === '/api/driver/queue' && req.method === 'GET') {
        const driver = requireDriver(req, res);
        if (!driver) return;
        sendJson(res, 200, getDriverQueue(driver));
        return;
      }

      if (pathname === '/api/driver/documents' && req.method === 'PUT') {
        const driver = requireDriver(req, res);
        if (!driver) return;
        const body = await readJsonBody(req);
        const result = updateDriverDocuments(driver.id, body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      const driverActionMatch = /^\/api\/driver\/pools\/([^/]+)\/(accept|arrive-bay|board|drop-next|location)$/.exec(pathname);
      if (driverActionMatch && req.method === 'POST') {
        const driver = requireDriver(req, res);
        if (!driver) return;
        const poolId = decodeURIComponent(driverActionMatch[1]);
        const action = driverActionMatch[2];
        const body = await readJsonBody(req);
        let result;
        if (action === 'accept') result = driverAcceptPool(poolId, driver);
        else if (action === 'arrive-bay') result = await driverArriveAtBay(poolId);
        else if (action === 'board') result = driverVerifyBoard(poolId, body.otp);
        else if (action === 'drop-next') result = driverDropNextStop(poolId);
        else if (action === 'location') result = updateDriverLocation(poolId, body, driver);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      // Phase 5: B2B Partnerships (Corporate, Airline/OTA, Hotel Concierge)
      if (pathname === '/api/b2b/policies' && req.method === 'GET') {
        sendJson(res, 200, { policies: listCorporatePolicies() });
        return;
      }

      if (pathname === '/api/b2b/policies' && req.method === 'POST') {
        const admin = requireAdmin(req, res);
        if (!admin) return;
        const body = await readJsonBody(req);
        const result = upsertCorporatePolicy(body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/b2b/airline-offer' && req.method === 'GET') {
        const pnr = url.searchParams.get('pnr') || 'PNR8842AI';
        const result = await getAirlineTransferOffer(pnr);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      if (pathname === '/api/b2b/hotel-dispatch' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await createHotelConciergeTransfer(body);
        if (result.error) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, result.data);
        return;
      }

      // Support / Complaints (About Us)
      if (pathname === '/api/support/complaints' && req.method === 'GET') {
        const store = readStore();
        const { user } = resolveSessionUser(req);
        const list = user
          ? (user.role === 'admin' ? (store.complaints || []) : (store.complaints || []).filter((c) => c.userId === user.id))
          : (store.complaints || []).filter((c) => !c.userId);
        sendJson(res, 200, { complaints: list });
        return;
      }

      if (pathname === '/api/support/complaints' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const subject = String(body.subject || '').trim();
        const details = String(body.details || '').trim();
        const contactEmail = String(body.contactEmail || '').trim();
        if (!subject || !details) {
          sendJson(res, 400, { error: 'Please provide both a subject and complaint details.' });
          return;
        }
        const store = readStore();
        const { user } = resolveSessionUser(req);
        const ticket = {
          id: `CMP-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          userId: user?.id || null,
          userName: user?.fullName || body.name || 'Guest',
          contactEmail: contactEmail || user?.email || '',
          category: String(body.category || 'Ride Experience'),
          bookingRef: String(body.bookingRef || '').trim(),
          subject,
          details,
          status: 'OPEN',
          createdAt: new Date().toISOString()
        };
        store.complaints.unshift(ticket);
        writeStore(store);
        sendJson(res, 201, ticket);
        return;
      }

      if (pathname === '/api/test/last-otp' && req.method === 'GET') {
        if (
          process.env.VERCEL ||
          process.env.NODE_ENV === 'production' ||
          process.env.DISABLE_REMOTE_GEO !== '1'
        ) {
          sendJson(res, 403, { error: 'Test inbox disabled.' });
          return;
        }
        const email = url.searchParams.get('email') || '';
        const code = getLastTestInboxCode(email);
        sendJson(res, code ? 200 : 404, code ? { email, code } : { error: 'No OTP in test inbox.' });
        return;
      }

      if (pathname === '/api/test/reset' && req.method === 'POST') {
        if (
          process.env.VERCEL_ENV === 'production' ||
          (process.env.NODE_ENV === 'production' && process.env.ALLOW_TEST_RESET !== '1')
        ) {
          sendJson(res, 403, { error: 'Test reset endpoint is disabled in production.' });
          return;
        }
        clearTestInbox();
        const fresh = resetStore();
        sendJson(res, 200, { ok: true, users: fresh.users.length }, {
          'Set-Cookie': clearAuthCookies({ isSecure: secureCookie })
        });
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: `API route ${req.method} ${pathname} not found.` });
        return;
      }

      if (pathname.startsWith('/vendor/leaflet/')) {
        const sub = pathname.replace('/vendor/leaflet', '');
        const builtLeafletDir = path.join(PUBLIC_DIR, 'vendor', 'leaflet');
        const targetDir = fs.existsSync(path.join(builtLeafletDir, `.${sub}`)) ? builtLeafletDir : LEAFLET_DIR;
        serveFileFromDir(targetDir, sub, res, false);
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
}

async function runWithFlushedResponse(req, res) {
  let buffered = null;
  const proxyHeaders = {};
  const proxyRes = {
    setHeader(name, value) {
      proxyHeaders[name] = value;
      return proxyRes;
    },
    writeHead(statusCode, headers = {}) {
      buffered = {
        statusCode,
        headers: { ...proxyHeaders, ...headers },
        body: buffered?.body
      };
      return proxyRes;
    },
    end(body) {
      if (!buffered) {
        buffered = { statusCode: 200, headers: { ...proxyHeaders }, body };
      } else {
        buffered.body = body;
      }
      proxyRes.writableEnded = true;
    },
    writableEnded: false
  };

  await handleAppRequest(req, proxyRes);
  await flushRemoteStore();

  if (buffered && !res.writableEnded) {
    res.writeHead(buffered.statusCode || 200, buffered.headers || {});
    res.end(buffered.body);
  }
}

export function createAppServer() {
  return http.createServer((req, res) => runWithFlushedResponse(req, res));
}

// Vercel Node Framework default export handler
export default async function vercelHandler(req, res) {
  await runWithFlushedResponse(req, res);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun && !process.env.VERCEL) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`Vayora Link server listening at http://${host}:${port}`);
  });
}
