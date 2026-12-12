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
const { updateProfile, getProfile, signInUser, signUpUser, signOutUser } = await import('../../src/services/profileService.mjs');

test.beforeEach(() => {
  resetStore();
});

test.after(() => {
  const p = path.resolve(process.cwd(), './data/unit-test-db.json');
  if (fs.existsSync(p)) fs.unlinkSync(p);
});

test('PNR and Flight lookup auto-resolve airport, terminal, and arrival time', () => {
  const byFlight = lookupFlightOrPnr('AI-302', '2026-12-12');
  assert.equal(byFlight.status, 200);
  assert.equal(byFlight.data.airportCode, 'DEL');
  assert.equal(byFlight.data.terminal, 'T3');
  assert.equal(byFlight.data.scheduledArrivalTime, '22:15');

  const byPnr = lookupFlightOrPnr('PNR8842AI', '2026-12-12');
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

test('Drop pin coordinates update Haversine distance & fare and require confirmation to book', () => {
  const baseQuote = buildQuote({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'AI-302',
    scheduledArrivalTime: '22:15',
    vehicleCategory: 'sedan',
    dropPin: { lat: 28.4807, lng: 77.0802, confirmed: false }
  });
  const furtherQuote = buildQuote({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'AI-302',
    scheduledArrivalTime: '22:15',
    vehicleCategory: 'sedan',
    dropPin: { lat: 28.39, lng: 77.19, confirmed: true }
  });
  assert.ok(furtherQuote.data.fare.effectiveDistanceKm > baseQuote.data.fare.effectiveDistanceKm);
  assert.ok(furtherQuote.data.fare.soloBenchmarkFare > baseQuote.data.fare.soloBenchmarkFare);

  // Unconfirmed pin cannot create booking
  const unconfirmedBooking = createBooking({
    airportCode: 'DEL',
    destinationLabel: 'Sector 45 Gurugram',
    flightNumber: 'AI-302',
    scheduledArrivalTime: '22:15',
    vehicleCategory: 'sedan',
    dropPin: { lat: 28.45, lng: 77.06, confirmed: false }
  });
  assert.equal(unconfirmedBooking.status, 400);

  // Confirmed pin creates booking & persists
  const created = createBooking({
    airportCode: 'DEL',
    destinationLabel: 'Sector 45 Gurugram',
    flightNumber: 'AI-302',
    scheduledArrivalTime: '22:15',
    vehicleCategory: 'sedan',
    dropPin: { lat: 28.45, lng: 77.06, label: 'Sector 45 Gurugram (Dropped Pin)', confirmed: true }
  });
  assert.equal(created.status, 201);
  assert.equal(listBookings().length, 1);

  const cancelled = cancelBooking(created.data.id);
  assert.equal(cancelled.status, 200);
  assert.equal(listBookings().length, 0);
});

test('Sign up, sign in, and sign out manage authenticated session state', () => {
  assert.equal(getProfile().signedIn, false);

  const up = signUpUser({
    fullName: 'Neha Verma',
    phone: '+91 98111 22334',
    email: 'neha@example.com',
    gender: 'female',
    password: 'secret'
  });
  assert.equal(up.status, 201);
  assert.equal(getProfile().signedIn, true);
  assert.equal(getProfile().fullName, 'Neha Verma');

  signOutUser();
  assert.equal(getProfile().signedIn, false);

  const inn = signInUser({ identifier: 'neha@example.com', password: 'secret' });
  assert.equal(inn.status, 200);
  assert.equal(getProfile().signedIn, true);
});

test('Women-Only pooling requires KYC verified profile and rich profile fields persist', () => {
  const saved = updateProfile({
    fullName: 'Priya Nair',
    gender: 'female',
    emergencyContactName: 'Kiran Nair',
    emergencyContactPhone: '+91 98200 11223',
    preferredCabCategory: 'suv',
    preferredPaymentMethod: 'corporate',
    corporateEmail: 'priya@acme.com',
    savedPlaces: [{ label: 'Home · Saket', address: 'Saket, New Delhi' }]
  });
  assert.equal(saved.status, 200);
  const loaded = getProfile();
  assert.equal(loaded.emergencyContactName, 'Kiran Nair');
  assert.equal(loaded.preferredCabCategory, 'suv');
  assert.equal(loaded.preferredPaymentMethod, 'corporate');
  assert.equal(loaded.savedPlaces.length, 1);

  updateProfile({ kycVerified: false });
  const failQuote = buildQuote({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'AI-302',
    scheduledArrivalTime: '22:15',
    womenOnly: true
  });
  assert.equal(failQuote.status, 400);
});
