import { getStorageMode, readStore, writeStore } from '../data/store.mjs';
import { getAllFlightsMerged } from './flightService.mjs';
import { sanitizeUser } from './profileService.mjs';
import { dispatchPoolCab } from './dispatchService.mjs';
import { matchBookingIntoPool, simulateFlightDelay } from './poolService.mjs';
import { getPaymentGatewayConfig } from './paymentService.mjs';
import { getNotificationProviderStatus } from './notificationsService.mjs';

export function getAdminOverview() {
  const store = readStore();
  const flights = getAllFlightsMerged();
  const totalRevenue = store.pools.reduce(
    (sum, p) => sum + (p.payment?.status === 'PAID' ? Number(p.payment.totalPaid || 0) : 0),
    0
  );
  const activeSos = store.sosIncidents.filter((s) => s.status === 'ACTIVE');

  const totalPools = store.pools.length;
  const matchedPoolsCount = store.pools.filter((p) => p.status === 'POOL_MATCHED').length;
  const totalPaxInPools = store.pools.reduce((s, p) => s + (p.stops?.length || 1), 0);
  const avgOccupancy = totalPools > 0 ? Number((totalPaxInPools / totalPools).toFixed(2)) : 0;
  const poolMatchRatePct = totalPools > 0 ? Math.round((matchedPoolsCount / totalPools) * 100) : 0;
  const avgDetourPct =
    totalPools > 0
      ? Math.round(store.pools.reduce((s, p) => s + Number(p.maxDetourPct || 0), 0) / totalPools)
      : 0;

  return {
    metrics: {
      totalUsers: store.users.length,
      totalBookings: store.bookings.length,
      totalPools,
      dispatchedCabs: store.pools.filter((p) => Boolean(p.dispatch)).length,
      activeSosCount: activeSos.length,
      totalRevenue,
      avgOccupancy,
      poolMatchRatePct,
      avgDetourPct
    },
    users: store.users.map(sanitizeUser),
    bookings: [...store.bookings].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    ),
    pools: [...store.pools].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    ),
    flights,
    sosIncidents: store.sosIncidents,
    complaints: store.complaints || [],
    payments: store.payments || [],
    notifications: (store.notifications || []).slice(0, 30),
    integrations: {
      storage: getStorageMode(),
      payment: getPaymentGatewayConfig(),
      notifications: getNotificationProviderStatus(),
      googleMapsConfigured: Boolean(process.env.GOOGLE_MAPS_API_KEY),
      aviationStackConfigured: Boolean(process.env.AVIATIONSTACK_API_KEY)
    },
    corporatePolicies: store.corporatePolicies || [],
    b2bDispatches: store.b2bDispatches || []
  };
}

export function adminReviewDriver(userId, statusInput = 'APPROVED', note = '') {
  const store = readStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return { error: 'User not found.', status: 404 };
  const nextStatus = statusInput === 'REJECTED' ? 'REJECTED' : 'APPROVED';
  user.verificationStatus = nextStatus;
  user.kycVerified = nextStatus === 'APPROVED';
  user.kycMethod =
    nextStatus === 'APPROVED'
      ? `Admin Approved DL/RC${note ? ` · ${note}` : ''}`
      : `Rejected${note ? ` · ${note}` : ''}`;
  user.updatedAt = new Date().toISOString();
  writeStore(store);
  return { status: 200, data: sanitizeUser(user) };
}

export function adminToggleUserKyc(userId, kycVerified) {
  const store = readStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return { error: 'User not found.', status: 404 };
  user.kycVerified = Boolean(kycVerified);
  user.kycMethod = user.kycVerified ? 'Admin Verified' : 'Pending Verification';
  user.updatedAt = new Date().toISOString();
  writeStore(store);
  return { status: 200, data: sanitizeUser(user) };
}

export function adminAddOrUpdateFlight(payload = {}) {
  const flightNumber = String(payload.flightNumber || '').trim().toUpperCase();
  const airline = String(payload.airline || '').trim();
  const origin = String(payload.origin || '').trim();
  const airportCode = String(payload.airportCode || 'DEL').trim().toUpperCase();
  const terminal = String(payload.terminal || 'T3').trim().toUpperCase();
  const flightType = payload.flightType === 'international' ? 'international' : 'domestic';
  const scheduledArrivalTime = String(payload.scheduledArrivalTime || '22:00').trim();

  if (!flightNumber || !airline || !origin) {
    return { error: 'Flight number, airline, and origin are required.', status: 400 };
  }

  const store = readStore();
  const entry = {
    flightNumber,
    airline,
    origin,
    airportCode,
    terminal,
    flightType,
    scheduledArrivalTime,
    aircraft: String(payload.aircraft || 'A320neo').trim(),
    status: String(payload.status || 'On Time').trim()
  };

  const idx = (store.customFlights || []).findIndex(
    (f) => f.flightNumber.toUpperCase() === flightNumber
  );
  if (idx >= 0) store.customFlights[idx] = entry;
  else store.customFlights.unshift(entry);

  writeStore(store);
  return { status: 200, data: entry };
}

export function adminUpdateFlightDelay(flightNumber, delayMinutes) {
  return simulateFlightDelay(flightNumber, delayMinutes);
}

export function adminDispatchPool(poolId) {
  return dispatchPoolCab(poolId, null, true);
}

export function adminBackfillPool(bookingId) {
  return matchBookingIntoPool(bookingId, 'Admin triggered AI pool backfill re-match.');
}

export function adminResolveSos(incidentId) {
  const store = readStore();
  const inc = store.sosIncidents.find((s) => s.id === incidentId);
  if (!inc) return { error: 'SOS incident not found.', status: 404 };
  inc.status = 'RESOLVED';
  inc.resolvedAt = new Date().toISOString();
  writeStore(store);
  return { status: 200, data: inc };
}
