import crypto from 'node:crypto';
import { readStore, writeStore } from '../data/store.mjs';
import { lookupFlightOrPnrAsync } from './flightService.mjs';
import { buildQuote, createBooking } from './bookingService.mjs';
import { matchBookingIntoPool } from './poolService.mjs';
import { dispatchPoolCab } from './dispatchService.mjs';

export function listCorporatePolicies() {
  const store = readStore();
  return store.corporatePolicies || [];
}

export function evaluateCorporatePolicyForEmail(corporateEmail, isNightArrival = false) {
  const email = String(corporateEmail || '').trim().toLowerCase();
  if (!email.includes('@')) return null;
  const domain = email.split('@')[1];
  const store = readStore();
  const policy = (store.corporatePolicies || []).find(
    (p) => p.domain.toLowerCase() === domain
  );
  if (!policy) return null;
  return {
    ...policy,
    nightSafetyEnforced: Boolean(policy.enforceWomenOnlyAtNight && isNightArrival)
  };
}

export function upsertCorporatePolicy(payload = {}) {
  const companyName = String(payload.companyName || '').trim();
  const domain = String(payload.domain || '').trim().toLowerCase();
  if (!companyName || !domain) {
    return { error: 'Company name and email domain are required.', status: 400 };
  }
  const store = readStore();
  const entry = {
    id: `corp-${crypto.randomBytes(2).toString('hex')}`,
    companyName,
    domain,
    minCabCategory: payload.minCabCategory || 'sedan',
    enforceWomenOnlyAtNight: payload.enforceWomenOnlyAtNight !== false,
    consolidatedBilling: payload.consolidatedBilling !== false
  };
  const idx = (store.corporatePolicies || []).findIndex((p) => p.domain === domain);
  if (idx >= 0) store.corporatePolicies[idx] = entry;
  else store.corporatePolicies.push(entry);
  writeStore(store);
  return { status: 200, data: entry };
}

export async function getAirlineTransferOffer(pnrQuery) {
  const lookup = await lookupFlightOrPnrAsync(pnrQuery || 'PNR8842AI');
  if (lookup.error) return lookup;
  const f = lookup.data;

  const defaultDestByAirport = {
    DEL: { label: 'MG Road, Gurgaon', lat: 28.4807, lng: 77.0802 },
    BOM: { label: 'Bandra Kurla Complex (BKC)', lat: 19.0652, lng: 72.8686 },
    BLR: { label: 'Indiranagar 100ft Road', lat: 12.9784, lng: 77.6408 }
  };
  const dest = defaultDestByAirport[f.airportCode] || defaultDestByAirport.DEL;

  const quote = buildQuote({
    airportCode: f.airportCode,
    terminal: f.terminal,
    flightNumber: f.flightNumber,
    flightType: f.flightType,
    scheduledArrivalTime: f.scheduledArrivalTime,
    destinationLabel: dest.label,
    areaLat: dest.lat,
    areaLng: dest.lng,
    vehicleCategory: 'sedan',
    passengers: 1,
    luggage: { cabin: 1, checkin: 1, oversized: 0 }
  });

  return {
    status: 200,
    data: {
      partner: `${f.airline} Manage Booking Add-On`,
      flight: f,
      suggestedDestination: dest,
      estimatedPooledFare: quote.data?.fare?.estimatedPool3Fare || 490,
      soloBenchmarkFare: quote.data?.fare?.soloBenchmarkFare || 1150,
      savingsPct: quote.data?.fare?.estimatedSavingsPct || 58
    }
  };
}

export async function createHotelConciergeTransfer(payload = {}) {
  const hotelName = String(payload.hotelName || 'The Oberoi Gurgaon').trim();
  const guestName = String(payload.guestName || '').trim();
  const flightQuery = String(payload.flightQuery || '').trim();
  const vehicleCategory = payload.vehicleCategory || 'sedan';

  if (!guestName || !flightQuery) {
    return { error: 'Guest name and Flight Number / PNR are required.', status: 400 };
  }

  const flightRes = await lookupFlightOrPnrAsync(flightQuery);
  if (flightRes.error) return flightRes;
  const f = flightRes.data;

  const hotelCoords = {
    'The Oberoi Gurgaon': { lat: 28.4962, lng: 77.0888, label: 'The Oberoi, Udyog Vihar, Gurgaon' },
    'Taj Palace New Delhi': { lat: 28.5949, lng: 77.1704, label: 'Taj Palace, Diplomatic Enclave, New Delhi' },
    'ITC Maurya New Delhi': { lat: 28.5968, lng: 77.1738, label: 'ITC Maurya, Chanakyapuri, New Delhi' },
    'JW Marriott Aerocity': { lat: 28.5536, lng: 77.1211, label: 'JW Marriott, Aerocity, New Delhi' }
  };
  const dest = hotelCoords[hotelName] || {
    lat: 28.485,
    lng: 77.09,
    label: hotelName
  };

  const store = readStore();
  const adminOrGuestUser = store.users.find((u) => u.role === 'passenger') || store.users[0];

  const bookingRes = createBooking(
    {
      airportCode: f.airportCode,
      terminal: f.terminal,
      flightNumber: f.flightNumber,
      flightType: f.flightType,
      scheduledArrivalTime: f.scheduledArrivalTime,
      destinationLabel: dest.label,
      areaLat: dest.lat,
      areaLng: dest.lng,
      dropPin: { lat: dest.lat, lng: dest.lng, label: dest.label, confirmed: true },
      customAddressNote: `Hotel Concierge Guest: ${guestName}`,
      passengers: 1,
      luggage: { cabin: 1, checkin: 1, oversized: 0 },
      vehicleCategory
    },
    { ...adminOrGuestUser, fullName: `${guestName} (via ${hotelName})` }
  );

  if (bookingRes.error) return bookingRes;

  const poolRes = matchBookingIntoPool(bookingRes.data.id);
  const dispatched = dispatchPoolCab(poolRes.data.id, null, true);

  const freshStore = readStore();
  const record = {
    id: `B2B-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    partnerType: 'HOTEL_CONCIERGE',
    hotelName,
    guestName,
    bookingId: bookingRes.data.id,
    poolId: poolRes.data.id,
    driverName: dispatched.data?.dispatch?.driverName || 'Assigned',
    createdAt: new Date().toISOString()
  };
  freshStore.b2bDispatches.unshift(record);
  writeStore(freshStore);

  return {
    status: 201,
    data: {
      dispatchRecord: record,
      booking: bookingRes.data,
      pool: dispatched.data || poolRes.data
    }
  };
}
