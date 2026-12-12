import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.DB_PATH = './data/unit-test-phase2-db.json';
process.env.DISABLE_REMOTE_GEO = '1';

const { resetStore } = await import('../../src/data/store.mjs');
const { signUpUser } = await import('../../src/services/profileService.mjs');
const { createBooking } = await import('../../src/services/bookingService.mjs');
const {
  matchBookingIntoPool,
  simulateFlightDelay,
  listPools,
  optimizeStopSequence
} = await import('../../src/services/poolService.mjs');
const { AIRPORTS } = await import('../../src/data/catalog.mjs');

test.beforeEach(() => {
  resetStore();
});

test.after(() => {
  const p = path.resolve(process.cwd(), './data/unit-test-phase2-db.json');
  if (fs.existsSync(p)) fs.unlinkSync(p);
});

test('AI Pool Matcher pools only real bookings without fake candidates', () => {
  const u1 = signUpUser({
    fullName: 'Rohan Mehta',
    phone: '+91 98100 10001',
    email: 'rohan@example.com',
    gender: 'male',
    password: 'pass1'
  }).data;

  const u2 = signUpUser({
    fullName: 'Kabir Malhotra',
    phone: '+91 98100 10002',
    email: 'kabir@example.com',
    gender: 'male',
    password: 'pass2'
  }).data;

  const b1 = createBooking({
    airportCode: 'DEL',
    terminal: 'T3',
    flightNumber: 'EK-512',
    flightType: 'international',
    scheduledArrivalTime: '02:10',
    destinationLabel: 'MG Road, Gurgaon',
    areaLat: 28.4807,
    areaLng: 77.0802,
    dropPin: { lat: 28.4807, lng: 77.0802, label: 'MG Road, Gurgaon', confirmed: true },
    passengers: 1,
    luggage: { cabin: 1, checkin: 1, oversized: 0 },
    vehicleCategory: 'sedan',
    womenOnly: false
  }, u1).data;

  // First booking has zero fake candidates -> waiting open pool
  const soloRes = matchBookingIntoPool(b1.id).data;
  assert.equal(soloRes.stops.length, 1);
  assert.notEqual(soloRes.status, 'POOL_MATCHED');

  // Second real user books same airport & corridor -> matches in real time!
  const b2 = createBooking({
    airportCode: 'DEL',
    terminal: 'T3',
    flightNumber: 'EK-512',
    flightType: 'international',
    scheduledArrivalTime: '02:10',
    destinationLabel: 'Cyber City, Gurgaon',
    areaLat: 28.495,
    areaLng: 77.089,
    dropPin: { lat: 28.495, lng: 77.089, label: 'Cyber City, Gurgaon', confirmed: true },
    passengers: 1,
    luggage: { cabin: 1, checkin: 1, oversized: 0 },
    vehicleCategory: 'sedan',
    womenOnly: false
  }, u2).data;

  const pool = matchBookingIntoPool(b2.id).data;
  assert.equal(pool.status, 'POOL_MATCHED');
  assert.equal(pool.stops.length, 2);
  assert.ok(pool.maxDetourPct <= 25);
  assert.ok(pool.priorityTiersMatched.some((t) => t.tier === 1 && t.label === 'Same Flight'));
  const youStop = pool.stops.find((s) => s.isPrimaryUser);
  assert.ok(youStop.fareShare < b2.fare.guaranteedMaxFare);
});

test('Women-Only pool enforces strict isolation between real female & non-women-only bookings', () => {
  const mUser = signUpUser({
    fullName: 'Male Flyer',
    phone: '+91 98100 20001',
    email: 'male@example.com',
    gender: 'male',
    password: 'pass1'
  }).data;

  const fUser = signUpUser({
    fullName: 'Female Flyer',
    phone: '+91 98100 20002',
    email: 'female@example.com',
    gender: 'female',
    password: 'pass2'
  }).data;

  createBooking({
    airportCode: 'DEL',
    terminal: 'T3',
    flightNumber: 'EK-512',
    flightType: 'international',
    scheduledArrivalTime: '02:10',
    destinationLabel: 'MG Road, Gurgaon',
    areaLat: 28.4807,
    areaLng: 77.0802,
    dropPin: { lat: 28.4807, lng: 77.0802, label: 'MG Road, Gurgaon', confirmed: true },
    passengers: 1,
    luggage: { cabin: 1, checkin: 0, oversized: 0 },
    vehicleCategory: 'sedan',
    womenOnly: false
  }, mUser);

  const fBook = createBooking({
    airportCode: 'DEL',
    terminal: 'T3',
    flightNumber: 'EK-512',
    flightType: 'international',
    scheduledArrivalTime: '02:10',
    destinationLabel: 'Cyber City, Gurgaon',
    areaLat: 28.495,
    areaLng: 77.089,
    dropPin: { lat: 28.495, lng: 77.089, label: 'Cyber City, Gurgaon', confirmed: true },
    passengers: 1,
    luggage: { cabin: 1, checkin: 0, oversized: 0 },
    vehicleCategory: 'sedan',
    womenOnly: true
  }, fUser).data;

  const pool = matchBookingIntoPool(fBook.id).data;
  assert.equal(pool.womenOnly, true);
  assert.equal(pool.stops.length, 1);
});

test('Flight delay simulation shifts curbside ready time and triggers automatic re-pooling', () => {
  const u1 = signUpUser({
    fullName: 'Delay User One',
    phone: '+91 98100 30001',
    email: 'd1@example.com',
    gender: 'female',
    password: 'pass1'
  }).data;
  const u2 = signUpUser({
    fullName: 'Delay User Two',
    phone: '+91 98100 30002',
    email: 'd2@example.com',
    gender: 'female',
    password: 'pass2'
  }).data;

  const b1 = createBooking({
    airportCode: 'DEL',
    terminal: 'T1',
    flightNumber: '6E-214',
    flightType: 'domestic',
    scheduledArrivalTime: '22:30',
    destinationLabel: 'MG Road, Gurgaon',
    areaLat: 28.4807,
    areaLng: 77.0802,
    dropPin: { lat: 28.4807, lng: 77.0802, label: 'MG Road, Gurgaon', confirmed: true },
    passengers: 1,
    luggage: { cabin: 1, checkin: 0, oversized: 0 },
    vehicleCategory: 'sedan',
    womenOnly: true
  }, u1).data;

  const b2 = createBooking({
    airportCode: 'DEL',
    terminal: 'T3',
    flightNumber: 'AI-102',
    flightType: 'international',
    scheduledArrivalTime: '22:15',
    destinationLabel: 'Cyber City, Gurgaon',
    areaLat: 28.495,
    areaLng: 77.089,
    dropPin: { lat: 28.495, lng: 77.089, label: 'Cyber City, Gurgaon', confirmed: true },
    passengers: 1,
    luggage: { cabin: 1, checkin: 1, oversized: 0 },
    vehicleCategory: 'sedan',
    womenOnly: true
  }, u2).data;

  matchBookingIntoPool(b1.id);
  const initialPool = matchBookingIntoPool(b2.id).data;
  const initialReady = initialPool.poolCurbsideReadyTime;

  const delayed = simulateFlightDelay('6E-214', 75);
  assert.equal(delayed.status, 200);
  const pools = listPools().pools;
  assert.ok(pools.some((p) => p.events.some((e) => e.message.includes('delayed +75m'))));
  assert.ok(pools.some((p) => p.poolCurbsideReadyTime !== initialReady));
});

test('Optimal stop sequence orders nearest corridor stop before farther stops', () => {
  const airport = AIRPORTS[0];
  const plan = optimizeStopSequence(airport, [
    { id: 'far', dropPin: { lat: 28.4595, lng: 77.099 } },
    { id: 'near', dropPin: { lat: 28.495, lng: 77.089 } }
  ]);
  assert.equal(plan.orderedMembers[0].id, 'near');
  assert.equal(plan.orderedMembers[1].id, 'far');
  assert.equal(plan.withinDetourLimit, true);
});
