import crypto from 'node:crypto';
import { DRIVERS } from '../data/catalog.mjs';
import { readStore, writeStore } from '../data/store.mjs';

function selectDriverForPool(pool) {
  const airportDrivers = DRIVERS.filter((d) => d.airportCode === pool.airportCode);
  const candidates = airportDrivers.length > 0 ? airportDrivers : DRIVERS;

  if (pool.womenOnly) {
    const female = candidates.find((d) => d.femaleDriver);
    if (female) return female;
  }

  return (
    candidates.find((d) => d.vehicleCategory === pool.vehicleCategory) ||
    candidates[0]
  );
}

export function dispatchPoolCab(poolId, userId = null, isAdmin = false) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) {
    return { error: `Pool ${poolId} not found.`, status: 404 };
  }
  if (!isAdmin && userId && pool.userId && pool.userId !== userId) {
    return { error: 'Not authorized to access this pool.', status: 403 };
  }

  if (pool.dispatch) {
    return { status: 200, data: pool };
  }

  const driver = selectDriverForPool(pool);
  const otp = String(Math.floor(1000 + Math.random() * 9000));

  pool.dispatch = {
    driverId: driver.id,
    driverName: driver.name,
    driverRating: driver.rating,
    tripsCompleted: driver.tripsCompleted,
    phoneMasked: driver.phoneMasked,
    vehicleModel: driver.vehicleModel,
    licensePlate: driver.licensePlate,
    verified: driver.verified,
    boardingOtp: otp,
    assignedAt: new Date().toISOString()
  };

  pool.trip = {
    ...(pool.trip || {}),
    stage: 'DRIVER_ASSIGNED',
    otpVerified: false,
    currentStopIndex: 0
  };

  pool.events = [
    ...(pool.events || []),
    {
      timestamp: new Date().toISOString(),
      message: `Cab pre-assigned: ${driver.name} (${driver.vehicleModel} · ${driver.licensePlate})`
    }
  ];
  pool.updatedAt = new Date().toISOString();

  const booking = store.bookings.find((b) => b.id === pool.primaryBookingId);
  if (booking) booking.status = 'CAB_DISPATCHED';

  writeStore(store);
  return { status: 200, data: pool };
}

export function verifyBoardingOtp(poolId, otpInput, userId = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (userId && pool.userId && pool.userId !== userId) {
    return { error: 'Not authorized.', status: 403 };
  }
  if (!pool.dispatch) {
    return { error: 'Cab has not been dispatched yet.', status: 400 };
  }

  if (String(otpInput || '').trim() !== String(pool.dispatch.boardingOtp)) {
    return { error: 'Invalid boarding OTP. Check your pickup pass code.', status: 400 };
  }

  pool.trip = {
    ...(pool.trip || {}),
    stage: 'IN_TRIP',
    otpVerified: true,
    startedAt: new Date().toISOString(),
    currentStopIndex: 1
  };
  pool.events = [
    ...(pool.events || []),
    { timestamp: new Date().toISOString(), message: 'Boarding OTP verified · Trip started live.' }
  ];
  pool.updatedAt = new Date().toISOString();

  const booking = store.bookings.find((b) => b.id === pool.primaryBookingId);
  if (booking) booking.status = 'IN_TRIP';

  writeStore(store);
  return { status: 200, data: pool };
}

export function advanceTripProgress(poolId, userId = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (userId && pool.userId && pool.userId !== userId) {
    return { error: 'Not authorized.', status: 403 };
  }
  if (!pool.trip?.otpVerified) {
    return { error: 'Verify boarding OTP before advancing the live trip.', status: 400 };
  }

  const totalStops = pool.stops.length;
  const nextStop = Math.min(totalStops + 1, (pool.trip.currentStopIndex || 1) + 1);
  const completed = nextStop > totalStops;

  pool.trip.currentStopIndex = completed ? totalStops : nextStop;
  pool.trip.stage = completed ? 'COMPLETED' : 'IN_TRIP';
  if (completed) {
    pool.trip.completedAt = new Date().toISOString();
    const booking = store.bookings.find((b) => b.id === pool.primaryBookingId);
    if (booking) booking.status = 'COMPLETED';
  }

  pool.events = [
    ...(pool.events || []),
    {
      timestamp: new Date().toISOString(),
      message: completed
        ? 'All drop-offs completed safely.'
        : `En route to Stop ${nextStop}: ${pool.stops[nextStop - 1]?.dropAreaLabel}`
    }
  ];
  pool.updatedAt = new Date().toISOString();

  writeStore(store);
  return { status: 200, data: pool };
}

export function createTripShare(poolId, userId = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (userId && pool.userId && pool.userId !== userId) {
    return { error: 'Not authorized.', status: 403 };
  }

  const token = pool.trip?.shareToken || crypto.randomBytes(6).toString('hex');
  const shareUrl = `https://arrivo.app/track/${token}`;
  pool.trip = {
    ...(pool.trip || {}),
    shareToken: token,
    shareUrl,
    sharedAt: new Date().toISOString()
  };
  pool.events = [
    ...(pool.events || []),
    { timestamp: new Date().toISOString(), message: `Live trip tracking link generated (${shareUrl})` }
  ];
  pool.updatedAt = new Date().toISOString();

  writeStore(store);
  return { status: 200, data: { shareUrl, pool } };
}

export function triggerSosAlert(poolId, note = '', user = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (user && pool.userId && pool.userId !== user.id) {
    return { error: 'Not authorized.', status: 403 };
  }

  const incident = {
    id: `SOS-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    poolId: pool.id,
    userId: user?.id || pool.userId,
    passengerName: user?.fullName || 'Passenger',
    passengerPhone: user?.phone || '',
    emergencyContact: user?.emergencyContactName
      ? `${user.emergencyContactName} (${user.emergencyContactPhone})`
      : 'Safety Operations Desk',
    flightNumber: pool.stops.find((s) => s.isPrimaryUser)?.flightNumber || '',
    driverName: pool.dispatch?.driverName || 'Pre-Dispatch',
    licensePlate: pool.dispatch?.licensePlate || 'Pending',
    note: String(note || 'Emergency SOS triggered from live trip').trim(),
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
    resolvedAt: null
  };

  store.sosIncidents.unshift(incident);
  pool.events = [
    ...(pool.events || []),
    { timestamp: new Date().toISOString(), message: `SOS Alert ${incident.id} escalated to 24/7 Safety Ops.` }
  ];
  pool.updatedAt = new Date().toISOString();

  writeStore(store);
  return { status: 201, data: { incident, pool } };
}

export function payPoolShare(poolId, paymentMethod = 'upi', user = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (user && pool.userId && pool.userId !== user.id) {
    return { error: 'Not authorized.', status: 403 };
  }

  const youStop = pool.stops.find((s) => s.isPrimaryUser) || pool.stops[0];
  const booking = store.bookings.find((b) => b.id === pool.primaryBookingId);
  const pooledShare = youStop?.fareShare || booking?.fare?.estimatedPool3Fare || 450;
  const platformFee = 25;
  const subtotal = pooledShare + platformFee;
  const gst = Math.round(subtotal * 0.05);
  const totalPaid = subtotal + gst;
  const soloBenchmark = booking?.fare?.soloBenchmarkFare || totalPaid;
  const savings = Math.max(0, soloBenchmark - totalPaid);

  const receiptId = `INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  pool.payment = {
    status: 'PAID',
    method: paymentMethod || user?.preferredPaymentMethod || 'upi',
    receiptId,
    pooledShare,
    platformFee,
    gst,
    totalPaid,
    soloBenchmark,
    savings,
    corporateEmail: user?.corporateEmail || '',
    paidAt: new Date().toISOString()
  };

  if (booking) {
    booking.paymentStatus = 'PAID';
    booking.receiptId = receiptId;
  }

  pool.events = [
    ...(pool.events || []),
    { timestamp: new Date().toISOString(), message: `Payment ₹${totalPaid} settled (${pool.payment.method.toUpperCase()}) · Receipt ${receiptId}` }
  ];
  pool.updatedAt = new Date().toISOString();

  writeStore(store);
  return { status: 200, data: pool };
}
