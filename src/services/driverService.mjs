import { readStore, writeStore } from '../data/store.mjs';
import { advanceTripProgress, assignDriverToPool, verifyBoardingOtp } from './dispatchService.mjs';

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
      licensePlate: driverUser?.licensePlate || ''
    },
    assignedPools: [...assignedToMe, ...waitingPools, ...otherFleetPools],
    flightDelays: store.flightDelays || {}
  };
}

export function driverAcceptPool(poolId, driverUser) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (pool.dispatch) return { status: 200, data: pool };
  const userRecord = store.users.find((u) => u.id === driverUser?.id) || driverUser;
  assignDriverToPool(pool, userRecord, store);
  writeStore(store);
  return { status: 200, data: pool };
}

export function driverArriveAtBay(poolId) {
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
  return { status: 200, data: pool };
}

export function driverVerifyBoard(poolId, otp) {
  return verifyBoardingOtp(poolId, otp, null);
}

export function driverDropNextStop(poolId) {
  return advanceTripProgress(poolId, null);
}
