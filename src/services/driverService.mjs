import { readStore, writeStore } from '../data/store.mjs';
import { advanceTripProgress, assignDriverToPool, verifyBoardingOtp } from './dispatchService.mjs';
import { dispatchMultiChannelAlert } from './notificationsService.mjs';

export function getDriverQueue(driverUser) {
  const store = readStore();
  const pools = [...store.pools].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );

  const myDriverId = driverUser?.driverId || driverUser?.id;
  const assignedToMe = pools.filter((p) => p.dispatch?.driverId === myDriverId);
  const waitingPools = pools.filter((p) => !p.dispatch);
  const otherFleetPools = pools.filter(
    (p) => p.dispatch && p.dispatch.driverId !== myDriverId
  );

  return {
    driver: {
      id: myDriverId || 'DRV',
      name: driverUser?.fullName || 'Driver Partner',
      email: driverUser?.email || '',
      vehicleModel: driverUser?.vehicleModel || '',
      licensePlate: driverUser?.licensePlate || '',
      verificationStatus: driverUser?.verificationStatus || 'APPROVED',
      driverDocuments: driverUser?.driverDocuments || null
    },
    assignedPools: [...assignedToMe, ...waitingPools, ...otherFleetPools],
    flightDelays: store.flightDelays || {}
  };
}

export function driverAcceptPool(poolId, driverUser) {
  const store = readStore();
  const userRecord = store.users.find((u) => u.id === driverUser?.id) || driverUser;
  if (
    process.env.REQUIRE_DRIVER_APPROVAL === '1' &&
    userRecord?.role === 'driver' &&
    userRecord?.verificationStatus !== 'APPROVED'
  ) {
    return {
      error: 'Your Driver KYC documents are pending Admin verification. Submit DL & RC in Driver Documents below.',
      status: 403
    };
  }
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (pool.dispatch) return { status: 200, data: pool };
  assignDriverToPool(pool, userRecord, store);
  writeStore(store);
  return { status: 200, data: pool };
}

export async function driverArriveAtBay(poolId) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (!pool.dispatch) return { error: 'Cab has not been accepted/dispatched yet.', status: 400 };

  pool.dispatch.arrivedAtBay = true;
  pool.dispatch.arrivedAtBayAt = new Date().toISOString();
  pool.events = [
    ...(pool.events || []),
    {
      timestamp: new Date().toISOString(),
      message: `Driver ${pool.dispatch.driverName} arrived at ${pool.meetupPoint.bay}.`
    }
  ];
  pool.updatedAt = new Date().toISOString();
  writeStore(store);

  const memberIds = new Set([pool.userId, ...(pool.memberUserIds || [])].filter(Boolean));
  for (const uid of memberIds) {
    const rider = store.users.find((u) => u.id === uid);
    if (rider) {
      await dispatchMultiChannelAlert({
        userId: rider.id,
        phone: rider.phone,
        email: rider.email,
        subject: `Vayora Link Cab Arrived at ${pool.meetupPoint.bay}`,
        message: `Your Vayora Link driver ${pool.dispatch.driverName} (${pool.dispatch.licensePlate}) has arrived at ${pool.meetupPoint.bay}. Share Boarding PIN ${pool.dispatch.boardingOtp} when boarding.`
      });
    }
  }

  return { status: 200, data: pool };
}

export function updateDriverLocation(poolId, coords = {}, driverUser = null) {
  const lat = Number(coords.lat);
  const lng = Number(coords.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { error: 'Valid latitude and longitude are required.', status: 400 };
  }
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (!pool.dispatch) return { error: 'Cab has not been dispatched yet.', status: 400 };

  pool.dispatch.driverLocation = {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    heading: Number(coords.heading || 0),
    speedKmph: Number(coords.speedKmph || 32),
    updatedBy: driverUser?.id || pool.dispatch.driverUserId || null,
    updatedAt: new Date().toISOString()
  };
  pool.updatedAt = new Date().toISOString();
  writeStore(store);
  return { status: 200, data: pool };
}

export function driverVerifyBoard(poolId, otp) {
  return verifyBoardingOtp(poolId, otp, null);
}

export function driverDropNextStop(poolId) {
  return advanceTripProgress(poolId, null);
}
