import crypto from 'node:crypto';
import {
  AIRPORT_ACCESS_FEE,
  AIRPORTS,
  FLIGHTS,
  KNOWN_PLACES,
  LUGGAGE_WEIGHTS,
  PNR_REGISTRY,
  VEHICLE_CATEGORIES
} from '../data/catalog.mjs';
import { readStore, writeStore } from '../data/store.mjs';
import { synthesizeCustomPlace } from './geoService.mjs';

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

  const exact = KNOWN_PLACES.find(
    (d) => d.label.toLowerCase() === label.toLowerCase()
  );
  if (exact) return exact;

  return synthesizeCustomPlace(label, airport);
}

export function lookupFlightOrPnr(rawQuery, travelDate) {
  const query = String(rawQuery || '').trim().toUpperCase();
  if (!query) {
    return { error: 'Enter a PNR number or Flight Number.', status: 400 };
  }

  const date =
    travelDate && /^\d{4}-\d{2}-\d{2}$/.test(travelDate)
      ? travelDate
      : new Date().toISOString().slice(0, 10);

  const pnrEntry = PNR_REGISTRY[query];
  if (pnrEntry) {
    const flight = FLIGHTS.find((f) => f.flightNumber === pnrEntry.flightNumber);
    const airport = AIRPORTS.find((a) => a.code === flight.airportCode);
    return {
      status: 200,
      data: {
        matchedBy: 'pnr',
        pnr: pnrEntry.pnr,
        travelDate: date,
        airportName: airport?.name || flight.airportCode,
        ...flight
      }
    };
  }

  const normalizedFlight = query.replace(/\s+/g, '-');
  const exactFlight = FLIGHTS.find(
    (f) =>
      f.flightNumber.toUpperCase() === normalizedFlight ||
      f.flightNumber.replace('-', '') === query.replace('-', '')
  );

  if (exactFlight) {
    const airport = AIRPORTS.find((a) => a.code === exactFlight.airportCode);
    return {
      status: 200,
      data: {
        matchedBy: 'flight',
        pnr: null,
        travelDate: date,
        airportName: airport?.name || exactFlight.airportCode,
        ...exactFlight
      }
    };
  }

  if (/^[A-Z0-9]{2,3}-?\d{2,4}$/.test(normalizedFlight)) {
    const formatted = normalizedFlight.includes('-')
      ? normalizedFlight
      : `${normalizedFlight.slice(0, 2)}-${normalizedFlight.slice(2)}`;
    const airport = AIRPORTS[0];
    return {
      status: 200,
      data: {
        matchedBy: 'custom_flight',
        pnr: null,
        flightNumber: formatted,
        airline: 'Scheduled Carrier',
        origin: 'Scheduled',
        airportCode: airport.code,
        terminal: 'T3',
        flightType: 'domestic',
        scheduledArrivalTime: '22:20',
        status: 'On Time',
        travelDate: date,
        airportName: airport.name
      }
    };
  }

  return {
    error: `Flight or PNR "${query}" not recognized (e.g. AI-302 or PNR8842AI).`,
    status: 404
  };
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
  // Base ₹160 + ₹34/km scaled by vehicle tier + ₹80 airport access fee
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

export function buildQuote(payload = {}) {
  const store = readStore();
  const profile = store.profile;

  const airport = AIRPORTS.find((a) => a.code === payload.airportCode) || AIRPORTS[0];
  const destination = resolveDestination(payload, airport);
  if (!destination) {
    return { error: 'Please select or enter a destination.', status: 400 };
  }

  const flightNumber = String(payload.flightNumber || '').trim().toUpperCase();
  if (!flightNumber) {
    return { error: 'Flight number or PNR is required.', status: 400 };
  }

  const scheduledArrivalTime = String(payload.scheduledArrivalTime || '22:15').trim();
  if (!/^\d{2}:\d{2}$/.test(scheduledArrivalTime)) {
    return { error: 'Valid scheduled arrival time (HH:MM) is required.', status: 400 };
  }

  const capacityCheck = evaluateLuggageAndCapacity({
    passengers: payload.passengers ?? 1,
    luggage: payload.luggage || { cabin: 1, checkin: 0, oversized: 0 },
    vehicleCategory: payload.vehicleCategory || 'sedan'
  });

  if (capacityCheck.error) {
    return capacityCheck;
  }

  const womenOnly = Boolean(payload.womenOnly);
  if (womenOnly && !profile.kycVerified) {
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

  // Road distance ~1.25x straight-line Haversine distance
  const rawKm = haversineKm(airport.lat, airport.lng, dropPin.lat, dropPin.lng) * 1.25;
  const distanceKm = Math.max(4, Math.min(85, rawKm));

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
      womenOnly,
      eta,
      fare
    }
  };
}

export function listBookings() {
  const store = readStore();
  return [...store.bookings].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function createBooking(payload = {}) {
  const store = readStore();
  if (!store.profile.kycVerified) {
    return {
      error: 'Please complete passenger KYC verification in your profile before booking.',
      status: 400
    };
  }

  const quoteResult = buildQuote(payload);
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
    status: 'READY_FOR_AI_POOL_MATCHING',
    passenger: {
      id: store.profile.id,
      fullName: store.profile.fullName,
      phone: store.profile.phone,
      kycVerified: store.profile.kycVerified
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

export function cancelBooking(bookingId) {
  const store = readStore();
  const idx = store.bookings.findIndex((b) => b.id === bookingId);
  if (idx === -1) {
    return { error: `Booking ${bookingId} not found.`, status: 404 };
  }
  const [removed] = store.bookings.splice(idx, 1);
  if (Array.isArray(store.pools)) {
    store.pools = store.pools.filter((p) => p.primaryBookingId !== bookingId);
  }
  writeStore(store);
  return { status: 200, data: { cancelled: removed } };
}
