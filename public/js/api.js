async function request(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getConfig: () => request('/api/config'),
  getCatalog: () => request('/api/catalog'),
  signIn: (payload) =>
    request('/api/auth/signin', { method: 'POST', body: JSON.stringify(payload) }),
  signUp: (payload) =>
    request('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
  signOut: () => request('/api/auth/signout', { method: 'POST' }),
  getProfile: () => request('/api/profile'),
  updateProfile: (payload) =>
    request('/api/profile', { method: 'PUT', body: JSON.stringify(payload) }),
  lookupFlight: (query, date) =>
    request(`/api/flights/lookup?query=${encodeURIComponent(query)}&date=${encodeURIComponent(date || '')}`),
  searchFlights: (q, airportCode) =>
    request(`/api/flights/search?q=${encodeURIComponent(q || '')}&airportCode=${encodeURIComponent(airportCode || '')}`),
  searchDestinations: (q, airportCode) =>
    request(`/api/destinations/search?q=${encodeURIComponent(q || '')}&airportCode=${encodeURIComponent(airportCode || 'DEL')}`),
  reverseGeocode: (lat, lng, fallbackLabel) =>
    request(`/api/destinations/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&fallbackLabel=${encodeURIComponent(fallbackLabel || '')}`),
  getQuote: (payload) =>
    request('/api/bookings/quote', { method: 'POST', body: JSON.stringify(payload) }),
  listBookings: () => request('/api/bookings'),
  createBooking: (payload) =>
    request('/api/bookings', { method: 'POST', body: JSON.stringify(payload) }),
  cancelBooking: (id) =>
    request(`/api/bookings/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listPools: () => request('/api/pools'),
  matchPool: (bookingId) =>
    request('/api/pools/match', { method: 'POST', body: JSON.stringify({ bookingId }) }),
  dispatchPool: (poolId) =>
    request(`/api/pools/${encodeURIComponent(poolId)}/dispatch`, { method: 'POST', body: '{}' }),
  verifyOtp: (poolId, otp) =>
    request(`/api/pools/${encodeURIComponent(poolId)}/verify-otp`, {
      method: 'POST',
      body: JSON.stringify({ otp })
    }),
  advanceTrip: (poolId) =>
    request(`/api/pools/${encodeURIComponent(poolId)}/advance-trip`, { method: 'POST', body: '{}' }),
  shareTrip: (poolId) =>
    request(`/api/pools/${encodeURIComponent(poolId)}/share`, { method: 'POST', body: '{}' }),
  triggerSos: (poolId, note) =>
    request(`/api/pools/${encodeURIComponent(poolId)}/sos`, {
      method: 'POST',
      body: JSON.stringify({ note })
    }),
  payPool: (poolId, paymentMethod) =>
    request(`/api/pools/${encodeURIComponent(poolId)}/pay`, {
      method: 'POST',
      body: JSON.stringify({ paymentMethod })
    }),
  // Admin Operations
  getAdminOverview: () => request('/api/admin/overview'),
  adminToggleKyc: (userId, kycVerified) =>
    request(`/api/admin/users/${encodeURIComponent(userId)}/kyc`, {
      method: 'POST',
      body: JSON.stringify({ kycVerified })
    }),
  adminAddFlight: (payload) =>
    request('/api/admin/flights', { method: 'POST', body: JSON.stringify(payload) }),
  adminDelayFlight: (flightNumber, delayMinutes) =>
    request('/api/admin/flights/delay', {
      method: 'POST',
      body: JSON.stringify({ flightNumber, delayMinutes })
    }),
  adminDispatchPool: (poolId) =>
    request(`/api/admin/pools/${encodeURIComponent(poolId)}/dispatch`, { method: 'POST', body: '{}' }),
  adminResolveSos: (incidentId) =>
    request(`/api/admin/sos/${encodeURIComponent(incidentId)}/resolve`, { method: 'POST', body: '{}' }),
  adminCancelBooking: (bookingId) =>
    request(`/api/admin/bookings/${encodeURIComponent(bookingId)}`, { method: 'DELETE' }),
  adminBackfillPool: (bookingId) =>
    request(`/api/admin/bookings/${encodeURIComponent(bookingId)}/backfill`, { method: 'POST', body: '{}' }),
  // Phase 4: Driver Partner Portal
  getDriverQueue: () => request('/api/driver/queue'),
  driverArriveBay: (poolId) =>
    request(`/api/driver/pools/${encodeURIComponent(poolId)}/arrive-bay`, { method: 'POST', body: '{}' }),
  driverBoard: (poolId, otp) =>
    request(`/api/driver/pools/${encodeURIComponent(poolId)}/board`, {
      method: 'POST',
      body: JSON.stringify({ otp })
    }),
  driverDropNext: (poolId) =>
    request(`/api/driver/pools/${encodeURIComponent(poolId)}/drop-next`, { method: 'POST', body: '{}' }),
  // Phase 5: B2B Partnerships
  listPolicies: () => request('/api/b2b/policies'),
  upsertPolicy: (payload) =>
    request('/api/b2b/policies', { method: 'POST', body: JSON.stringify(payload) }),
  getAirlineOffer: (pnr) =>
    request(`/api/b2b/airline-offer?pnr=${encodeURIComponent(pnr)}`),
  createHotelDispatch: (payload) =>
    request('/api/b2b/hotel-dispatch', { method: 'POST', body: JSON.stringify(payload) })
};
