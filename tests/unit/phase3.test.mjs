import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.DB_PATH = './data/unit-test-phase3-db.json';
process.env.DISABLE_REMOTE_GEO = '1';

const { resetStore } = await import('../../src/data/store.mjs');
const { signInUser, signUpUser } = await import('../../src/services/profileService.mjs');
const { createBooking } = await import('../../src/services/bookingService.mjs');
const { matchBookingIntoPool } = await import('../../src/services/poolService.mjs');
const {
  dispatchPoolCab,
  verifyBoardingOtp,
  advanceTripProgress,
  createTripShare,
  triggerSosAlert,
  payPoolShare
} = await import('../../src/services/dispatchService.mjs');
const {
  getAdminOverview,
  adminAddOrUpdateFlight,
  adminResolveSos
} = await import('../../src/services/adminService.mjs');

test.beforeEach(() => {
  resetStore();
});

test.after(() => {
  const p = path.resolve(process.cwd(), './data/unit-test-phase3-db.json');
  if (fs.existsSync(p)) fs.unlinkSync(p);
});

test('Phase 3 end-to-end: Dispatch registered driver, verify OTP, live trip, share, SOS, payment & Admin Ops', () => {
  const user = signUpUser({
    fullName: 'Ananya Flyer',
    phone: '+91 98100 55501',
    email: 'ananya@example.com',
    gender: 'female',
    password: 'pass123'
  }).data;

  // Register a real driver partner
  signUpUser({
    role: 'driver',
    fullName: 'Rajesh Partner',
    phone: '+91 98100 55502',
    email: 'rajesh.drv@example.com',
    airportCode: 'DEL',
    vehicleCategory: 'sedan',
    vehicleModel: 'Maruti Dzire',
    licensePlate: 'DL1ZC4821',
    password: 'drv123'
  });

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
  }, user).data;

  const pool = matchBookingIntoPool(booking.id).data;
  const dispatched = dispatchPoolCab(pool.id, user.id).data;
  assert.equal(dispatched.dispatch.driverName, 'Rajesh Partner');
  assert.match(dispatched.dispatch.boardingOtp, /^\d{4}$/);

  const badOtp = verifyBoardingOtp(pool.id, '0000', user.id);
  assert.equal(badOtp.status, 400);

  const started = verifyBoardingOtp(pool.id, dispatched.dispatch.boardingOtp, user.id);
  assert.equal(started.status, 200);
  assert.equal(started.data.trip.stage, 'IN_TRIP');

  const shared = createTripShare(pool.id, user.id);
  assert.equal(shared.status, 200);
  assert.match(shared.data.shareUrl, /vayoralink\.live\/track\//);

  const sos = triggerSosAlert(pool.id, 'Test SOS alert', user);
  assert.equal(sos.status, 201);
  assert.equal(sos.data.incident.status, 'ACTIVE');

  let cur = started.data;
  for (let i = 0; i < cur.stops.length; i++) {
    cur = advanceTripProgress(pool.id, user.id).data;
  }
  assert.equal(cur.trip.stage, 'COMPLETED');

  const paid = payPoolShare(pool.id, 'upi', user);
  assert.equal(paid.status, 200);
  assert.equal(paid.data.payment.status, 'PAID');
  assert.match(paid.data.payment.receiptId, /^INV-/);

  const admin = signInUser({ identifier: 'admin@vayoralink.live', password: 'admin123' }).data;
  assert.equal(admin.role, 'admin');

  const overview = getAdminOverview();
  assert.equal(overview.metrics.activeSosCount, 1);
  assert.ok(overview.metrics.totalRevenue > 0);

  const addedFlight = adminAddOrUpdateFlight({
    flightNumber: 'AI-999',
    airline: 'Air India',
    origin: 'NRT (Tokyo)',
    airportCode: 'DEL',
    scheduledArrivalTime: '23:30'
  });
  assert.equal(addedFlight.status, 200);

  const resolved = adminResolveSos(sos.data.incident.id);
  assert.equal(resolved.status, 200);
  assert.equal(resolved.data.status, 'RESOLVED');
  assert.equal(getAdminOverview().metrics.activeSosCount, 0);
});
