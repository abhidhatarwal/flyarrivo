import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.DB_PATH = './data/unit-test-db.json';
process.env.DISABLE_REMOTE_GEO = '1';

const { resetStore } = await import('../../src/data/store.mjs');
const {
  lookupFlightOrPnr,
  searchDestinations,
  evaluateLuggageAndCapacity,
  computeCurbsideEta,
  buildQuote,
  createBooking,
  listBookings,
  cancelBooking
} = await import('../../src/services/bookingService.mjs');
const { searchLocationsAsync, reverseGeocodeAsync } = await import('../../src/services/geoService.mjs');
const { searchFlights } = await import('../../src/services/flightService.mjs');
const {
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

test('Flights database contains multi-airport scheduled arrivals and resolves PNR/Flight', async () => {
  const allDel = searchFlights('', 'DEL');
  assert.ok(allDel.length >= 15);
  assert.ok(allDel.some((f) => f.flightNumber === 'EK-512'));

  const byFlight = await lookupFlightOrPnr('EK-512', '2026-12-12');
  assert.equal(byFlight.status, 200);
  assert.equal(byFlight.data.airline, 'Emirates');
  assert.equal(byFlight.data.airportCode, 'DEL');

  const byPnr = await lookupFlightOrPnr('PNR8842AI', '2026-12-12');
  assert.equal(byPnr.status, 200);
  assert.equal(byPnr.data.matchedBy, 'pnr');
  assert.equal(byPnr.data.flightNumber, 'AI-302');
});

test('Destination search finds known places and synthesizes custom destinations from anywhere', async () => {
  const known = searchDestinations('Cyber City', 'DEL');
  assert.ok(known.some((d) => d.label.includes('Cyber City')));

  const custom = await searchLocationsAsync('Sector 45 Gurugram Phase 2', 'DEL');
  assert.ok(custom.some((d) => d.source === 'preferred' && d.label === 'Sector 45 Gurugram Phase 2'));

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

test('Multi-user Sign Up, Sign In, Profile Setup and per-user data isolation', () => {
  const up = signUpUser({
    fullName: 'Neha Verma',
    phone: '+91 98111 22334',
    email: 'neha@example.com',
    gender: 'female',
    password: 'secret'
  });
  assert.equal(up.status, 201);
  assert.equal(up.data.profileCompleted, false);

  const dup = signUpUser({
    fullName: 'Dup',
    phone: '+91 98111 22334',
    email: 'neha@example.com',
    password: 'secret'
  });
  assert.equal(dup.status, 409);

  // Complete profile setup
  const updated = updateProfile(up.data.id, {
    emergencyContactName: 'Raj Verma',
    emergencyContactPhone: '+91 98111 00001',
    preferredCabCategory: 'suv',
    profileCompleted: true
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.profileCompleted, true);

  // Sign out and sign in as seeded user -> isolated data
  signOutUser(up.token);
  const inn = signInUser({ identifier: 'aarav.sharma@example.com', password: 'arrivo123' });
  assert.equal(inn.status, 200);
  const session = resolveSessionUser({ headers: { cookie: `arrivo_sid=${inn.token}` } });
  assert.equal(session.user.email, 'aarav.sharma@example.com');
});

test('Drop pin confirmation and per-user booking creation/cancellation', () => {
  const inn = signInUser({ identifier: 'aarav.sharma@example.com', password: 'arrivo123' });
  const user = inn.data;

  const baseQuote = buildQuote({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'AI-302',
    scheduledArrivalTime: '22:15',
    vehicleCategory: 'sedan',
    dropPin: { lat: 28.4807, lng: 77.0802, confirmed: false }
  }, user);
  assert.equal(baseQuote.status, 200);

  const unconfirmed = createBooking({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'AI-302',
    scheduledArrivalTime: '22:15',
    vehicleCategory: 'sedan',
    dropPin: { lat: 28.4807, lng: 77.0802, confirmed: false }
  }, user);
  assert.equal(unconfirmed.status, 400);

  const created = createBooking({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'AI-302',
    scheduledArrivalTime: '22:15',
    vehicleCategory: 'sedan',
    dropPin: { lat: 28.4807, lng: 77.0802, label: 'MG Road', confirmed: true }
  }, user);
  assert.equal(created.status, 201);
  assert.equal(listBookings(user.id).length, 1);

  const cancelled = cancelBooking(created.data.id, user.id);
  assert.equal(cancelled.status, 200);
  assert.equal(listBookings(user.id).length, 0);
});
