import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.DB_PATH = './data/unit-test-phase4-db.json';
process.env.DISABLE_REMOTE_GEO = '1';

const { resetStore } = await import('../../src/data/store.mjs');
const { signUpUser } = await import('../../src/services/profileService.mjs');
const { createBooking } = await import('../../src/services/bookingService.mjs');
const { matchBookingIntoPool } = await import('../../src/services/poolService.mjs');
const {
  getDriverQueue,
  driverAcceptPool,
  driverArriveAtBay,
  driverVerifyBoard,
  driverDropNextStop
} = await import('../../src/services/driverService.mjs');
const { getAdminOverview, adminBackfillPool } = await import('../../src/services/adminService.mjs');

test.beforeEach(() => {
  resetStore();
});

test.after(() => {
  const p = path.resolve(process.cwd(), './data/unit-test-phase4-db.json');
  if (fs.existsSync(p)) fs.unlinkSync(p);
});

test('Phase 4: Registered Driver Partner accepts open pool, verifies OTP, completes drops & Admin checks analytics', async () => {
  const passenger = signUpUser({
    fullName: 'Meera Flyer',
    phone: '+91 98100 66601',
    email: 'meera.flyer@example.com',
    gender: 'female',
    password: 'pass123'
  }).data;

  const booking = createBooking({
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
    vehicleCategory: 'sedan'
  }, passenger).data;

  const pool = matchBookingIntoPool(booking.id).data;
  assert.equal(pool.dispatch, null);

  const driver = signUpUser({
    role: 'driver',
    fullName: 'Suresh Driver',
    phone: '+91 98100 66602',
    email: 'suresh.driver@example.com',
    airportCode: 'DEL',
    vehicleCategory: 'sedan',
    vehicleModel: 'Honda City',
    licensePlate: 'DL1ZC9911',
    password: 'drv123'
  }).data;
  assert.equal(driver.role, 'driver');

  const queue = getDriverQueue(driver);
  assert.equal(queue.assignedPools.length, 1);

  const accepted = driverAcceptPool(pool.id, driver);
  assert.equal(accepted.status, 200);
  assert.ok(accepted.data.dispatch.boardingOtp);

  const arrived = await driverArriveAtBay(pool.id);
  assert.equal(arrived.status, 200);
  assert.equal(arrived.data.dispatch.arrivedAtBay, true);

  const boarded = driverVerifyBoard(pool.id, accepted.data.dispatch.boardingOtp);
  assert.equal(boarded.status, 200);
  assert.equal(boarded.data.trip.stage, 'IN_TRIP');

  let cur = boarded.data;
  for (let i = 0; i < cur.stops.length; i++) {
    cur = driverDropNextStop(pool.id).data;
  }
  assert.equal(cur.trip.stage, 'COMPLETED');

  const overview = getAdminOverview();
  assert.ok(overview.metrics.totalPools >= 1);

  const backfilled = adminBackfillPool(booking.id);
  assert.equal(backfilled.status, 200);
});
