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
  listPoolMessages,
  postPoolMessage,
  verifyBoardingOtp,
  advanceTripProgress,
  createTripShare,
  triggerSosAlert,
  payPoolShare
} = await import('../../src/services/dispatchService.mjs');
const { createPoolPaymentOrder, verifyAndCapturePayment } = await import('../../src/services/paymentService.mjs');
const { cancelBookingWithRefund } = await import('../../src/services/bookingService.mjs');
const {
  sendSignupEmailOtp,
  verifySignupEmailOtp,
  sendVerificationOtp,
  verifyVerificationOtp,
  requestPasswordReset,
  completePasswordReset,
  updateDriverDocuments
} = await import('../../src/services/profileService.mjs');
const { getLastTestInboxCode, listNotificationsForUser } = await import('../../src/services/notificationsService.mjs');
const { updateDriverLocation } = await import('../../src/services/driverService.mjs');
const {
  getAdminOverview,
  adminAddOrUpdateFlight,
  adminResolveSos,
  adminReviewDriver
} = await import('../../src/services/adminService.mjs');

test.beforeEach(() => {
  resetStore();
});

test.after(() => {
  const p = path.resolve(process.cwd(), './data/unit-test-phase3-db.json');
  if (fs.existsSync(p)) fs.unlinkSync(p);
});

test('Phase 3 end-to-end: Dispatch registered driver, verify OTP, live trip, share, SOS, payment & Admin Ops', async () => {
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

  const sos = await triggerSosAlert(pool.id, 'Test SOS alert', user);
  assert.equal(sos.status, 201);
  assert.equal(sos.data.incident.status, 'ACTIVE');
  assert.ok(Array.isArray(sos.data.notificationsSent) && sos.data.notificationsSent.length > 0);

  let cur = started.data;
  for (let i = 0; i < cur.stops.length; i++) {
    cur = advanceTripProgress(pool.id, user.id).data;
  }
  assert.equal(cur.trip.stage, 'COMPLETED');

  const paid = await payPoolShare(pool.id, 'upi', user);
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

test('Stage 1 & 2 flows: OTP, Forgot Password, Payment Orders & Refund, Pool Chat masking, Driver GPS & KYC Review', async () => {
  // Pre-signup email OTP (never returned in API response)
  const preSent = await sendSignupEmailOtp('fresh.user@example.com');
  assert.equal(preSent.status, 200);
  assert.equal(preSent.data.previewOtp, undefined);
  const preCode = getLastTestInboxCode('fresh.user@example.com');
  assert.match(preCode, /^\d{6}$/);
  const preVerified = verifySignupEmailOtp('fresh.user@example.com', preCode);
  assert.equal(preVerified.status, 200);
  assert.ok(preVerified.data.emailVerificationToken);

  const userRes = signUpUser({
    fullName: 'Vikram Sen',
    phone: '+91 98111 22334',
    email: 'fresh.user@example.com',
    emailVerificationToken: preVerified.data.emailVerificationToken,
    gender: 'male',
    password: 'oldpass'
  });
  const user = userRes.data;
  assert.equal(user.emailVerified, true);

  // OTP send & verify (never leaked in API response)
  const otpSent = await sendVerificationOtp(user.id, 'phone');
  assert.equal(otpSent.status, 200);
  assert.equal(otpSent.data.previewOtp, undefined);
  const phoneOtp = getLastTestInboxCode('+91 98111 22334');
  const otpVer = verifyVerificationOtp(user.id, phoneOtp);
  assert.equal(otpVer.status, 200);
  assert.equal(otpVer.data.phoneVerified, true);

  // Forgot & Reset password (never leaked in API response)
  const reqReset = await requestPasswordReset('fresh.user@example.com');
  assert.equal(reqReset.status, 200);
  assert.equal(reqReset.data.previewResetCode, undefined);
  const resetCode = getLastTestInboxCode('fresh.user@example.com');
  const doneReset = completePasswordReset({
    identifier: 'fresh.user@example.com',
    code: resetCode,
    newPassword: 'newpass123'
  });
  assert.equal(doneReset.status, 200);
  const loginNew = signInUser({ identifier: 'fresh.user@example.com', password: 'newpass123' });
  assert.equal(loginNew.status, 200);

  // Driver onboarding documents + Admin review
  const drv = signUpUser({
    role: 'driver',
    fullName: 'Karan Cab',
    phone: '+91 98111 44556',
    email: 'karan.drv@example.com',
    airportCode: 'DEL',
    vehicleCategory: 'sedan',
    vehicleModel: 'Hyundai Aura',
    licensePlate: 'DL1ZA1010',
    password: 'drv123'
  }).data;
  const docUpd = updateDriverDocuments(drv.id, { dlNumber: 'DL012026123', rcNumber: 'DL1ZA1010RC' });
  assert.equal(docUpd.status, 200);
  const reviewed = adminReviewDriver(drv.id, 'APPROVED', 'Verified OK');
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.data.verificationStatus, 'APPROVED');

  // Booking -> Pool -> Driver GPS -> Chat (phone redaction) -> Payment Order/Verify -> Refund on Cancel
  const bk = createBooking({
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
  const pool = matchBookingIntoPool(bk.id).data;
  dispatchPoolCab(pool.id, user.id);

  const gpsRes = updateDriverLocation(pool.id, { lat: 28.5562, lng: 77.1001, speedKmph: 38 }, drv);
  assert.equal(gpsRes.status, 200);
  assert.equal(gpsRes.data.dispatch.driverLocation.lat, 28.5562);

  const msgRes = postPoolMessage(pool.id, 'Wait at gate 5 call +91 98111 22334', user);
  assert.equal(msgRes.status, 201);
  assert.match(msgRes.data.message, /\[protected number\]/);
  const thread = listPoolMessages(pool.id, user);
  assert.equal(thread.data.messages.length, 1);

  const ord = await createPoolPaymentOrder(pool.id, 'upi', user);
  assert.equal(ord.status, 201);
  assert.ok(ord.data.orderId);
  const cap = await verifyAndCapturePayment(pool.id, { orderId: ord.data.orderId, paymentMethod: 'upi' }, user);
  assert.equal(cap.status, 200);
  assert.equal(cap.data.payment.status, 'PAID');

  const cancelled = await cancelBookingWithRefund(bk.id, user.id);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.refund.refunded, true);
  assert.ok(listNotificationsForUser(user.id).length >= 2);
});
