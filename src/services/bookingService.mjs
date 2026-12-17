import crypto from 'node:crypto';
import {
  AIRPORT_ACCESS_FEE,
  AIRPORTS,
  KNOWN_PLACES,
  LUGGAGE_WEIGHTS,
  VEHICLE_CATEGORIES
} from '../data/catalog.mjs';
import { readStore, writeStore } from '../data/store.mjs';
import { synthesizeCustomPlace } from './geoService.mjs';
import { getAirportMetadata, lookupFlightOrPnrAsync } from './flightService.mjs';
import { evaluateCorporatePolicyForEmail } from './b2bService.mjs';
import { processBookingCancellationRefund } from './paymentService.mjs';

function addMinutesToTime(hhmm, minutesToAdd) {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!match) return { time: '00:00', dayOffset: 0 };
  const totalMins = Number(match[1]) * 60 + Number(match[2]) + minutesToAdd;
  const dayOffset = Math.floor(totalMins / 1440);
  const wrapped = ((totalMins % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const mm = String(wrapped % 60).padStart(2, '0');
  return { time: `${hh}:${mm}`, dayOffset };
}

function isNightTime(hhmm) {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!match) return false;
  const hour = Number(match[1]);
  return hour >= 21 || hour < 6;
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

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export async function lookupFlightOrPnr(rawQuery, travelDate) {
  return lookupFlightOrPnrAsync(rawQuery, travelDate);
}

export function searchDestinations(rawQuery, airportCode) {
  const q = String(rawQuery || '').trim().toLowerCase();
  const airport = AIRPORTS.find((a) => a.code === airportCode) || AIRPORTS[0];

  const scored = KNOWN_PLACES.filter((p) => {
    if (!q) return p.airportCode === airport.code;
    return (
      p.label.toLowerCase().includes(q) ||
      p.area.toLowerCase().includes(q) ||
      p.corridorId.toLowerCase().includes(q)
    );
  }).sort((a, b) => {
    const aLocal = a.airportCode === airport.code ? 0 : 1;
    const bLocal = b.airportCode === airport.code ? 0 : 1;
    return aLocal - bLocal;
  });

  const results = scored.slice(0, 8);
  if (q.length >= 2) {
    const exactExists = results.some((r) => r.label.toLowerCase() === q);
    if (!exactExists) {
      results.push(synthesizeCustomPlace(rawQuery.trim(), airport));
    }
  }
  return results;
}

function resolveDestination(payload, airport) {
  if (payload.destinationId) {
    const known = KNOWN_PLACES.find((d) => d.id === payload.destinationId);
    if (known) return known;
  }

  const label = String(payload.destinationLabel || payload.destinationQuery || '').trim();
  if (!label) return null;

  if (typeof payload.areaLat === 'number' && typeof payload.areaLng === 'number') {
    return {
      id: payload.destinationId || `custom-${hashString(label).toString(16)}`,
      airportCode: airport.code,
      corridorId: 'custom',
      label,
      area: `${airport.city} Region`,
      lat: payload.areaLat,
      lng: payload.areaLng,
      isCustom: true
    };
  }

  const exact = KNOWN_PLACES.find((d) => d.label.toLowerCase() === label.toLowerCase());
  if (exact) return exact;

  return synthesizeCustomPlace(label, airport);
}

export function evaluateLuggageAndCapacity({ passengers, luggage, vehicleCategory }) {
  const paxCount = Number(passengers);
  if (!Number.isInteger(paxCount) || paxCount < 1 || paxCount > 4) {
    return { error: 'Passenger count must be between 1 and 4.', status: 400 };
  }

  const cabin = Math.max(0, Number(luggage?.cabin || 0));
  const checkin = Math.max(0, Number(luggage?.checkin || 0));
  const oversized = Math.max(0, Number(luggage?.oversized || 0));

  if (!Number.isInteger(cabin) || !Number.isInteger(checkin) || !Number.isInteger(oversized)) {
    return { error: 'Luggage counts must be whole numbers.', status: 400 };
  }

  const totalLuggageScore =
    cabin * LUGGAGE_WEIGHTS.cabin +
    checkin * LUGGAGE_WEIGHTS.checkin +
    oversized * LUGGAGE_WEIGHTS.oversized;

  const vehicle = VEHICLE_CATEGORIES.find((v) => v.id === vehicleCategory);
  if (!vehicle) {
    return { error: 'Invalid cab category selected.', status: 400 };
  }

  const fitsSeats = paxCount <= vehicle.maxSeats;
  const fitsLuggage = totalLuggageScore <= vehicle.maxLuggageScore;
  const compatible = fitsSeats && fitsLuggage;

  let recommendedUpgrade = null;
  if (!compatible) {
    recommendedUpgrade =
      VEHICLE_CATEGORIES.find(
        (v) => paxCount <= v.maxSeats && totalLuggageScore <= v.maxLuggageScore
      ) || null;
  }

  return {
    status: 200,
    data: {
      paxCount,
      luggage: { cabin, checkin, oversized },
      totalLuggageScore,
      vehicle,
      fitsSeats,
      fitsLuggage,
      compatible,
      recommendedUpgrade
    }
  };
}

export function computeCurbsideEta({ scheduledArrivalTime, flightType, luggage }) {
  const isInternational = flightType === 'international';
  const deplaningMin = isInternational ? 25 : 10;
  const largeBags = Number(luggage?.checkin || 0) + Number(luggage?.oversized || 0);
  const baggageBufferMin = largeBags === 0 ? 0 : 18 + Math.max(0, largeBags - 2) * 3;
  const totalBufferMin = deplaningMin + baggageBufferMin;

  const { time: curbsideReadyTime, dayOffset } = addMinutesToTime(
    scheduledArrivalTime,
    totalBufferMin
  );

  return {
    scheduledArrivalTime,
    deplaningMin,
    baggageBufferMin,
    totalBufferMin,
    curbsideReadyTime,
    dayOffset,
    isNightArrival: isNightTime(curbsideReadyTime)
  };
}

export function computeUpfrontFare({ distanceKm, vehicle }) {
  const rawDistanceFare = Math.max(220, Math.round(160 + distanceKm * 34));
  const soloFare = Math.round(rawDistanceFare * vehicle.fareMultiplier) + AIRPORT_ACCESS_FEE;
  const estimatedPool2 = Math.round(soloFare * 0.58);
  const estimatedPool3 = Math.round(soloFare * 0.42);
  const savingsPct = Math.round(((soloFare - estimatedPool3) / soloFare) * 100);

  return {
    currency: 'INR',
    effectiveDistanceKm: Number(distanceKm.toFixed(1)),
    airportAccessFee: AIRPORT_ACCESS_FEE,
    soloBenchmarkFare: soloFare,
    estimatedPool2Fare: estimatedPool2,
    estimatedPool3Fare: estimatedPool3,
    guaranteedMaxFare: soloFare,
    estimatedSavingsPct: savingsPct
  };
}

export function buildQuote(payload = {}, user = null) {
  const store = readStore();
  const profile = user || store.users[0];

  const reqCode = String(payload.airportCode || '').trim().toUpperCase();
  const cachedOrKnown = (reqCode ? getAirportMetadata(reqCode) : null) || AIRPORTS.find((a) => a.code === reqCode);
  const airport =
    cachedOrKnown ||
    (reqCode && Number.isFinite(Number(payload.airportLat ?? payload.areaLat))
      ? {
          code: reqCode,
          name: payload.airportName || `${reqCode} International Airport`,
          city: payload.airportCity || reqCode,
          terminals: [payload.terminal || 'T1'],
          lat: Number(payload.airportLat ?? payload.areaLat),
          lng: Number(payload.airportLng ?? payload.areaLng)
        }
      : AIRPORTS[0]);

  const destination = resolveDestination(payload, airport);
  if (!destination) {
    return { error: 'Please select or enter a destination.', status: 400 };
  }

  const flightNumber = String(payload.flightNumber || '').trim().toUpperCase();
  if (!flightNumber) {
    return { error: 'Flight number is required.', status: 400 };
  }

  const scheduledArrivalTime = String(payload.scheduledArrivalTime || '').trim();
  if (!/^\d{2}:\d{2}$/.test(scheduledArrivalTime)) {
    return { error: 'Valid scheduled arrival time (HH:MM) is required.', status: 400 };
  }

  const capacityCheck = evaluateLuggageAndCapacity({
    passengers: payload.passengers ?? 1,
    luggage: payload.luggage || { cabin: 0, checkin: 0, oversized: 0 },
    vehicleCategory: payload.vehicleCategory || 'sedan'
  });

  if (capacityCheck.error) {
    return capacityCheck;
  }

  const womenOnly = Boolean(payload.womenOnly);
  if (womenOnly && !profile?.kycVerified) {
    return {
      error: 'Women-Only pooling requires a KYC-verified passenger profile.',
      status: 400
    };
  }

  const terminal = payload.terminal || airport.terminals[0];
  const eta = computeCurbsideEta({
    scheduledArrivalTime,
    flightType: payload.flightType === 'international' ? 'international' : 'domestic',
    luggage: capacityCheck.data.luggage
  });

  const corporatePolicy = evaluateCorporatePolicyForEmail(
    profile?.corporateEmail,
    eta.isNightArrival
  );
  const effectiveWomenOnly = corporatePolicy?.nightSafetyEnforced ? true : womenOnly;

  const pinLat =
    typeof payload.dropPin?.lat === 'number' ? payload.dropPin.lat : destination.lat;
  const pinLng =
    typeof payload.dropPin?.lng === 'number' ? payload.dropPin.lng : destination.lng;

  const dropPin = {
    lat: Number(pinLat.toFixed(5)),
    lng: Number(pinLng.toFixed(5)),
    label: String(payload.dropPin?.label || destination.label).trim(),
    confirmed: Boolean(payload.dropPin?.confirmed)
  };

  const rawKm =
    Number.isFinite(airport?.lat) && Number.isFinite(airport?.lng)
      ? haversineKm(airport.lat, airport.lng, dropPin.lat, dropPin.lng) * 1.25
      : 14;
  const distanceKm = Math.max(4, Math.min(85, Number.isFinite(rawKm) ? rawKm : 14));

  const fare = computeUpfrontFare({
    distanceKm,
    vehicle: capacityCheck.data.vehicle
  });

  return {
    status: 200,
    data: {
      airport,
      terminal,
      flightNumber,
      pnr: payload.pnr ? String(payload.pnr).trim().toUpperCase() : null,
      travelDate: payload.travelDate || new Date().toISOString().slice(0, 10),
      flightType: payload.flightType === 'international' ? 'international' : 'domestic',
      destination,
      dropPin,
      customAddressNote: String(payload.customAddressNote || '').trim(),
      passengers: capacityCheck.data.paxCount,
      luggage: capacityCheck.data.luggage,
      totalLuggageScore: capacityCheck.data.totalLuggageScore,
      vehicleCategory: capacityCheck.data.vehicle.id,
      vehicleName: capacityCheck.data.vehicle.name,
      capacity: {
        compatible: capacityCheck.data.compatible,
        fitsSeats: capacityCheck.data.fitsSeats,
        fitsLuggage: capacityCheck.data.fitsLuggage,
        maxSeats: capacityCheck.data.vehicle.maxSeats,
        maxLuggageScore: capacityCheck.data.vehicle.maxLuggageScore,
        recommendedUpgrade: capacityCheck.data.recommendedUpgrade
      },
      soloFallbackConsent: payload.soloFallbackConsent !== false,
      womenOnly: effectiveWomenOnly,
      corporatePolicy,
      eta,
      fare
    }
  };
}

export function listBookings(userId = null) {
  const store = readStore();
  const filtered = userId
    ? store.bookings.filter((b) => b.userId === userId)
    : store.bookings;
  return [...filtered].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function createBooking(payload = {}, user = null) {
  const store = readStore();
  const profile = user || store.users[0];
  if (!profile?.kycVerified) {
    return {
      error: 'Please complete passenger KYC verification in your profile before booking.',
      status: 400
    };
  }

  const quoteResult = buildQuote(payload, profile);
  if (quoteResult.error) {
    return quoteResult;
  }

  const quote = quoteResult.data;
  if (!quote.capacity.compatible) {
    const rec = quote.capacity.recommendedUpgrade
      ? ` Switch to ${quote.capacity.recommendedUpgrade.name}.`
      : '';
    return {
      error: `Selected ${quote.vehicleName} cannot fit ${quote.passengers} passenger(s) and ${quote.totalLuggageScore} luggage pts.${rec}`,
      status: 400
    };
  }

  if (!quote.dropPin.confirmed) {
    return {
      error: 'Please confirm your exact drop location on the map before continuing.',
      status: 400
    };
  }

  const booking = {
    id: `ARV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    userId: profile.id,
    status: 'READY_FOR_AI_POOL_MATCHING',
    passenger: {
      id: profile.id,
      fullName: profile.fullName,
      phone: profile.phone,
      kycVerified: profile.kycVerified
    },
    pnr: quote.pnr,
    flightNumber: quote.flightNumber,
    flightType: quote.flightType,
    travelDate: quote.travelDate,
    airportCode: quote.airport.code,
    terminal: quote.terminal,
    destination: quote.destination,
    dropPin: quote.dropPin,
    customAddressNote: quote.customAddressNote,
    passengers: quote.passengers,
    luggage: quote.luggage,
    totalLuggageScore: quote.totalLuggageScore,
    vehicleCategory: quote.vehicleCategory,
    vehicleName: quote.vehicleName,
    maxWaitMinutes: profile.maxWaitMinutes || 20,
    soloFallbackConsent: quote.soloFallbackConsent,
    womenOnly: quote.womenOnly,
    eta: quote.eta,
    fare: quote.fare,
    createdAt: new Date().toISOString()
  };

  store.bookings.push(booking);
  writeStore(store);

  return { status: 201, data: booking };
}

export function cancelBooking(bookingId, userId = null, isAdmin = false) {
  const store = readStore();
  const idx = store.bookings.findIndex((b) => b.id === bookingId);
  if (idx === -1) {
    return { error: `Booking ${bookingId} not found.`, status: 404 };
  }
  const target = store.bookings[idx];
  if (!isAdmin && userId && target.userId && target.userId !== userId) {
    return { error: 'Not authorized to cancel this booking.', status: 403 };
  }
  const matchingPool = (store.pools || []).find(
    (p) => p.primaryBookingId === bookingId || (p.memberBookingIds || []).includes(bookingId)
  );
  let refundSummary = { refunded: false, refundAmount: 0, cancellationFee: 0, status: 'NO_PAYMENT' };
  if (matchingPool?.payment?.status === 'PAID') {
    const totalPaid = Number(matchingPool.payment.totalPaid || 0);
    const cancellationFee = matchingPool.dispatch && matchingPool.trip?.stage !== 'PRE_LANDING' ? Math.min(99, totalPaid) : 0;
    const refundAmount = Math.max(0, totalPaid - cancellationFee);
    refundSummary = {
      refunded: refundAmount > 0,
      refundAmount,
      cancellationFee,
      status: refundAmount > 0 ? 'REFUND_INITIATED' : 'ZERO_REFUND'
    };
  }
  const [removed] = store.bookings.splice(idx, 1);
  if (Array.isArray(store.pools)) {
    store.pools = store.pools.filter(
      (p) => p.primaryBookingId !== bookingId && !(p.memberBookingIds || []).includes(bookingId)
    );
  }
  writeStore(store);
  return { status: 200, data: { cancelled: removed, refund: refundSummary } };
}

export async function cancelBookingWithRefund(bookingId, userId = null, isAdmin = false) {
  const store = readStore();
  const idx = store.bookings.findIndex((b) => b.id === bookingId);
  if (idx === -1) {
    return { error: `Booking ${bookingId} not found.`, status: 404 };
  }
  const target = store.bookings[idx];
  if (!isAdmin && userId && target.userId && target.userId !== userId) {
    return { error: 'Not authorized to cancel this booking.', status: 403 };
  }
  const matchingPool = (store.pools || []).find(
    (p) => p.primaryBookingId === bookingId || (p.memberBookingIds || []).includes(bookingId)
  );
  const refund = await processBookingCancellationRefund(target, matchingPool, store);
  const [removed] = store.bookings.splice(idx, 1);
  if (Array.isArray(store.pools)) {
    store.pools = store.pools.filter(
      (p) => p.primaryBookingId !== bookingId && !(p.memberBookingIds || []).includes(bookingId)
    );
  }
  writeStore(store);
  return { status: 200, data: { cancelled: removed, refund } };
}
