async function request(url, options = {}) {
  const res = await fetch(url, {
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
  simulateDelay: (flightNumber, delayMinutes) =>
    request('/api/pools/simulate-delay', {
      method: 'POST',
      body: JSON.stringify({ flightNumber, delayMinutes })
    })
};
