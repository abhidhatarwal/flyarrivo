import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.DB_PATH = './data/unit-test-phase2-db.json';
process.env.DISABLE_REMOTE_GEO = '1';

const { resetStore } = await import('../../src/data/store.mjs');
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

test('AI Pool Matcher groups AI-302 Gurgaon riders with Same Flight & Same Corridor tiers within 25% detour', () => {
  const booking = createBooking({
    airportCode: 'DEL',
    terminal: 'T3',
    flightNumber: 'AI-302',
    flightType: 'international',
    scheduledArrivalTime: '22:15',
    destinationLabel: 'MG Road, Gurgaon',
    areaLat: 28.4807,
    areaLng: 77.0802,
    dropPin: { lat: 28.4807, lng: 77.0802, label: 'MG Road, Gurgaon', confirmed: true },
    passengers: 1,
    luggage: { cabin: 1, checkin: 1, oversized: 0 },
    vehicleCategory: 'sedan',
    womenOnly: false
  });
  assert.equal(booking.status, 201);

  const poolRes = matchBookingIntoPool(booking.data.id);
  assert.equal(poolRes.status, 200);
  const pool = poolRes.data;

  assert.equal(pool.status, 'POOL_MATCHED');
  assert.ok(pool.stops.length >= 2);
  assert.ok(pool.maxDetourPct <= 25);
  assert.ok(pool.minutesUntilPickup > 0);
  assert.ok(pool.stops.every((s) => typeof s.flightStatus === 'string' && s.flightStatus.length > 0));
  assert.ok(pool.priorityTiersMatched.some((t) => t.tier === 1 && t.label === 'Same Flight'));
  assert.ok(pool.meetupPoint.bay.includes('Smart Bay A4'));

  // Primary user's fare share should be strictly less than solo max cap
  const youStop = pool.stops.find((s) => s.isPrimaryUser);
  assert.ok(youStop.fareShare < booking.data.fare.guaranteedMaxFare);
});

test('Women-Only pool enforces strict isolation from non-Women-Only candidates', () => {
  const booking = createBooking({
    airportCode: 'DEL',
    terminal: 'T3',
    flightNumber: 'AI-302',
    flightType: 'international',
    scheduledArrivalTime: '22:15',
    destinationLabel: 'MG Road, Gurgaon',
    areaLat: 28.4807,
    areaLng: 77.0802,
    dropPin: { lat: 28.4807, lng: 77.0802, label: 'MG Road, Gurgaon', confirmed: true },
    passengers: 1,
    luggage: { cabin: 1, checkin: 0, oversized: 0 },
    vehicleCategory: 'sedan',
    womenOnly: true
  });
  assert.equal(booking.status, 201);

  const poolRes = matchBookingIntoPool(booking.data.id);
  assert.equal(poolRes.status, 200);
  const pool = poolRes.data;

  assert.equal(pool.womenOnly, true);
  assert.equal(pool.status, 'POOL_MATCHED');
  // Should only include Women-Only candidates (Neha Singh / Meera Joshi), never Rohan Verma
  const names = pool.stops.map((s) => s.displayName);
  assert.ok(!names.some((n) => n.startsWith('Rohan')));
  assert.ok(names.some((n) => n.startsWith('Neha') || n.startsWith('Meera')));
});

test('Flight delay simulation shifts curbside ready time and triggers automatic re-pooling', () => {
  // User on 6E-214 (Women-Only, ready 22:28) initially matches with Meera (6E-214) + Neha (AI-302, 22:58)
  const booking = createBooking({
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
  });
  const initialPool = matchBookingIntoPool(booking.data.id).data;
  const initialReady = initialPool.poolCurbsideReadyTime;

  // Delay 6E-214 by 75 minutes -> separates 6E-214 from AI-302 (22:58) while keeping same-flight Meera
  const delayed = simulateFlightDelay('6E-214', 75);
  assert.equal(delayed.status, 200);
  const updatedPool = listPools().pools[0];

  assert.notEqual(updatedPool.poolCurbsideReadyTime, initialReady);
  assert.ok(updatedPool.events.some((e) => e.message.includes('delayed +75m')));
  assert.ok(!updatedPool.stops.some((s) => s.flightNumber === 'AI-302'));
  assert.ok(updatedPool.stops.some((s) => s.flightNumber === '6E-214'));
});

test('Optimal stop sequence orders nearest corridor stop before farther stops', () => {
  const airport = AIRPORTS[0]; // DEL
  const plan = optimizeStopSequence(airport, [
    { id: 'far', dropPin: { lat: 28.4595, lng: 77.099 } }, // Golf Course Rd
    { id: 'near', dropPin: { lat: 28.495, lng: 77.089 } }  // Cyber City
  ]);
  assert.equal(plan.orderedMembers[0].id, 'near');
  assert.equal(plan.orderedMembers[1].id, 'far');
  assert.equal(plan.withinDetourLimit, true);
});
