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
  sendSignupOtp: (email) =>
    request('/api/auth/signup/send-otp', { method: 'POST', body: JSON.stringify({ email }) }),
  verifySignupOtp: (email, code) =>
    request('/api/auth/signup/verify-otp', { method: 'POST', body: JSON.stringify({ email, code }) }),
  signUp: (payload) =>
    request('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
  signOut: () => request('/api/auth/signout', { method: 'POST' }),
  sendOtp: (channel = 'phone') =>
    request('/api/auth/send-otp', { method: 'POST', body: JSON.stringify({ channel }) }),
  verifyOtp: (code) =>
    request('/api/auth/verify-otp', { method: 'POST', body: JSON.stringify({ code }) }),
  forgotPassword: (identifier) =>
    request('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ identifier }) }),
  resetPassword: (payload) =>
    request('/api/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) }),
  changePassword: (payload) =>
    request('/api/auth/change-password', { method: 'POST', body: JSON.stringify(payload) }),
  listNotifications: () => request('/api/notifications'),
  getProfile: () => request('/api/profile'),
  updateProfile: (payload) =>
    request('/api/profile', { method: 'PUT', body: JSON.stringify(payload) }),
  lookupFlight: (query, date) =>
    request(`/api/flights/lookup?query=${encodeURIComponent(query)}&date=${encodeURIComponent(date || '')}`),
  searchFlights: (q, airportCode, date) =>
    request(`/api/flights/search?q=${encodeURIComponent(q || '')}&airportCode=${encodeURIComponent(airportCode || '')}&date=${encodeURIComponent(date || '')}`),
  searchDestinations: (q, airportCode) =>
    request(`/api/destinations/search?q=${encodeURIComponent(q || '')}&airportCode=${encodeURIComponent(airportCode || '')}`),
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
  verifyOtpBooking: (poolId, otp) =>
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
  listPoolMessages: (poolId) =>
    request(`/api/pools/${encodeURIComponent(poolId)}/messages`),
  postPoolMessage: (poolId, message) =>
    request(`/api/pools/${encodeURIComponent(poolId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message })
    }),
  createPaymentOrder: (poolId, paymentMethod) =>
    request('/api/payments/create-order', {
      method: 'POST',
      body: JSON.stringify({ poolId, paymentMethod })
    }),
  verifyPayment: (payload) =>
    request('/api/payments/verify', {
      method: 'POST',
      body: JSON.stringify(payload)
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
  adminReviewDriver: (userId, status, note = '') =>
    request(`/api/admin/users/${encodeURIComponent(userId)}/driver-review`, {
      method: 'POST',
      body: JSON.stringify({ status, note })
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
  // Driver Partner Portal
  getDriverQueue: () => request('/api/driver/queue'),
  updateDriverDocuments: (payload) =>
    request('/api/driver/documents', { method: 'PUT', body: JSON.stringify(payload) }),
  driverAcceptPool: (poolId) =>
    request(`/api/driver/pools/${encodeURIComponent(poolId)}/accept`, { method: 'POST', body: '{}' }),
  driverArriveBay: (poolId) =>
    request(`/api/driver/pools/${encodeURIComponent(poolId)}/arrive-bay`, { method: 'POST', body: '{}' }),
  driverBoard: (poolId, otp) =>
    request(`/api/driver/pools/${encodeURIComponent(poolId)}/board`, {
      method: 'POST',
      body: JSON.stringify({ otp })
    }),
  driverDropNext: (poolId) =>
    request(`/api/driver/pools/${encodeURIComponent(poolId)}/drop-next`, { method: 'POST', body: '{}' }),
  driverUpdateLocation: (poolId, coords) =>
    request(`/api/driver/pools/${encodeURIComponent(poolId)}/location`, {
      method: 'POST',
      body: JSON.stringify(coords)
    }),
  // Support & Complaints
  listComplaints: () => request('/api/support/complaints'),
  submitComplaint: (payload) =>
    request('/api/support/complaints', { method: 'POST', body: JSON.stringify(payload) })
};
