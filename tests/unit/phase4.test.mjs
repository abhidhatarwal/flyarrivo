import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.DB_PATH = './data/unit-test-phase4-db.json';
process.env.DISABLE_REMOTE_GEO = '1';

const { resetStore } = await import('../../src/data/store.mjs');
const { signInUser } = await import('../../src/services/profileService.mjs');
const { createBooking } = await import('../../src/services/bookingService.mjs');
const { matchBookingIntoPool } = await import('../../src/services/poolService.mjs');
const { dispatchPoolCab } = await import('../../src/services/dispatchService.mjs');
const {
  getDriverQueue,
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

test('Phase 4: Driver Partner queue, bay arrival, OTP boarding, sequential drops & Admin analytics', () => {
  const passenger = signInUser({ identifier: 'aarav.sharma@example.com', password: 'arrivo123' }).data;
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
    vehicleCategory: 'sedan'
  }, passenger).data;

  const pool = matchBookingIntoPool(booking.id).data;
  const dispatched = dispatchPoolCab(pool.id, passenger.id).data;

  const driver = signInUser({ identifier: 'driver@arrivo.app', password: 'driver123' }).data;
  assert.equal(driver.role, 'driver');

  const queue = getDriverQueue(driver);
  assert.equal(queue.assignedPools.length, 1);

  const arrived = driverArriveAtBay(pool.id);
  assert.equal(arrived.status, 200);
  assert.equal(arrived.data.dispatch.arrivedAtBay, true);

  const boarded = driverVerifyBoard(pool.id, dispatched.dispatch.boardingOtp);
  assert.equal(boarded.status, 200);
  assert.equal(boarded.data.trip.stage, 'IN_TRIP');

  let cur = boarded.data;
  for (let i = 0; i < cur.stops.length; i++) {
    cur = driverDropNextStop(pool.id).data;
  }
  assert.equal(cur.trip.stage, 'COMPLETED');

  // Admin Ops analytics & backfill
  const overview = getAdminOverview();
  assert.ok(overview.metrics.avgOccupancy >= 2);
  assert.equal(overview.metrics.poolMatchRatePct, 100);

  const backfilled = adminBackfillPool(booking.id);
  assert.equal(backfilled.status, 200);
});
