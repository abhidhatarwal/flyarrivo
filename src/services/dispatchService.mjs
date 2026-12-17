import crypto from 'node:crypto';
import { readStore, writeStore } from '../data/store.mjs';
import { dispatchMultiChannelAlert } from './notificationsService.mjs';
import { verifyAndCapturePayment } from './paymentService.mjs';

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

export async function triggerSosAlert(poolId, note = '', user = null) {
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
  const baseUrl = String(process.env.PUBLIC_BASE_URL || 'https://www.vayoralink.live').replace(/\/+$/, '');
  if (!pool.trip) pool.trip = {};
  if (!pool.trip.shareToken) {
    pool.trip.shareToken = crypto.randomBytes(4).toString('hex').toUpperCase();
    pool.trip.shareUrl = `${baseUrl}/track/${pool.trip.shareToken}`;
  }

  const emergencyPhone = profile?.emergencyContactPhone || '';
  const emergencyName = profile?.emergencyContactName || '';
  const emergencyLabel = emergencyName ? `${emergencyName} (${emergencyPhone})` : 'Not specified';

  const incident = {
    id: `SOS-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    poolId: pool.id,
    userId: profile?.id || null,
    passengerName: profile?.fullName || 'Passenger',
    emergencyContact: emergencyLabel,
    airportCode: pool.airportCode,
    driverName: pool.dispatch?.driverName || 'Assigned Driver',
    licensePlate: pool.dispatch?.licensePlate || 'Pending',
    shareUrl: pool.trip.shareUrl,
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

  const alertMessage = `VAYORA LINK EMERGENCY SOS (${incident.id}): ${incident.passengerName} triggered SOS for ${pool.id} (${incident.driverName} · ${incident.licensePlate}). Live link: ${pool.trip.shareUrl}`;
  const notificationsSent = await dispatchMultiChannelAlert({
    userId: profile?.id || null,
    phone: emergencyPhone,
    email: 'care@vayoralink.live',
    subject: `URGENT SOS ${incident.id} · Pool ${pool.id}`,
    message: alertMessage
  });

  // Refresh latest store reference after dispatchMultiChannelAlert wrote notification logs
  const afterStore = readStore();
  const savedInc = afterStore.sosIncidents.find((s) => s.id === incident.id);
  if (savedInc) {
    savedInc.notificationsSent = notificationsSent.map((n) => ({
      id: n.id,
      channel: n.channel,
      recipient: n.recipient,
      provider: n.provider,
      delivered: n.delivered
    }));
    writeStore(afterStore);
  }

  return { status: 201, data: { incident: savedInc || incident, pool, notificationsSent } };
}

export async function payPoolShare(poolId, paymentMethod = 'upi', user = null) {
  return verifyAndCapturePayment(poolId, { paymentMethod }, user);
}

function maskSenderName(fullName) {
  const parts = String(fullName || 'Traveler').trim().split(/\s+/);
  if (parts.length <= 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1].charAt(0)}.`;
}

function redactRawPhones(text) {
  return String(text || '').replace(/(\+?\d[\d\s-]{7,}\d)/g, '[protected number]');
}

function hasPoolChatAccess(pool, user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'driver') {
    const myDriverId = user.driverId || user.id;
    return !pool.dispatch || pool.dispatch.driverId === myDriverId || pool.dispatch.driverUserId === user.id;
  }
  return (
    !pool.userId ||
    pool.userId === user.id ||
    (pool.memberUserIds || []).includes(user.id)
  );
}

export function listPoolMessages(poolId, user) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (user && !hasPoolChatAccess(pool, user)) return { error: 'Not authorized.', status: 403 };
  const messages = (store.poolMessages || [])
    .filter((m) => m.poolId === poolId)
    .slice(-50);
  return { status: 200, data: { poolId, messages } };
}

export function postPoolMessage(poolId, messageText, user) {
  const cleanText = redactRawPhones(String(messageText || '').trim()).slice(0, 320);
  if (!cleanText) return { error: 'Message cannot be empty.', status: 400 };
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (user && !hasPoolChatAccess(pool, user)) return { error: 'Not authorized.', status: 403 };

  const senderRole = user?.role === 'driver' ? 'driver' : user?.role === 'admin' ? 'ops' : 'passenger';
  const msg = {
    id: `MSG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    poolId,
    senderUserId: user?.id || null,
    senderLabel: `${maskSenderName(user?.fullName || 'Traveler')} · ${senderRole === 'driver' ? 'Driver' : senderRole === 'ops' ? 'Safety Ops' : 'Co-Rider'}`,
    senderRole,
    message: cleanText,
    createdAt: new Date().toISOString()
  };
  store.poolMessages = store.poolMessages || [];
  store.poolMessages.push(msg);
  writeStore(store);
  return { status: 201, data: msg };
}
