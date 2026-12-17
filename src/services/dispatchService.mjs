import crypto from 'node:crypto';
import { readStore, writeStore } from '../data/store.mjs';

function buildDriverObject(user) {
  if (!user) return null;
  const maskedPhone = user.phone
    ? String(user.phone).replace(/(\d{2})\d+(\d{3})/, '$1***$2')
    : 'Verified Driver';
  return {
    id: user.driverId || user.id,
    userId: user.id,
    name: user.fullName,
    phoneMasked: maskedPhone,
    rating: user.rating || 5.0,
    tripsCompleted: user.tripsCompleted || 0,
    airportCode: user.airportCode || 'DEL',
    vehicleCategory: user.vehicleCategory || 'sedan',
    vehicleModel: user.vehicleModel || 'Verified Airport Cab',
    licensePlate: user.licensePlate || 'Verified Plate',
    verified: Boolean(user.kycVerified),
    femaleDriver: Boolean(user.femaleDriver || user.gender === 'female')
  };
}

function selectDriverForPool(pool, store) {
  const registeredDrivers = (store.users || []).filter((u) => u.role === 'driver');
  if (registeredDrivers.length === 0) return null;

  const airportDrivers = registeredDrivers.filter((d) => d.airportCode === pool.airportCode);
  const candidates = airportDrivers.length > 0 ? airportDrivers : registeredDrivers;

  if (pool.womenOnly) {
    const female = candidates.find((d) => d.femaleDriver || d.gender === 'female');
    if (female) return buildDriverObject(female);
  }

  const catMatch = candidates.find((d) => d.vehicleCategory === pool.vehicleCategory) || candidates[0];
  return buildDriverObject(catMatch);
}

export function assignDriverToPool(pool, driverUser, store) {
  const driver = buildDriverObject(driverUser);
  const otp = pool.dispatch?.boardingOtp || String(Math.floor(1000 + Math.random() * 9000));

  pool.dispatch = {
    driverId: driver.id,
    driverUserId: driver.userId,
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
      message: `Cab assigned: ${driver.name} (${driver.vehicleModel} · ${driver.licensePlate})`
    }
  ];
  pool.updatedAt = new Date().toISOString();

  for (const b of store.bookings || []) {
    if (b.id === pool.primaryBookingId || (pool.memberBookingIds || []).includes(b.id)) {
      b.status = 'CAB_DISPATCHED';
    }
  }
  return pool;
}

export function dispatchPoolCab(poolId, userId = null, isAdmin = false) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) {
    return { error: `Pool ${poolId} not found.`, status: 404 };
  }
  const hasAccess =
    isAdmin ||
    !userId ||
    !pool.userId ||
    pool.userId === userId ||
    (pool.memberUserIds || []).includes(userId);
  if (!hasAccess) {
    return { error: 'Not authorized to access this pool.', status: 403 };
  }

  if (pool.dispatch) {
    return { status: 200, data: pool };
  }

  const registeredDriver = selectDriverForPool(pool, store);
  if (!registeredDriver) {
    return {
      error:
        'No live Driver Partners are registered at this airport yet. Register a Driver Partner account to claim waiting pools in the Driver Portal.',
      status: 409
    };
  }

  const userRecord = store.users.find((u) => u.id === registeredDriver.userId);
  assignDriverToPool(pool, userRecord, store);
  writeStore(store);
  return { status: 200, data: pool };
}

export function verifyBoardingOtp(poolId, otpInput, userId = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (
    userId &&
    pool.userId &&
    pool.userId !== userId &&
    !(pool.memberUserIds || []).includes(userId)
  ) {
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

  for (const b of store.bookings || []) {
    if (b.id === pool.primaryBookingId || (pool.memberBookingIds || []).includes(b.id)) {
      b.status = 'IN_TRIP';
    }
  }

  writeStore(store);
  return { status: 200, data: pool };
}

export function advanceTripProgress(poolId, userId = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (
    userId &&
    pool.userId &&
    pool.userId !== userId &&
    !(pool.memberUserIds || []).includes(userId)
  ) {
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
    for (const b of store.bookings || []) {
      if (b.id === pool.primaryBookingId || (pool.memberBookingIds || []).includes(b.id)) {
        b.status = 'COMPLETED';
      }
    }
  }

  const droppedStop = pool.stops[Math.min(nextStop - 2, totalStops - 1)];
  pool.events = [
    ...(pool.events || []),
    {
      timestamp: new Date().toISOString(),
      message: completed
        ? 'All passengers dropped off safely · Trip completed.'
        : `Completed drop stop #${nextStop - 1} (${droppedStop?.dropAreaLabel || 'Stop'}).`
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
  if (
    userId &&
    pool.userId &&
    pool.userId !== userId &&
    !(pool.memberUserIds || []).includes(userId)
  ) {
    return { error: 'Not authorized.', status: 403 };
  }

  if (!pool.trip) pool.trip = {};
  if (!pool.trip.shareToken) {
    const baseUrl = String(process.env.PUBLIC_BASE_URL || 'https://www.vayoralink.live').replace(/\/+$/, '');
    pool.trip.shareToken = crypto.randomBytes(4).toString('hex').toUpperCase();
    pool.trip.shareUrl = `${baseUrl}/track/${pool.trip.shareToken}`;
    pool.events = [
      ...(pool.events || []),
      { timestamp: new Date().toISOString(), message: `Live trip sharing link activated (${pool.trip.shareUrl}).` }
    ];
    pool.updatedAt = new Date().toISOString();
    writeStore(store);
  }

  return { status: 200, data: { pool, shareUrl: pool.trip.shareUrl } };
}

export function triggerSosAlert(poolId, note = '', user = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (
    user &&
    pool.userId &&
    pool.userId !== user.id &&
    !(pool.memberUserIds || []).includes(user.id)
  ) {
    return { error: 'Not authorized.', status: 403 };
  }

  const profile = user || store.users.find((u) => u.id === pool.userId) || store.users[0];
  const incident = {
    id: `SOS-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    poolId: pool.id,
    userId: profile?.id || null,
    passengerName: profile?.fullName || 'Passenger',
    emergencyContact: profile?.emergencyContactName
      ? `${profile.emergencyContactName} (${profile.emergencyContactPhone})`
      : 'Not specified',
    airportCode: pool.airportCode,
    note: String(note || 'Emergency SOS triggered from live trip console.').trim(),
    status: 'ACTIVE',
    createdAt: new Date().toISOString()
  };

  store.sosIncidents.unshift(incident);
  pool.events = [
    ...(pool.events || []),
    {
      timestamp: new Date().toISOString(),
      message: `EMERGENCY SOS ${incident.id} triggered · Escalated to Vayora Link Safety Ops & ${incident.emergencyContact}.`
    }
  ];
  pool.updatedAt = new Date().toISOString();
  writeStore(store);

  return { status: 201, data: { incident, pool } };
}

export function payPoolShare(poolId, paymentMethod = 'upi', user = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (
    user &&
    pool.userId &&
    pool.userId !== user.id &&
    !(pool.memberUserIds || []).includes(user.id)
  ) {
    return { error: 'Not authorized.', status: 403 };
  }

  const myStop = pool.stops.find((s) => s.memberUserId === user?.id || s.isPrimaryUser) || pool.stops[0];
  const amount = myStop?.fareShare || pool.totalPoolFare;
  const platformFee = 25;
  const gst = Math.round((amount + platformFee) * 0.05);
  const totalPaid = amount + platformFee + gst;
  const booking = store.bookings.find((b) => b.id === pool.primaryBookingId);
  const soloBench = booking?.fare?.soloBenchmarkFare || totalPaid;
  const savings = Math.max(0, soloBench - totalPaid);

  pool.payment = {
    status: 'PAID',
    method: paymentMethod || 'upi',
    baseShare: amount,
    platformFee,
    gstAmount: gst,
    totalPaid,
    savings,
    receiptId: `INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    paidAt: new Date().toISOString()
  };
  pool.events = [
    ...(pool.events || []),
    {
      timestamp: new Date().toISOString(),
      message: `Fare settled via ${String(paymentMethod).toUpperCase()} · Receipt ${pool.payment.receiptId} (₹${totalPaid}).`
    }
  ];
  pool.updatedAt = new Date().toISOString();
  writeStore(store);

  return { status: 200, data: pool };
}
