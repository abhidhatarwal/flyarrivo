import crypto from 'node:crypto';
import { AIRPORT_ACCESS_FEE, AIRPORTS, VEHICLE_CATEGORIES } from '../data/catalog.mjs';
import { readStore, writeStore } from '../data/store.mjs';
import { computeCurbsideEta } from './bookingService.mjs';
import { getAirportMetadata } from './flightService.mjs';

const MAX_DETOUR_RATIO = 1.25; // Hard constraint: max +25% detour overhead

function toMinutes(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

function addMinutes(hhmm, delta) {
  const total = ((toMinutes(hhmm) + delta) % 1440 + 1440) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingDeg(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function angleDiffDeg(a, b) {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function maskDisplayName(fullName) {
  const parts = String(fullName || 'Traveler').trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1].charAt(0)}.`;
}

function getMeetupPoint(airport, terminal) {
  const fallback = {
    DEL: {
      T3: {
        bay: 'Vayora Link Smart Bay A4 · Pillar 6',
        zone: 'Terminal 3 Arrival Forecourt, Lane 2',
        walkGuide: 'Exit Arrival Gate 5 → cross pedestrian lane → Pillar 6 (3 min walk)',
        walkMinutes: 3,
        walkMeters: 220,
        userLat: airport.lat + 0.0012,
        userLng: airport.lng - 0.0014,
        pickupLat: airport.lat - 0.0004,
        pickupLng: airport.lng + 0.0006
      },
      T2: {
        bay: 'Vayora Link Zone B1 · Pillar 3',
        zone: 'Terminal 2 Ground Arrival Pickup Lane',
        walkGuide: 'Exit Main Arrival Hall → turn left toward Pickup Zone B (2 min walk)',
        walkMinutes: 2,
        walkMeters: 160,
        userLat: airport.lat + 0.0009,
        userLng: airport.lng - 0.001,
        pickupLat: airport.lat - 0.0002,
        pickupLng: airport.lng + 0.0005
      },
      T1: {
        bay: 'Vayora Link Express Bay C2',
        zone: 'Terminal 1D Arrival Forecourt',
        walkGuide: 'Exit T1 Arrival Gate 2 → follow App-Cab signage to Bay C2 (3 min walk)',
        walkMinutes: 3,
        walkMeters: 210,
        userLat: airport.lat + 0.0011,
        userLng: airport.lng - 0.0011,
        pickupLat: airport.lat - 0.0003,
        pickupLng: airport.lng + 0.0005
      }
    },
    BOM: {
      T2: {
        bay: 'Vayora Link Zone B2 · P4 Level',
        zone: 'Terminal 2 Multi-Level Car Park, Level P4',
        walkGuide: 'Take Arrival Elevator to P4 → App-Cab Pickup Zone B2 (4 min walk)',
        walkMinutes: 4,
        walkMeters: 280,
        userLat: airport.lat + 0.0013,
        userLng: airport.lng - 0.0012,
        pickupLat: airport.lat - 0.0005,
        pickupLng: airport.lng + 0.0006
      }
    },
    BLR: {
      T1: {
        bay: 'Vayora Link Express Bay 7',
        zone: 'Terminal 1 Arrival Lane C',
        walkGuide: 'Exit Arrival Hall → cross to Lane C, Bay 7 (3 min walk)',
        walkMinutes: 3,
        walkMeters: 200,
        userLat: airport.lat + 0.001,
        userLng: airport.lng - 0.001,
        pickupLat: airport.lat - 0.0004,
        pickupLng: airport.lng + 0.0005
      }
    }
  };
  return (
    fallback[airport.code]?.[terminal] ||
    Object.values(fallback[airport.code] || {})[0] || {
      bay: 'Vayora Link Smart Bay A1',
      zone: `${airport.code} Terminal ${terminal} Arrival Forecourt`,
      walkGuide: 'Follow App-Cab signs at terminal arrival exit.',
      walkMinutes: 3,
      walkMeters: 200,
      userLat: airport.lat + 0.001,
      userLng: airport.lng - 0.001,
      pickupLat: airport.lat - 0.0004,
      pickupLng: airport.lng + 0.0005
    }
  );
}

/**
 * Computes optimal drop-off stop sequence (nearest-first / shortest total route from airport)
 * and verifies that no rider exceeds the 25% detour cap.
 */
export function optimizeStopSequence(airport, members) {
  if (members.length <= 1) {
    const m = members[0];
    const directKm = Math.max(4, haversineKm(airport.lat, airport.lng, m.dropPin.lat, m.dropPin.lng) * 1.25);
    return {
      orderedMembers: members,
      totalRouteKm: Number(directKm.toFixed(1)),
      maxDetourPct: 0,
      withinDetourLimit: true,
      perMemberMetrics: [
        {
          id: m.id,
          directKm: Number(directKm.toFixed(1)),
          cumKm: Number(directKm.toFixed(1)),
          detourPct: 0
        }
      ]
    };
  }

  // Generate all permutations (max 3-4 stops per cab) and choose min total route
  function permute(arr) {
    if (arr.length <= 1) return [arr];
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      const rest = arr.slice(0, i).concat(arr.slice(i + 1));
      for (const p of permute(rest)) {
        out.push([arr[i], ...p]);
      }
    }
    return out;
  }

  let bestPlan = null;
  for (const seq of permute(members)) {
    let curLat = airport.lat;
    let curLng = airport.lng;
    let cumKm = 0;
    let maxDetourPct = 0;
    const metrics = [];

    for (const m of seq) {
      const legKm = haversineKm(curLat, curLng, m.dropPin.lat, m.dropPin.lng) * 1.25;
      cumKm += legKm;
      const directKm = Math.max(4, haversineKm(airport.lat, airport.lng, m.dropPin.lat, m.dropPin.lng) * 1.25);
      const detourPct = Math.max(0, Math.round(((cumKm - directKm) / directKm) * 100));
      if (detourPct > maxDetourPct) maxDetourPct = detourPct;
      metrics.push({
        id: m.id,
        directKm: Number(directKm.toFixed(1)),
        cumKm: Number(cumKm.toFixed(1)),
        detourPct
      });
      curLat = m.dropPin.lat;
      curLng = m.dropPin.lng;
    }

    if (!bestPlan || cumKm < bestPlan.totalRouteKm) {
      bestPlan = {
        orderedMembers: seq,
        totalRouteKm: Number(cumKm.toFixed(1)),
        maxDetourPct,
        withinDetourLimit: maxDetourPct <= Math.round((MAX_DETOUR_RATIO - 1) * 100),
        perMemberMetrics: metrics
      };
    }
  }

  return bestPlan;
}

/**
 * Scores candidate compatibility using Arrivo.pdf's 5-tier Priority Matching Hierarchy:
 * 1. Same flight
 * 2. Same/nearby landing time
 * 3. Same destination
 * 4. Same route/corridor
 * 5. Nearby destination
 */
export function scoreCandidateMatch(primary, candidate, airport, currentMembers) {
  // Hard constraint 1: same airport
  if (candidate.airportCode !== primary.airportCode) {
    return { eligible: false, reason: 'Different airport' };
  }

  // Hard constraint 2: Women-Only strict isolation
  if (Boolean(primary.womenOnly) !== Boolean(candidate.womenOnly)) {
    return { eligible: false, reason: 'Women-Only pool constraint' };
  }

  // Hard constraint 3: Cab category compatibility (or Economy/Sedan compatibility)
  const vehicle = VEHICLE_CATEGORIES.find((v) => v.id === primary.vehicleCategory);
  if (!vehicle) {
    return { eligible: false, reason: 'Unknown vehicle category' };
  }

  const totalPax = currentMembers.reduce((s, m) => s + m.passengers, 0) + candidate.passengers;
  const totalLuggage = currentMembers.reduce((s, m) => s + m.totalLuggageScore, 0) + candidate.totalLuggageScore;
  if (totalPax > vehicle.maxSeats || totalLuggage > vehicle.maxLuggageScore) {
    return { eligible: false, reason: 'Vehicle seating or trunk capacity exceeded' };
  }

  // Hard constraint 4: Curbside ready window overlap
  const primaryReadyMin = toMinutes(primary.curbsideReadyTime);
  const candReadyMin = toMinutes(candidate.curbsideReadyTime);
  const diffMin = Math.abs(primaryReadyMin - candReadyMin);
  const maxWait = Math.min(primary.maxWaitMinutes || 25, candidate.maxWaitMinutes || 25);
  if (diffMin > maxWait) {
    return { eligible: false, reason: `Arrival gap ${diffMin}m exceeds ${maxWait}m wait cap` };
  }

  // Hard constraint 5: Detour <= 25%
  const routeCheck = optimizeStopSequence(airport, [...currentMembers, candidate]);
  if (!routeCheck.withinDetourLimit) {
    return { eligible: false, reason: `Detour ${routeCheck.maxDetourPct}% exceeds 25% limit` };
  }

  // Compute 5-Tier Priority Score
  const tiers = [];
  let score = 0;

  if (candidate.flightNumber === primary.flightNumber) {
    score += 40;
    tiers.push({ tier: 1, label: 'Same Flight' });
  }
  if (diffMin <= 20) {
    score += Math.max(10, 25 - diffMin);
    tiers.push({ tier: 2, label: diffMin === 0 ? 'Same Ready Time' : `Nearby Landing (${diffMin}m gap)` });
  }

  const distBetweenDrops = haversineKm(
    primary.dropPin.lat,
    primary.dropPin.lng,
    candidate.dropPin.lat,
    candidate.dropPin.lng
  );

  if (distBetweenDrops <= 2.5) {
    score += 20;
    tiers.push({ tier: 3, label: 'Same Destination' });
  } else {
    const b1 = bearingDeg(airport.lat, airport.lng, primary.dropPin.lat, primary.dropPin.lng);
    const b2 = bearingDeg(airport.lat, airport.lng, candidate.dropPin.lat, candidate.dropPin.lng);
    if (angleDiffDeg(b1, b2) <= 28) {
      score += 14;
      tiers.push({ tier: 4, label: 'Same Route / Corridor' });
    } else if (distBetweenDrops <= 8) {
      score += 8;
      tiers.push({ tier: 5, label: 'Nearby Destination' });
    }
  }

  if (tiers.length === 0) {
    tiers.push({ tier: 5, label: 'Nearby Destination' });
  }

  return {
    eligible: true,
    score: Math.min(99, score),
    tiers,
    detourPct: routeCheck.maxDetourPct,
    routeCheck
  };
}

function normalizeBookingAsMember(booking, flightDelays = {}, isPrimaryUser = true) {
  const delayMin = Number(flightDelays[booking.flightNumber] || 0);
  const effectiveEta = computeCurbsideEta({
    scheduledArrivalTime: addMinutes(booking.eta.scheduledArrivalTime, delayMin),
    flightType: booking.flightType,
    luggage: booking.luggage
  });
  return {
    id: booking.id,
    userId: booking.userId || null,
    isPrimaryUser,
    passenger: booking.passenger,
    flightNumber: booking.flightNumber,
    flightStatus: delayMin > 0 ? `Delayed +${delayMin}m` : 'Scheduled · Live Match',
    flightType: booking.flightType,
    airportCode: booking.airportCode,
    terminal: booking.terminal,
    scheduledArrivalTime: booking.eta.scheduledArrivalTime,
    delayMinutes: delayMin,
    curbsideReadyTime: effectiveEta.curbsideReadyTime,
    isNightArrival: effectiveEta.isNightArrival,
    destinationLabel: booking.dropPin?.label || booking.destination.label,
    corridorId: booking.destination.corridorId,
    dropPin: booking.dropPin,
    passengers: booking.passengers,
    luggage: booking.luggage,
    totalLuggageScore: booking.totalLuggageScore,
    vehicleCategory: booking.vehicleCategory,
    vehicleName: booking.vehicleName,
    maxWaitMinutes: booking.maxWaitMinutes || 25,
    womenOnly: Boolean(booking.womenOnly),
    guaranteedMaxFare: booking.fare.guaranteedMaxFare
  };
}

function normalizeCandidateWithDelay(candidate, flightDelays = {}) {
  const delayMin = Number(flightDelays[candidate.flightNumber] || 0);
  const shiftedReady = addMinutes(candidate.curbsideReadyTime, delayMin);
  return {
    ...candidate,
    delayMinutes: delayMin,
    curbsideReadyTime: shiftedReady
  };
}

function computePoolFares(vehicle, routePlan, primarySoloMaxFare) {
  const rawTotalFare =
    Math.round(Math.max(240, 160 + routePlan.totalRouteKm * 34) * vehicle.fareMultiplier) +
    AIRPORT_ACCESS_FEE;
  const totalDirectSum = routePlan.perMemberMetrics.reduce((s, m) => s + m.directKm, 0) || 1;

  const shares = {};
  for (const m of routePlan.perMemberMetrics) {
    const memberObj = routePlan.orderedMembers.find((x) => x.id === m.id);
    const weight = m.directKm / totalDirectSum;
    let share = Math.round(rawTotalFare * weight * 1.05);
    // Guarantee price protection: never above solo benchmark cap
    if (memberObj?.guaranteedMaxFare) {
      share = Math.min(share, memberObj.guaranteedMaxFare);
    } else if (primarySoloMaxFare && routePlan.orderedMembers.length > 1) {
      share = Math.min(share, Math.round(primarySoloMaxFare * 0.72));
    }
    shares[m.id] = share;
  }

  return { totalPoolFare: rawTotalFare, shares };
}

export function matchBookingIntoPool(bookingId, reasonLog = null) {
  const store = readStore();
  const booking = store.bookings.find((b) => b.id === bookingId);
  if (!booking) {
    return { error: `Booking ${bookingId} not found.`, status: 404 };
  }

  const airport =
    getAirportMetadata(booking.airportCode) ||
    AIRPORTS.find((a) => a.code === booking.airportCode) || {
      code: booking.airportCode,
      name: `${booking.airportCode} Airport`,
      city: booking.airportCode,
      lat: booking.dropPin?.lat || 28.5562,
      lng: booking.dropPin?.lng || 77.1
    };
  const vehicle = VEHICLE_CATEGORIES.find((v) => v.id === booking.vehicleCategory) || VEHICLE_CATEGORIES[1];
  const primary = normalizeBookingAsMember(booking, store.flightDelays, true);

  // Match ONLY against real active passenger bookings in store.bookings (no synthetic demo riders)
  const candidates = (store.bookings || [])
    .filter(
      (b) =>
        b.id !== primary.id &&
        b.status !== 'CANCELLED' &&
        b.status !== 'COMPLETED' &&
        (!b.userId || b.userId !== booking.userId)
    )
    .map((b) => normalizeBookingAsMember(b, store.flightDelays, false));

  const members = [primary];
  const matchedTiersMap = new Map();
  const rejectionNotes = [];

  const scoredPool = candidates
    .map((cand) => ({ cand, evalRes: scoreCandidateMatch(primary, cand, airport, [primary]) }))
    .sort((a, b) => (b.evalRes.score || 0) - (a.evalRes.score || 0));

  for (const { cand } of scoredPool) {
    if (members.length >= 3) break;
    const reEval = scoreCandidateMatch(primary, cand, airport, members);
    if (reEval.eligible) {
      members.push({ ...cand, matchScore: reEval.score, matchTiers: reEval.tiers });
      for (const t of reEval.tiers) {
        matchedTiersMap.set(t.tier, t.label);
      }
    } else {
      rejectionNotes.push(`${maskDisplayName(cand.passenger.fullName)}: ${reEval.reason}`);
    }
  }

  const routePlan = optimizeStopSequence(airport, members);
  const fares = computePoolFares(vehicle, routePlan, booking.fare.guaranteedMaxFare);

  const primaryTouchdownMin = toMinutes(primary.scheduledArrivalTime);
  const poolReadyMin = Math.max(...members.map((m) => toMinutes(m.curbsideReadyTime)));
  let minutesUntilPickup = poolReadyMin - primaryTouchdownMin;
  if (minutesUntilPickup < 0) minutesUntilPickup += 1440;
  minutesUntilPickup = Math.max(5, Math.min(180, minutesUntilPickup));

  const poolReadyHh = String(Math.floor(poolReadyMin / 60) % 24).padStart(2, '0');
  const poolReadyMm = String(poolReadyMin % 60).padStart(2, '0');
  const poolCurbsideReadyTime = `${poolReadyHh}:${poolReadyMm}`;

  const totalSeatsUsed = members.reduce((s, m) => s + m.passengers, 0);
  const totalLuggageUsed = members.reduce((s, m) => s + m.totalLuggageScore, 0);

  const memberBookingIds = members.map((m) => m.id);
  const memberUserIds = [...new Set(members.map((m) => m.userId).filter(Boolean))];

  const existingIdx = store.pools.findIndex(
    (p) => p.primaryBookingId === booking.id || (p.memberBookingIds || []).includes(booking.id)
  );
  const previousPool = existingIdx >= 0 ? store.pools[existingIdx] : null;

  const pool = {
    id: previousPool?.id || `POOL-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    userId: booking.userId || null,
    primaryBookingId: booking.id,
    memberBookingIds,
    memberUserIds,
    status:
      members.length > 1
        ? 'POOL_MATCHED'
        : booking.soloFallbackConsent
          ? 'SOLO_FALLBACK_PROTECTED'
          : 'WAITING_FOR_POOL',
    airportCode: airport.code,
    terminal: booking.terminal,
    meetupPoint: getMeetupPoint(airport, booking.terminal),
    vehicleCategory: vehicle.id,
    vehicleName: vehicle.name,
    maxSeats: vehicle.maxSeats,
    seatsUsed: totalSeatsUsed,
    maxLuggageScore: vehicle.maxLuggageScore,
    luggageUsed: totalLuggageUsed,
    womenOnly: Boolean(booking.womenOnly),
    isNightArrival: primary.isNightArrival,
    poolCurbsideReadyTime,
    minutesUntilPickup,
    priorityTiersMatched: Array.from(matchedTiersMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([tier, label]) => ({ tier, label })),
    totalRouteKm: routePlan.totalRouteKm,
    maxDetourPct: routePlan.maxDetourPct,
    totalPoolFare: fares.totalPoolFare,
    stops: routePlan.orderedMembers.map((m, idx) => {
      const metric = routePlan.perMemberMetrics.find((x) => x.id === m.id);
      return {
        stopNumber: idx + 1,
        memberId: m.id,
        memberUserId: m.userId || null,
        isPrimaryUser: Boolean(m.isPrimaryUser),
        displayName: maskDisplayName(m.passenger.fullName),
        kycVerified: Boolean(m.passenger.kycVerified),
        flightNumber: m.flightNumber,
        flightStatus: m.flightStatus || 'Scheduled',
        delayMinutes: m.delayMinutes || 0,
        curbsideReadyTime: m.curbsideReadyTime,
        dropAreaLabel: m.destinationLabel,
        dropPin: m.isPrimaryUser
          ? m.dropPin
          : { lat: m.dropPin.lat, lng: m.dropPin.lng, label: m.destinationLabel },
        passengers: m.passengers,
        luggageScore: m.totalLuggageScore,
        detourPct: metric?.detourPct || 0,
        fareShare: fares.shares[m.id]
      };
    }),
    events: reasonLog
      ? [
          ...(previousPool?.events || []),
          { timestamp: new Date().toISOString(), message: reasonLog }
        ]
      : previousPool?.events || [
          {
            timestamp: new Date().toISOString(),
            message:
              members.length > 1
                ? `Matched ${members.length} travelers (${vehicle.name}) · Max detour +${routePlan.maxDetourPct}%`
                : 'Ride booked live. Open for verified co-passengers landing along your corridor.'
          }
        ],
    dispatch: previousPool?.dispatch || null,
    trip: previousPool?.trip || {
      stage: 'PRE_LANDING',
      otpVerified: false,
      currentStopIndex: 0,
      shareToken: null,
      shareUrl: null
    },
    payment: previousPool?.payment || {
      status: 'UNPAID',
      method: null,
      receiptId: null,
      paidAt: null
    },
    excludedCandidates: rejectionNotes.slice(0, 4),
    updatedAt: new Date().toISOString()
  };

  if (existingIdx >= 0) {
    store.pools[existingIdx] = pool;
  } else {
    store.pools.push(pool);
  }

  // Merge any co-matched solo pool records into this live shared pool
  if (memberBookingIds.length > 1) {
    store.pools = store.pools.filter(
      (p) => p.id === pool.id || !memberBookingIds.includes(p.primaryBookingId)
    );
    for (const b of store.bookings) {
      if (memberBookingIds.includes(b.id)) {
        b.status = pool.status;
        b.poolId = pool.id;
      }
    }
  } else {
    booking.status = pool.status;
    booking.poolId = pool.id;
  }

  writeStore(store);

  return { status: 200, data: pool };
}

export function listPools(userId = null) {
  const store = readStore();
  const filtered = userId
    ? store.pools.filter(
        (p) => p.userId === userId || (p.memberUserIds || []).includes(userId)
      )
    : store.pools;
  return {
    pools: [...filtered].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    ),
    flightDelays: store.flightDelays || {}
  };
}

export function simulateFlightDelay(flightNumber, delayMinutes) {
  const cleanFlight = String(flightNumber || '').trim().toUpperCase();
  const delay = Number(delayMinutes);
  if (!cleanFlight) {
    return { error: 'Flight number is required.', status: 400 };
  }
  if (!Number.isFinite(delay) || delay < 0 || delay > 240) {
    return { error: 'Delay must be between 0 and 240 minutes.', status: 400 };
  }

  const store = readStore();
  store.flightDelays = {
    ...(store.flightDelays || {}),
    [cleanFlight]: delay
  };
  writeStore(store);

  const updatedPools = [];
  for (const booking of store.bookings) {
    const affected =
      booking.flightNumber === cleanFlight ||
      store.pools.some(
        (p) =>
          p.primaryBookingId === booking.id &&
          p.stops.some((s) => s.flightNumber === cleanFlight)
      );

    if (affected || booking.poolId) {
      const note =
        delay === 0
          ? `${cleanFlight} delay cleared → AI re-evaluated optimal pool.`
          : `Flight ${cleanFlight} delayed +${delay}m → Curbside ready time shifted & AI re-pooled automatically.`;
      const res = matchBookingIntoPool(booking.id, note);
      if (res.data) updatedPools.push(res.data);
    }
  }

  return {
    status: 200,
    data: {
      flightNumber: cleanFlight,
      delayMinutes: delay,
      updatedPools
    }
  };
}
