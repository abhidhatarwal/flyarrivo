import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.DB_PATH = './data/unit-test-db.json';
process.env.DISABLE_REMOTE_GEO = '1';

const {
  buildSupabaseHeaders,
  flushRemoteStore,
  getStorageMode,
  hydrateRemoteStore,
  readStore,
  resetStore,
  writeStore
} = await import('../../src/data/store.mjs');
const {
  lookupFlightOrPnr,
  evaluateLuggageAndCapacity,
  computeCurbsideEta,
  buildQuote,
  createBooking,
  listBookings,
  cancelBooking
} = await import('../../src/services/bookingService.mjs');
const { searchLocationsAsync, reverseGeocodeAsync } = await import('../../src/services/geoService.mjs');
const { parseFlightDesignator, parseGoogleFlightsHtml, searchFlights } = await import('../../src/services/flightService.mjs');
const { adminAddOrUpdateFlight } = await import('../../src/services/adminService.mjs');
const {
  buildAuthCookies,
  updateProfile,
  signInUser,
  signUpUser,
  signOutUser,
  resolveSessionUser
} = await import('../../src/services/profileService.mjs');

test.beforeEach(() => {
  resetStore();
});

test.after(() => {
  const p = path.resolve(process.cwd(), './data/unit-test-db.json');
  if (fs.existsSync(p)) fs.unlinkSync(p);
});

test('Google Flights HTML parser extracts real carrier, route, times, and aircraft', () => {
  const sampleLeg = [
    null, null, null,
    'DXB', 'Dubai International Airport',
    'Indira Gandhi International Airport', 'DEL',
    null, [21, 30], null, [2, 10], 190,
    null, null, null, null, null,
    'Airbus A380', null, null, [2026, 12, 13], [2026, 12, 14],
    ['EK', '512', null, 'Emirates']
  ];
  const payload = JSON.stringify([null, null, [[[[null, null, [sampleLeg]]]]]]);
  const html = `<script>AF_initDataCallback({key: 'ds:1', hash: '9', data:${payload}, sideChannel: {}});</script>`;

  const parsed = parseGoogleFlightsHtml(html, 'EK512');
  assert.equal(parsed.legs.length, 1);
  assert.ok(parsed.matchedLeg);
  assert.equal(parsed.matchedLeg.flightNumber, 'EK-512');
  assert.equal(parsed.matchedLeg.airline, 'Emirates');
  assert.equal(parsed.matchedLeg.originCode, 'DXB');
  assert.equal(parsed.matchedLeg.airportCode, 'DEL');
  assert.equal(parsed.matchedLeg.scheduledDepartureTime, '21:30');
  assert.equal(parsed.matchedLeg.scheduledArrivalTime, '02:10');
  assert.equal(parsed.matchedLeg.aircraft, 'Airbus A380');
});

test('Flight designator parser normalizes missing hyphens, spaces, and case', () => {
  assert.deepEqual(parseFlightDesignator('ek512'), {
    carrier: 'EK',
    num: '512',
    compact: 'EK512',
    formatted: 'EK-512'
  });
  assert.deepEqual(parseFlightDesignator('6e 6112'), {
    carrier: '6E',
    num: '6112',
    compact: '6E6112',
    formatted: '6E-6112'
  });
  assert.deepEqual(parseFlightDesignator('AI--302'), {
    carrier: 'AI',
    num: '302',
    compact: 'AI302',
    formatted: 'AI-302'
  });
});

test('Clean initial store has zero fake candidates and resolves admin-added flights cleanly', async () => {
  assert.equal(searchFlights('', 'DEL').length, 0);

  adminAddOrUpdateFlight({
    flightNumber: 'EK-512',
    airline: 'Emirates',
    origin: 'DXB (Dubai)',
    airportCode: 'DEL',
    terminal: 'T3',
    flightType: 'international',
    scheduledArrivalTime: '02:10'
  });

  const byFlight = await lookupFlightOrPnr('EK-512', '2026-12-13');
  assert.equal(byFlight.status, 200);
  assert.equal(byFlight.data.airline, 'Emirates');
  assert.equal(byFlight.data.airportCode, 'DEL');
});

test('Destination search & reverse geocoding resolve cleanly', async () => {
  const res = await searchLocationsAsync('Cyber City', 'DEL');
  assert.ok(res.length >= 1);

  const rev = await reverseGeocodeAsync(28.4807, 77.0802, 'MG Road');
  assert.ok(rev.label.includes('MG Road'));
});

test('Curbside ETA calculates international + baggage buffer and flags night arrivals', () => {
  const eta = computeCurbsideEta({
    scheduledArrivalTime: '22:15',
    flightType: 'international',
    luggage: { cabin: 1, checkin: 1, oversized: 0 }
  });
  assert.equal(eta.totalBufferMin, 43);
  assert.equal(eta.curbsideReadyTime, '22:58');
  assert.equal(eta.isNightArrival, true);
});

test('Luggage capacity rejects Economy overload and recommends Sedan', () => {
  const check = evaluateLuggageAndCapacity({
    passengers: 2,
    luggage: { cabin: 2, checkin: 2, oversized: 0 },
    vehicleCategory: 'economy'
  });
  assert.equal(check.data.compatible, false);
  assert.equal(check.data.recommendedUpgrade.id, 'sedan');
});

test('Multi-user Sign Up (Passenger & Driver Partner), Sign In and isolated bookings', () => {
  const up1 = signUpUser({
    fullName: 'Neha Verma',
    phone: '+91 98111 22334',
    email: 'neha@example.com',
    gender: 'female',
    password: 'secret'
  });
  assert.equal(up1.status, 201);
  assert.equal(up1.data.profileCompleted, false);

  const dup = signUpUser({
    fullName: 'Dup',
    phone: '+91 98111 22334',
    email: 'neha@example.com',
    password: 'secret'
  });
  assert.equal(dup.status, 409);

  const updated = updateProfile(up1.data.id, {
    emergencyContactName: 'Raj Verma',
    emergencyContactPhone: '+91 98111 00001',
    preferredCabCategory: 'suv',
    profileCompleted: true
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.profileCompleted, true);

  const drv = signUpUser({
    role: 'driver',
    fullName: 'Vikram Driver',
    phone: '+91 98111 88899',
    email: 'vikram.drv@example.com',
    airportCode: 'DEL',
    vehicleCategory: 'sedan',
    vehicleModel: 'Maruti Dzire',
    licensePlate: 'DL1ZA1234',
    password: 'secret'
  });
  assert.equal(drv.status, 201);
  assert.equal(drv.data.role, 'driver');

  signOutUser(drv.token);
  const inn = signInUser({ identifier: 'neha@example.com', password: 'secret' });
  assert.equal(inn.status, 200);
  const session = resolveSessionUser({ headers: { cookie: `vayora_sid=${inn.token}` } });
  assert.equal(session.user.email, 'neha@example.com');

  // Signed-in account cookie survives /tmp or cold-start store wipe
  const cookies = buildAuthCookies(inn.fullUser, inn.token).map((c) => c.split(';')[0]).join('; ');
  resetStore();
  const recovered = resolveSessionUser({ headers: { cookie: cookies } });
  assert.ok(recovered.user);
  assert.equal(recovered.user.email, 'neha@example.com');

  const unconfirmed = createBooking({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'EK-512',
    scheduledArrivalTime: '02:10',
    vehicleCategory: 'sedan',
    dropPin: { lat: 28.4807, lng: 77.0802, confirmed: false }
  }, inn.data);
  assert.equal(unconfirmed.status, 400);

  const baseQuote = buildQuote({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'EK-512',
    scheduledArrivalTime: '02:10',
    vehicleCategory: 'sedan',
    dropPin: { lat: 28.4807, lng: 77.0802, confirmed: false }
  }, inn.data);
  assert.equal(baseQuote.status, 200);

  const created = createBooking({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'EK-512',
    scheduledArrivalTime: '02:10',
    vehicleCategory: 'sedan',
    dropPin: { lat: 28.4807, lng: 77.0802, label: 'MG Road', confirmed: true }
  }, inn.data);
  assert.equal(created.status, 201);
  assert.equal(listBookings(inn.data.id).length, 1);

  const cancelled = cancelBooking(created.data.id, inn.data.id);
  assert.equal(cancelled.status, 200);
});

test('Supabase persistence adapter formats headers cleanly, hydrates rows, and flushes diff upserts/deletes', async () => {
  const secretHeaders = buildSupabaseHeaders('sb_secret_test_123');
  assert.equal(secretHeaders.apikey, 'sb_secret_test_123');
  assert.equal(secretHeaders.Authorization, undefined);

  const legacyHeaders = buildSupabaseHeaders('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test');
  assert.equal(legacyHeaders.Authorization, 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test');

  const origFetch = globalThis.fetch;
  const origUrl = process.env.SUPABASE_URL;
  const origKey = process.env.SUPABASE_SECRET_KEY;
  const calls = [];

  try {
    process.env.SUPABASE_URL = 'https://ypirkamnhorinecnqiud.supabase.co';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_123';
    assert.equal(getStorageMode(), 'supabase-postgres');

    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
      const reqUrl = String(url);
      if ((init.method || 'GET') === 'GET') {
        if (reqUrl.includes('/rest/v1/users?')) {
          return new Response(
            JSON.stringify([
              {
                id: 'usr-admin',
                role: 'admin',
                full_name: 'Vayora Link Ops Admin',
                email: 'admin@vayoralink.live',
                data: { id: 'usr-admin', role: 'admin', fullName: 'Vayora Link Ops Admin', email: 'admin@vayoralink.live' }
              }
            ]),
            { status: 200 }
          );
        }
        return new Response('[]', { status: 200 });
      }
      return new Response(null, { status: 204 });
    };

    await hydrateRemoteStore();
    const state = readStore();
    assert.equal(state.users[0].id, 'usr-admin');

    state.complaints.push({
      id: 'CMP-1234',
      userId: null,
      userName: 'Tester',
      subject: 'Test ticket',
      details: 'Checking Supabase sync',
      status: 'OPEN',
      createdAt: '2026-12-17T06:00:00Z'
    });
    writeStore(state);
    await flushRemoteStore();

    const complaintUpsert = calls.find((c) => c.method === 'POST' && c.url.includes('/rest/v1/complaints'));
    assert.ok(complaintUpsert);
    assert.equal(complaintUpsert.body[0].id, 'CMP-1234');
  } finally {
    globalThis.fetch = origFetch;
    if (origUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = origUrl;
    if (origKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = origKey;
  }
});
