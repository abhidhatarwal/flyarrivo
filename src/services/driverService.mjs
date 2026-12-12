import { readStore, writeStore } from '../data/store.mjs';
import { advanceTripProgress, verifyBoardingOtp } from './dispatchService.mjs';

export function getDriverQueue(driverUser) {
  const store = readStore();
  const pools = [...store.pools].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );

  const assignedToMe = pools.filter(
    (p) => p.dispatch?.driverId === driverUser?.driverId
  );
  const fleetPools = pools.filter(
    (p) => p.dispatch?.driverId !== driverUser?.driverId
  );

  return {
    driver: {
      id: driverUser?.driverId || 'DRV-101',
      name: driverUser?.fullName || 'Rajesh Kumar',
      email: driverUser?.email || 'driver@arrivo.app'
    },
    assignedPools: [...assignedToMe, ...fleetPools],
    flightDelays: store.flightDelays || {}
  };
}

export function driverArriveAtBay(poolId) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (!pool.dispatch) return { error: 'Cab is not dispatched yet.', status: 400 };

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
