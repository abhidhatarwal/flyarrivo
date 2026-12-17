import { api } from './api.js';
import { appState } from './state.js';

const el = (id) => document.getElementById(id);

let leafletMap = null;
let leafletMarker = null;
let googleMap = null;
let googleMarker = null;
let poolMap = null;
let poolLayerGroup = null;
let poolPollTimer = null;
let searchDebounceTimer = null;
let flightSearchDebounceTimer = null;

function formatInr(amount) {
  return `₹${Number(amount).toLocaleString('en-IN')}`;
}

function getLuggageScore() {
  const { luggage } = appState.form;
  const w = appState.catalog.luggageWeights;
  return luggage.cabin * w.cabin + luggage.checkin * w.checkin + luggage.oversized * w.oversized;
}

function applyTheme(theme) {
  const mode = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', mode);
  try {
    localStorage.setItem('vayora_theme', mode);
  } catch {
    // ignore storage limits
  }
  const isDark = mode === 'dark';
  el('theme-icon-sun')?.classList.toggle('hidden', !isDark);
  el('theme-icon-moon')?.classList.toggle('hidden', isDark);
  const drawerLabel = el('drawer-theme-label');
  if (drawerLabel) {
    drawerLabel.textContent = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
  }
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  applyTheme(cur === 'dark' ? 'light' : 'dark');
}

function isSignedIn() {
  return Boolean(appState.profile?.signedIn);
}

function openDrawer() {
  el('drawer-backdrop').classList.remove('hidden');
  el('app-drawer').classList.remove('hidden');
}

function closeDrawer() {
  el('drawer-backdrop').classList.add('hidden');
  el('app-drawer').classList.add('hidden');
}

function setPage(page) {
  appState.currentPage = page;
  el('page-home').classList.toggle('hidden', page !== 'home');
  el('page-flight-status').classList.toggle('hidden', page !== 'flight-status');
  el('page-auth').classList.toggle('hidden', page !== 'auth');
  el('page-rides').classList.toggle('hidden', page !== 'rides');
  el('page-profile').classList.toggle('hidden', page !== 'profile');
  el('page-about').classList.toggle('hidden', page !== 'about');
  el('page-1').classList.toggle('hidden', page !== 1);
  el('page-2').classList.toggle('hidden', page !== 2);
  el('page-3-pool').classList.toggle('hidden', page !== 3);
  el('page-4-payment').classList.toggle('hidden', page !== 4);
  el('page-admin').classList.toggle('hidden', page !== 'admin');
  el('page-driver').classList.toggle('hidden', page !== 'driver');

  el('open-profile-btn').classList.toggle('active', page === 'profile');
  el('open-admin-btn').classList.toggle('active', page === 'admin');
  el('open-driver-btn').classList.toggle('active', page === 'driver');

  document.querySelectorAll('.bottom-nav-btn').forEach((btn) => {
    const target = btn.getAttribute('data-bnav');
    const isActive =
      (target === 'home' && page === 'home') ||
      (target === 'book' && (page === 1 || page === 2)) ||
      (target === 'rides' && (page === 'rides' || page === 3 || page === 4)) ||
      (target === 'profile' && page === 'profile');
    btn.classList.toggle('active', isActive);
  });

  closeDrawer();

  if (page === 'auth') {
    switchAuthTab('signin');
    el('signin-error').classList.add('hidden');
    el('signup-error').classList.add('hidden');
    el('auth-context-banner').classList.toggle('hidden', !appState.pendingBookingConfirm);
  }
  if (page === 3) {
    renderPoolPage();
    startPoolLivePolling();
  } else {
    stopPoolLivePolling();
  }
  if (page === 4) renderPaymentPage();
  if (page === 'profile' && isSignedIn()) loadAndRenderNotifications();
  if (page === 'admin') loadAndRenderAdmin();
  if (page === 'driver') loadAndRenderDriver();
  if (page === 'about') loadAndRenderComplaints();
}

function stopPoolLivePolling() {
  if (poolPollTimer) {
    clearInterval(poolPollTimer);
    poolPollTimer = null;
  }
}

function startPoolLivePolling() {
  stopPoolLivePolling();
  poolPollTimer = setInterval(async () => {
    if (appState.currentPage !== 3 || !appState.activePool) return;
    try {
      const poolsRes = await api.listPools();
      appState.pools = poolsRes.pools || [];
      const fresh = appState.pools.find((p) => p.id === appState.activePool.id);
      if (fresh) {
        appState.activePool = fresh;
        renderPoolPage({ skipChatReload: false });
      }
    } catch {
      // silent background poll retry
    }
  }, 8000);
}

function navigateToProtected(targetPage) {
  if (!isSignedIn()) {
    appState.postAuthTarget = targetPage;
    setPage('auth');
    return;
  }
  if (appState.profile?.role !== 'admin' && appState.profile?.profileCompleted === false && targetPage !== 'profile') {
    appState.needsProfileSetup = true;
    appState.postAuthTarget = targetPage;
    renderProfile();
    setPage('profile');
    return;
  }
  setPage(targetPage);
}

let signupEmailVerificationToken = '';
let signupVerifiedEmail = '';

function setSignupStep(step) {
  const isStep1 = step === 1;
  el('signup-step-pill-1')?.classList.toggle('active', isStep1);
  el('signup-step-pill-2')?.classList.toggle('active', !isStep1);
  el('signup-step-email')?.classList.toggle('hidden', !isStep1);
  el('signup-step-details')?.classList.toggle('hidden', isStep1);
  el('signup-error')?.classList.add('hidden');
}

function switchAuthTab(mode) {
  const isSignIn = mode === 'signin';
  el('tab-signin').classList.toggle('active', isSignIn);
  el('tab-signup').classList.toggle('active', !isSignIn);
  el('signin-form').classList.toggle('hidden', !isSignIn);
  el('signup-form').classList.toggle('hidden', isSignIn);
  el('forgot-password-panel')?.classList.add('hidden');
  if (!isSignIn) {
    setSignupStep(signupEmailVerificationToken ? 2 : 1);
  }
}

function switchMyRidesTab(tab) {
  const showRides = tab === 'rides';
  el('rides-tab-btn').classList.toggle('active', showRides);
  el('places-tab-btn').classList.toggle('active', !showRides);
  el('my-rides-panel').classList.toggle('hidden', !showRides);
  el('my-places-panel').classList.toggle('hidden', showRides);
}

function renderProfile() {
  const p = appState.profile;
  if (!p) return;

  const isAdmin = Boolean(p.signedIn && p.role === 'admin');
  const isDriver = Boolean(p.signedIn && (p.role === 'driver' || p.role === 'admin'));
  el('open-admin-btn').classList.toggle('hidden', !isAdmin);
  el('open-driver-btn').classList.toggle('hidden', !isDriver);
  el('drawer-admin-btn').classList.toggle('hidden', !isAdmin);
  el('drawer-driver-btn').classList.toggle('hidden', !isDriver);

  if (!p.signedIn) {
    el('profile-pill-label').textContent = '';
    el('drawer-avatar').textContent = 'V';
    el('drawer-user-name').textContent = 'Guest Traveler';
    el('drawer-user-sub').textContent = 'Sign in to manage rides';
    el('drawer-auth-btn').textContent = 'Sign In / Sign Up';
    if (el('hero-signin-btn')) el('hero-signin-btn').textContent = 'Sign In';
    return;
  }

  // Top-right shows profile emoji + passenger first name only (no KYC text)
  const first = (p.fullName || 'User').split(' ')[0];
  el('profile-pill-label').textContent = first;
  if (el('hero-signin-btn')) el('hero-signin-btn').textContent = 'My Account';
  el('drawer-avatar').textContent = first.charAt(0).toUpperCase();
  el('drawer-user-name').textContent = p.fullName;
  el('drawer-user-sub').textContent = p.phone || p.email;
  el('drawer-auth-btn').textContent = 'Sign Out';

  el('profile-setup-banner').classList.toggle('hidden', p.profileCompleted !== false && !appState.needsProfileSetup);
  el('profile-avatar').textContent = first.charAt(0).toUpperCase();
  el('profile-heading-name').textContent = p.fullName;
  const kycBadge = el('profile-kyc-badge');
  kycBadge.textContent = p.kycVerified ? 'Verified' : 'Pending';
  kycBadge.className = `status-pill ${p.kycVerified ? 'confirmed' : 'pending'}`;
  el('profile-method-badge').textContent = p.kycMethod || 'Pending Verification';

  el('profile-name').value = p.fullName || '';
  el('profile-phone').value = p.phone || '';
  el('profile-email').value = p.email || '';
  el('profile-gender').value = p.gender || 'prefer_not_to_say';
  el('profile-kyc').checked = Boolean(p.kycVerified);
  el('profile-sos-name').value = p.emergencyContactName || '';
  el('profile-sos-phone').value = p.emergencyContactPhone || '';
  el('profile-autoshare').checked = Boolean(p.autoShareNightTrips);
  el('profile-women-default').checked = Boolean(p.womenOnlyPreferred);
  el('profile-cab').value = p.preferredCabCategory || 'sedan';
  el('profile-wait').value = String(p.maxWaitMinutes || 20);
  el('profile-payment').value = p.preferredPaymentMethod || 'upi';
  el('profile-corp-email').value = p.corporateEmail || '';
  el('profile-solo-default').checked = Boolean(p.defaultSoloFallback);

  renderSavedPlaces();
}

function applyProfileDefaultsToBooking() {
  const p = appState.profile;
  if (!p || !p.signedIn) return;
  if (p.preferredCabCategory) {
    appState.form.vehicleCategory = p.preferredCabCategory;
  }
  appState.form.soloFallbackConsent = Boolean(p.defaultSoloFallback);
  appState.form.womenOnly = Boolean(p.womenOnlyPreferred && p.kycVerified);
  el('solo-fallback-toggle').checked = appState.form.soloFallbackConsent;
  el('women-only-toggle').checked = appState.form.womenOnly;
  renderVehicles();
}

function renderSavedPlaces() {
  const list = el('saved-places-list');
  const places = appState.profile?.savedPlaces || [];
  if (places.length === 0) {
    list.innerHTML = `<p class="subtle">No saved places yet. Add your home or office above.</p>`;
    return;
  }
  list.innerHTML = places
    .map(
      (pl) => `
      <div class="saved-place-row" data-testid="saved-place-${pl.id}">
        <span>${pl.label}</span>
        <div class="place-actions">
          <button type="button" class="btn-mini" data-use-place="${pl.address}" data-testid="use-place-${pl.id}">Book</button>
          <button type="button" class="btn-mini" data-del-place="${pl.id}" data-testid="del-place-${pl.id}">Remove</button>
        </div>
      </div>
    `
    )
    .join('');

  list.querySelectorAll('[data-use-place]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const addr = btn.getAttribute('data-use-place');
      el('destination-search').value = addr;
      appState.form.destinationLabel = addr;
      appState.form.destinationId = '';
      navigateToProtected(1);
    });
  });

  list.querySelectorAll('[data-del-place]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-del-place');
      const next = (appState.profile.savedPlaces || []).filter((x) => x.id !== id);
      const updated = await api.updateProfile({ savedPlaces: next });
      appState.profile = updated;
      renderProfile();
    });
  });
}

function renderSteppers() {
  el('val-passengers').textContent = String(appState.form.passengers);
  el('val-cabin').textContent = String(appState.form.luggage.cabin);
  el('val-checkin').textContent = String(appState.form.luggage.checkin);
  el('val-oversized').textContent = String(appState.form.luggage.oversized);
}

function renderVehicles() {
  const score = getLuggageScore();
  const pax = appState.form.passengers;
  const grid = el('vehicle-grid');

  grid.innerHTML = appState.catalog.vehicleCategories
    .map((v) => {
      const selected = appState.form.vehicleCategory === v.id;
      const fits = pax <= v.maxSeats && score <= v.maxLuggageScore;
      return `
        <button
          type="button"
          class="vehicle-pill ${selected ? 'selected' : ''} ${selected && !fits ? 'incompatible' : ''}"
          data-vehicle-id="${v.id}"
          data-testid="vehicle-card-${v.id}"
        >${v.name}</button>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-vehicle-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.form.vehicleCategory = btn.getAttribute('data-vehicle-id');
      renderVehicles();
      refreshQuote();
    });
  });
}

function renderCapacityState() {
  const q = appState.quote;
  const warningEl = el('capacity-warning');
  const nextBtn = el('next-page-btn');
  if (!q) return;

  if (!q.capacity.compatible) {
    const rec = q.capacity.recommendedUpgrade;
    warningEl.classList.remove('hidden');
    warningEl.innerHTML = `
      <span>${q.vehicleName} capacity exceeded (${q.passengers} pax, ${q.totalLuggageScore} luggage pts).</span>
      ${
        rec
          ? `<button type="button" id="upgrade-vehicle-btn" class="btn-upgrade" data-testid="upgrade-vehicle-btn">Switch to ${rec.name}</button>`
          : ''
      }
    `;
    const upBtn = el('upgrade-vehicle-btn');
    if (upBtn && rec) {
      upBtn.addEventListener('click', () => {
        appState.form.vehicleCategory = rec.id;
        renderVehicles();
        refreshQuote();
      });
    }
    nextBtn.disabled = true;
  } else {
    warningEl.classList.add('hidden');
    warningEl.innerHTML = '';
    nextBtn.disabled = false;
  }
}

function sourceLabel(source) {
  if (source === 'google_maps') return 'Google Maps';
  if (source === 'map_geocoder') return 'Map';
  if (source === 'preferred') return 'Preferred';
  return 'Area';
}

async function openDestinationSuggestions(query) {
  const menu = el('destination-results');
  if (!String(query || '').trim() || String(query).trim().length < 2) {
    menu.classList.add('hidden');
    return;
  }
  const results = await api
    .searchDestinations(query, appState.form.airportCode)
    .then((r) => r.results)
    .catch(() => []);

  if (results.length === 0) {
    menu.classList.add('hidden');
    return;
  }

  menu.innerHTML = results
    .map(
      (item, idx) => `
      <button
        type="button"
        class="autocomplete-item"
        data-idx="${idx}"
        data-testid="dest-option-${idx}"
      >
        <div>
          <strong>${item.isCustom ? `Use "${item.label}"` : item.label}</strong>
          <small style="display:block;">${item.area}</small>
        </div>
        <span class="source-badge">${sourceLabel(item.source)}</span>
      </button>
    `
    )
    .join('');

  menu.classList.remove('hidden');
  menu.querySelectorAll('.autocomplete-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const picked = results[Number(btn.getAttribute('data-idx'))];
      selectDestination(picked);
      menu.classList.add('hidden');
    });
  });
}

function selectDestination(place) {
  appState.form.destinationId = place.source === 'directory' ? place.id : '';
  appState.form.destinationLabel = place.label;
  appState.form.areaLat = place.lat;
  appState.form.areaLng = place.lng;
  appState.form.dropPin = {
    lat: place.lat,
    lng: place.lng,
    label: place.label,
    confirmed: false
  };
  el('destination-search').value = place.label;
  refreshQuote();
}

function buildPinIcon(confirmed) {
  return window.L.divIcon({
    className: 'arrivo-map-pin',
    html: `<div class="arrivo-pin-dot ${confirmed ? 'confirmed' : ''}"></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });
}

async function handlePinDrop(lat, lng) {
  const cleanLat = Number(lat.toFixed(5));
  const cleanLng = Number(lng.toFixed(5));
  appState.form.dropPin = {
    lat: cleanLat,
    lng: cleanLng,
    label: `${appState.form.destinationLabel} (Pinned)`,
    confirmed: false
  };
  renderPage2();

  const rev = await api
    .reverseGeocode(cleanLat, cleanLng, appState.form.destinationLabel)
    .catch(() => null);
  if (rev?.label && appState.form.dropPin.lat === cleanLat && appState.form.dropPin.lng === cleanLng) {
    appState.form.dropPin.label = rev.label;
  }
  await refreshQuote();
}

function createOfflineGridLayer() {
  const Grid = window.L.GridLayer.extend({
    createTile: function (coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;
      const ctx = tile.getContext('2d');
      ctx.fillStyle = '#edf2f7';
      ctx.fillRect(0, 0, size.x, size.y);
      ctx.strokeStyle = '#dde5ef';
      ctx.lineWidth = 1;
      for (let i = 0; i <= size.x; i += 64) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, size.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(size.x, i);
        ctx.stroke();
      }
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px sans-serif';
      ctx.fillText(`z${coords.z} (${coords.x},${coords.y})`, 8, 18);
      return tile;
    }
  });
  return new Grid();
}

function attachTileLayers(mapInstance) {
  createOfflineGridLayer().addTo(mapInstance);
  window.L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
    subdomains: ['0', '1', '2', '3'],
    maxZoom: 20,
    attribution: 'Map data © Google'
  }).addTo(mapInstance);
}

function ensureLeafletMap() {
  const container = el('real-map');
  const pin = appState.form.dropPin;

  if (!leafletMap && window.L) {
    leafletMap = window.L.map(container, {
      center: [pin.lat, pin.lng],
      zoom: 14,
      zoomControl: false
    });
    attachTileLayers(leafletMap);

    leafletMarker = window.L.marker([pin.lat, pin.lng], {
      draggable: true,
      icon: buildPinIcon(pin.confirmed)
    }).addTo(leafletMap);

    leafletMarker.on('dragend', () => {
      const pos = leafletMarker.getLatLng();
      handlePinDrop(pos.lat, pos.lng);
    });

    leafletMap.on('click', (e) => handlePinDrop(e.latlng.lat, e.latlng.lng));
    leafletMap.on('zoomend', () => {
      el('zoom-level-label').textContent = `${leafletMap.getZoom()}z`;
    });
  }

  if (leafletMap) {
    leafletMarker.setLatLng([pin.lat, pin.lng]);
    leafletMarker.setIcon(buildPinIcon(pin.confirmed));
    el('zoom-level-label').textContent = `${leafletMap.getZoom()}z`;
    setTimeout(() => leafletMap.invalidateSize(), 60);
  }
}

function loadGoogleMapsScript(apiKey) {
  return new Promise((resolve, reject) => {
    if (window.google?.maps) return resolve();
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}`;
    script.async = true;
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

async function ensureGoogleMap() {
  const container = el('real-map');
  const pin = appState.form.dropPin;
  if (!googleMap) {
    await loadGoogleMapsScript(appState.config.googleMapsApiKey);
    googleMap = new window.google.maps.Map(container, {
      center: { lat: pin.lat, lng: pin.lng },
      zoom: 14,
      disableDefaultUI: true
    });
    googleMarker = new window.google.maps.Marker({
      position: { lat: pin.lat, lng: pin.lng },
      map: googleMap,
      draggable: true
    });
    googleMarker.addListener('dragend', (e) => handlePinDrop(e.latLng.lat(), e.latLng.lng()));
    googleMap.addListener('click', (e) => handlePinDrop(e.latLng.lat(), e.latLng.lng()));
    googleMap.addListener('zoom_changed', () => {
      el('zoom-level-label').textContent = `${googleMap.getZoom()}z`;
    });
  }
  googleMarker.setPosition({ lat: pin.lat, lng: pin.lng });
  el('zoom-level-label').textContent = `${googleMap.getZoom()}z`;
}

async function syncRealMap(recenter = false) {
  const pin = appState.form.dropPin;
  if (appState.config.googleMapsApiKey) {
    try {
      await ensureGoogleMap();
      if (recenter && googleMap) googleMap.setCenter({ lat: pin.lat, lng: pin.lng });
      return;
    } catch {
      // fall back to Leaflet
    }
  }
  ensureLeafletMap();
  if (recenter && leafletMap) {
    leafletMap.setView([appState.form.areaLat, appState.form.areaLng], 14);
  }
}

function renderPage2() {
  const q = appState.quote;
  if (!q) return;

  const pin = appState.form.dropPin;
  const statusBadge = el('drop-status-badge');
  const confirmDropBtn = el('confirm-drop-btn');
  const confirmBookingBtn = el('confirm-booking-btn');

  el('map-area-title').textContent = q.destination.label;
  el('pin-label').textContent = pin.label || q.destination.label;
  el('pin-coords').textContent = `${pin.lat.toFixed(4)}° N, ${pin.lng.toFixed(4)}° E · ~${q.fare.effectiveDistanceKm} km`;
  el('gmaps-link').href = `https://www.google.com/maps?q=${pin.lat},${pin.lng}`;

  if (pin.confirmed) {
    statusBadge.textContent = 'Confirmed';
    statusBadge.className = 'status-pill confirmed';
    confirmDropBtn.textContent = 'Drop Location Confirmed';
    confirmDropBtn.disabled = true;
    confirmBookingBtn.disabled = false;
  } else {
    statusBadge.textContent = 'Drop Pin & Confirm';
    statusBadge.className = 'status-pill pending';
    confirmDropBtn.textContent = 'Confirm Exact Drop Location';
    confirmDropBtn.disabled = false;
    confirmBookingBtn.disabled = true;
  }

  el('fare-meta-pill').textContent = `${q.fare.effectiveDistanceKm} km · ${q.vehicleName}`;
  el('fare-solo').textContent = formatInr(q.fare.soloBenchmarkFare);
  el('fare-pool2').textContent = formatInr(q.fare.estimatedPool2Fare);
  el('fare-pool3').textContent = formatInr(q.fare.estimatedPool3Fare);
  el('fare-savings-badge').textContent = `Save ${q.fare.estimatedSavingsPct}%`;
  el('fare-max-cap').textContent = formatInr(q.fare.guaranteedMaxFare);

  syncRealMap(false);
}

const PLANE_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>`;

function applyMatchedFlight(info) {
  appState.form.flightNumber = info.flightNumber;
  appState.form.pnr = info.pnr || null;
  appState.form.airportCode = info.airportCode;
  appState.form.airportName = info.airportName || '';
  appState.form.airportCity = info.airportCity || '';
  appState.form.airportLat = Number.isFinite(Number(info.airportLat)) ? Number(info.airportLat) : null;
  appState.form.airportLng = Number.isFinite(Number(info.airportLng)) ? Number(info.airportLng) : null;
  appState.form.terminal = info.terminal || 'T3';
  appState.form.flightType = info.flightType || 'international';
  appState.form.scheduledArrivalTime = info.scheduledArrivalTime;
  appState.form.travelDate = info.travelDate || el('travel-date').value;
  appState.form.googleFlightsUrl = info.googleFlightsUrl || '';

  if (el('flight-query').value.trim() !== info.flightNumber) {
    el('flight-query').value = info.flightNumber;
  }

  const hint = el('flight-resolved-pill');
  hint.classList.remove('hidden', 'error');
  const timeText = info.scheduledDepartureTime
    ? `${info.scheduledDepartureTime} → ${info.scheduledArrivalTime}`
    : info.scheduledArrivalTime;
  hint.textContent = `${info.airline} · ${info.airportCode} ${appState.form.terminal} · ${timeText} · Live Flight Synced`;
  el('flight-results').classList.add('hidden');
  el('page1-error').classList.add('hidden');
  refreshQuote();
}

async function showFlightSuggestionsInMenu(menu, query, date, onPick, testIdPrefix = 'flight-option') {
  const clean = String(query || '').trim();
  if (clean.length < 2) {
    menu.classList.add('hidden');
    return;
  }
  const res = await api.searchFlights(clean, '', date).catch(() => ({ flights: [] }));
  const items = res.flights || [];
  if (items.length === 0) {
    menu.classList.add('hidden');
    return;
  }

  menu.innerHTML = items
    .map(
      (f, idx) => `
      <button type="button" class="autocomplete-item" data-gf-idx="${idx}" data-testid="${testIdPrefix}-${idx}">
        <div>
          <strong>${f.flightNumber} · ${f.airline}</strong>
          <small style="display:block;">${f.origin || ''} → ${f.airportCode} · Arrives ${f.scheduledArrivalTime}${f.aircraft ? ` · ${f.aircraft}` : ''}</small>
        </div>
        <span class="source-badge">Live Sync</span>
      </button>
    `
    )
    .join('');

  menu.classList.remove('hidden');
  menu.querySelectorAll('[data-gf-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const picked = items[Number(btn.getAttribute('data-gf-idx'))];
      if (picked) onPick(picked);
    });
  });
}

async function openFlightSuggestions(query) {
  return showFlightSuggestionsInMenu(
    el('flight-results'),
    query,
    el('travel-date').value,
    applyMatchedFlight,
    'flight-option'
  );
}

function renderLiveFlightStatusCard(info) {
  appState.inspectedFlight = info;
  el('status-flight-results')?.classList.add('hidden');
  el('status-flight-error')?.classList.add('hidden');

  if (el('status-flight-query').value.trim() !== info.flightNumber) {
    el('status-flight-query').value = info.flightNumber;
  }

  const delayMin = Number(info.delayMinutes || 0);
  const statusText = info.status || (delayMin > 0 ? `Delayed +${delayMin}m` : 'Scheduled');
  const isDelayed = delayMin > 0 || /delay/i.test(statusText);

  el('fs-flight-title').textContent = `${info.flightNumber} · ${info.airline || ''}`.trim();
  el('fs-airline-sub').textContent = `${info.travelDate || el('status-travel-date').value || ''} · ${info.airportCity || info.airportCode || ''}`;

  const badge = el('fs-status-badge');
  badge.textContent = statusText;
  badge.className = `status-pill ${isDelayed ? 'delayed' : 'confirmed'}`;

  el('fs-origin').textContent = info.origin || info.originCode || '--';
  el('fs-destination').textContent = info.airportName
    ? `${info.airportCode} · ${info.airportName}`
    : info.airportCode || '--';

  el('fs-dep-time').textContent = info.scheduledDepartureTime || '--';
  const depParts = [info.departureTerminal, info.departureGate ? `Gate ${info.departureGate}` : ''].filter(Boolean);
  el('fs-dep-meta').textContent = depParts.join(' · ');

  el('fs-arr-time').textContent = info.estimatedArrivalTime || info.scheduledArrivalTime || '--';
  el('fs-arr-meta').textContent =
    info.scheduledArrivalRaw && info.estimatedArrivalTime && info.scheduledArrivalRaw !== info.estimatedArrivalTime
      ? `Scheduled ${info.scheduledArrivalRaw}`
      : '';

  el('fs-terminal').textContent = info.terminal || 'T1';
  const arrExtras = [
    info.arrivalGate ? `Gate ${info.arrivalGate}` : '',
    info.baggageClaim ? `Belt ${info.baggageClaim}` : ''
  ].filter(Boolean);
  el('fs-arr-extra').textContent = arrExtras.join(' · ');

  el('fs-delay').textContent = delayMin > 0 ? `+${delayMin} min` : 'On Time (0 min)';
  el('fs-type').textContent = info.flightType
    ? `${info.flightType.charAt(0).toUpperCase()}${info.flightType.slice(1)}`
    : 'Scheduled';
  el('fs-aircraft').textContent =
    info.aircraft || (info.durationMinutes ? `${info.durationMinutes} min flight` : 'Verified Live');

  el('fs-source-badge').textContent = 'Live Flight Synced';

  el('flight-status-result').classList.remove('hidden');
}

async function performStatusFlightLookup(queryInput) {
  const errEl = el('status-flight-error');
  errEl.classList.add('hidden');
  const query = String(queryInput ?? el('status-flight-query').value).trim();
  const date = el('status-travel-date').value;
  if (!query) {
    errEl.textContent = 'Enter a flight number (e.g. EK-512) or route (e.g. DXB to DEL).';
    errEl.classList.remove('hidden');
    return false;
  }
  try {
    const info = await api.lookupFlight(query, date);
    renderLiveFlightStatusCard(info);
    return true;
  } catch (err) {
    el('flight-status-result').classList.add('hidden');
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
    return false;
  }
}

function renderPoolMap(pool) {
  if (!window.L || !pool) return;
  const matchedCatalog = appState.catalog.airports.find((a) => a.code === pool.airportCode);
  const airport =
    matchedCatalog ||
    (Number.isFinite(pool.meetupPoint?.pickupLat)
      ? {
          code: pool.airportCode,
          lat: pool.meetupPoint.pickupLat,
          lng: pool.meetupPoint.pickupLng
        }
      : null);
  if (!airport) return;

  if (!poolMap) {
    poolMap = window.L.map(el('pool-map'), {
      center: [airport.lat, airport.lng],
      zoom: 11,
      zoomControl: false
    });
    attachTileLayers(poolMap);
    poolLayerGroup = window.L.layerGroup().addTo(poolMap);
  }

  poolLayerGroup.clearLayers();

  if (appState.navigatingToPickup) {
    const mp = pool.meetupPoint;
    const startPt = [mp.userLat || airport.lat + 0.0011, mp.userLng || airport.lng - 0.0012];
    const endPt = [mp.pickupLat || airport.lat - 0.0004, mp.pickupLng || airport.lng + 0.0005];

    const youIcon = window.L.divIcon({
      className: 'arrivo-map-pin',
      html: `<div class="stop-marker-badge primary">You</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15]
    });
    const bayIcon = window.L.divIcon({
      className: 'arrivo-map-pin',
      html: `<div class="airport-marker-badge">P</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15]
    });

    window.L.marker(startPt, { icon: youIcon }).bindTooltip('Arrival Gate / Baggage').addTo(poolLayerGroup);
    window.L.marker(endPt, { icon: bayIcon }).bindTooltip(mp.bay).addTo(poolLayerGroup);
    window.L.polyline([startPt, endPt], { color: '#1e468c', weight: 5, dashArray: '6 6' }).addTo(poolLayerGroup);

    setTimeout(() => {
      poolMap.invalidateSize();
      poolMap.fitBounds([startPt, endPt], { padding: [55, 55], maxZoom: 17 });
    }, 80);
    return;
  }

  const points = [[airport.lat, airport.lng]];
  const airportIcon = window.L.divIcon({
    className: 'arrivo-map-pin',
    html: `<div class="airport-marker-badge">${PLANE_SVG}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15]
  });
  window.L.marker([airport.lat, airport.lng], { icon: airportIcon })
    .bindTooltip(`${airport.code} ${pool.terminal}`)
    .addTo(poolLayerGroup);

  for (const s of pool.stops) {
    points.push([s.dropPin.lat, s.dropPin.lng]);
    const stopIcon = window.L.divIcon({
      className: 'arrivo-map-pin',
      html: `<div class="stop-marker-badge ${s.isPrimaryUser ? 'primary' : ''}">${s.stopNumber}</div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });
    window.L.marker([s.dropPin.lat, s.dropPin.lng], { icon: stopIcon })
      .bindTooltip(`Stop ${s.stopNumber}: ${s.dropAreaLabel}`)
      .addTo(poolLayerGroup);
  }

  if (pool.dispatch?.driverLocation) {
    const loc = pool.dispatch.driverLocation;
    points.push([loc.lat, loc.lng]);
    const cabIcon = window.L.divIcon({
      className: 'arrivo-map-pin',
      html: `<div class="driver-cab-marker">CAB</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
    window.L.marker([loc.lat, loc.lng], { icon: cabIcon })
      .bindTooltip(`${pool.dispatch.driverName} · Live Cab (${loc.speedKmph || 32} km/h)`)
      .addTo(poolLayerGroup);
  }

  window.L.polyline(points, { color: '#0b214d', weight: 4, dashArray: '8 6' }).addTo(poolLayerGroup);

  setTimeout(() => {
    poolMap.invalidateSize();
    if (points.length > 1) {
      poolMap.fitBounds(points, { padding: [32, 32] });
    }
  }, 80);
}

async function loadAndRenderPoolChat(poolId) {
  const thread = el('pool-chat-messages');
  if (!thread || !poolId) return;
  try {
    const res = await api.listPoolMessages(poolId);
    const msgs = res.messages || [];
    if (msgs.length === 0) {
      thread.innerHTML = `<div class="subtle">No messages yet. Coordinate pickup bay or luggage timing here securely.</div>`;
      return;
    }
    thread.innerHTML = msgs
      .map(
        (m) => `
      <div class="chat-bubble ${m.senderRole === 'driver' ? 'driver' : ''}" data-testid="chat-msg-${m.id}">
        <div class="chat-meta">${m.senderLabel}</div>
        <div>${m.message}</div>
      </div>`
      )
      .join('');
    thread.scrollTop = thread.scrollHeight;
  } catch {
    thread.innerHTML = `<div class="subtle">Sign in to coordinate with co-passengers and driver.</div>`;
  }
}

function renderPoolPage(opts = {}) {
  const pool = appState.activePool || appState.pools[0] || null;
  const emptyEl = el('pool-empty-state');
  const workspaceEl = el('pool-workspace');

  if (!pool) {
    emptyEl.classList.remove('hidden');
    workspaceEl.classList.add('hidden');
    return;
  }

  appState.activePool = pool;
  emptyEl.classList.add('hidden');
  workspaceEl.classList.remove('hidden');

  try {
    localStorage.setItem(`vayora_pass_${pool.id}`, JSON.stringify(pool));
  } catch {
    // ignore
  }

  el('pool-id-badge').textContent = pool.id;
  const isMatched = pool.status === 'POOL_MATCHED';
  const isWaiting = pool.status === 'WAITING_FOR_POOL';
  el('pool-status-pill').textContent = isMatched
    ? `Pool Matched · ${pool.stops.length} Riders`
    : isWaiting
      ? 'Open Pool · Waiting for Co-Passengers'
      : 'Solo Fallback Protected';
  el('pool-night-pill').classList.toggle('hidden', !pool.isNightArrival);
  el('pool-women-pill').classList.toggle('hidden', !pool.womenOnly);

  el('pool-headline').textContent = isMatched
    ? `${pool.vehicleName} Pool Arranged (${pool.airportCode} ${pool.terminal})`
    : `${pool.vehicleName} Reserved (${pool.airportCode} ${pool.terminal})`;

  el('pool-tiers-row').innerHTML =
    pool.priorityTiersMatched.length > 0
      ? pool.priorityTiersMatched
          .map((t) => `<span class="tier-chip">Tier ${t.tier}: ${t.label}</span>`)
          .join('')
      : `<span class="tier-chip">Waiting for matching co-passenger bookings on ${pool.airportCode}</span>`;

  el('pool-seats-stat').textContent = `${pool.seatsUsed}/${pool.maxSeats}`;
  el('pool-luggage-stat').textContent = `${pool.luggageUsed}/${pool.maxLuggageScore}`;
  el('pool-detour-stat').textContent = `+${pool.maxDetourPct}%`;

  const navBtn = el('navigate-pickup-btn');
  if (appState.navigatingToPickup) {
    el('pool-map-title').textContent = `Walking to ${pool.meetupPoint.bay}`;
    el('pool-route-sub').textContent = pool.meetupPoint.walkGuide;
    el('pool-route-km').textContent = `${pool.meetupPoint.walkMeters || 220} m · ${pool.meetupPoint.walkMinutes || 3} min`;
    navBtn.textContent = 'Show Shared Ride Route';
  } else {
    el('pool-map-title').textContent = 'Your Shared Ride Route';
    el('pool-route-sub').textContent = `${pool.airportCode} ${pool.terminal} → ${pool.stops
      .map((s) => s.dropAreaLabel)
      .join(' → ')}`;
    el('pool-route-km').textContent = `${pool.totalRouteKm} km`;
    navBtn.textContent = 'Navigate to Pickup Point';
  }

  el('pool-stops-list').innerHTML = pool.stops
    .map(
      (s) => `
      <div class="stop-card ${s.isPrimaryUser ? 'you' : ''}" data-testid="pool-stop-${s.stopNumber}">
        <div class="stop-left">
          <div class="stop-num">${s.stopNumber}</div>
          <div>
            <div class="stop-name">
              ${s.displayName} ${s.isPrimaryUser ? '(You)' : ''}
              <span class="flight-status-pill" data-testid="stop-flight-status-${s.stopNumber}">${s.flightNumber} · ${s.flightStatus || 'On Time'}</span>
            </div>
            <div class="stop-meta">
              Ready ${s.curbsideReadyTime} → ${s.dropAreaLabel} · ${s.passengers} pax
            </div>
          </div>
        </div>
        <div class="stop-right">
          <div class="stop-fare">${formatInr(s.fareShare)}</div>
          <div class="stop-meta">+${s.detourPct}% detour</div>
        </div>
      </div>
    `
    )
    .join('');

  el('pickup-minutes-left').textContent = `${pool.minutesUntilPickup ?? 30} min left`;
  el('pool-ready-time').textContent = `Pickup at ${pool.poolCurbsideReadyTime}`;
  el('pool-meetup-bay').textContent = pool.meetupPoint.bay;
  el('pool-meetup-zone').textContent = pool.meetupPoint.zone;
  el('pool-meetup-walk').textContent = pool.meetupPoint.walkGuide;

  const d = pool.dispatch;
  const t = pool.trip || { stage: 'PRE_LANDING', otpVerified: false };
  const stagePill = el('trip-stage-pill');
  stagePill.textContent = t.stage.replace(/_/g, ' ');
  stagePill.className = `status-pill ${t.stage === 'COMPLETED' || t.stage === 'IN_TRIP' ? 'confirmed' : 'pending'}`;

  if (d) {
    el('driver-name').textContent = d.driverName;
    el('driver-rating').textContent = String(d.driverRating);
    el('driver-vehicle').textContent = `${d.vehicleModel} · ${d.tripsCompleted} trips`;
    el('driver-plate').textContent = `${d.licensePlate} · ${d.phoneMasked}${d.driverLocation ? ` · Live GPS updated` : ''}`;
    el('boarding-otp-display').textContent = d.boardingOtp;
  } else {
    el('driver-name').textContent = 'Awaiting Online Driver';
    el('driver-rating').textContent = '5.0';
    el('driver-vehicle').textContent = 'Open pickup request broadcast to Drivers';
    el('driver-plate').textContent = 'PIN appears when a Driver accepts';
    el('boarding-otp-display').textContent = '----';
  }

  const tripBar = el('live-trip-bar');
  tripBar.classList.toggle('hidden', !t.otpVerified);
  if (t.otpVerified) {
    const curIdx = t.currentStopIndex || 1;
    const stopInfo = pool.stops[Math.min(pool.stops.length - 1, curIdx - 1)];
    el('live-trip-label').textContent =
      t.stage === 'COMPLETED'
        ? 'Trip Completed Safely'
        : `En Route Stop ${curIdx}/${pool.stops.length}: ${stopInfo?.dropAreaLabel}`;
  }

  const shareBox = el('share-link-box');
  if (t.shareUrl) {
    shareBox.classList.remove('hidden');
    shareBox.textContent = `Live tracking link shared: ${t.shareUrl}`;
  } else {
    shareBox.classList.add('hidden');
  }

  const youStop = pool.stops.find((s) => s.isPrimaryUser) || pool.stops[0];
  const booking = appState.bookings.find((b) => b.id === pool.primaryBookingId);
  const pooledShare = youStop?.fareShare || 450;
  const platformFee = 25;
  const gst = Math.round((pooledShare + platformFee) * 0.05);
  const totalPayable = pooledShare + platformFee + gst;
  const soloBench = booking?.fare?.soloBenchmarkFare || totalPayable;
  const savedAmt = Math.max(0, soloBench - totalPayable);

  const pay = pool.payment || { status: 'UNPAID' };
  const poolPayPill = el('pool-pay-status-pill');
  poolPayPill.textContent = pay.status;
  poolPayPill.className = `status-pill ${pay.status === 'PAID' ? 'confirmed' : 'pending'}`;
  el('pool-pay-amount').textContent =
    pay.status === 'PAID'
      ? `Paid ${formatInr(pay.totalPaid)} · Receipt ${pay.receiptId}`
      : `Total payable ${formatInr(totalPayable)} · Saved ${formatInr(savedAmt)}`;
  el('go-to-payment-btn').textContent =
    pay.status === 'PAID' ? 'View Payment & Receipt' : `Proceed to Payment (${formatInr(totalPayable)})`;

  renderPoolMap(pool);
  if (!opts.skipChatReload) {
    loadAndRenderPoolChat(pool.id);
  }
}

function renderPaymentPage() {
  const pool = appState.activePool || appState.pools[0] || null;
  if (!pool) {
    setPage(3);
    return;
  }

  appState.activePool = pool;
  const youStop = pool.stops.find((s) => s.isPrimaryUser) || pool.stops[0];
  const booking = appState.bookings.find((b) => b.id === pool.primaryBookingId);
  const pooledShare = youStop?.fareShare || 450;
  const platformFee = 25;
  const gst = Math.round((pooledShare + platformFee) * 0.05);
  const totalPayable = pooledShare + platformFee + gst;
  const soloBench = booking?.fare?.soloBenchmarkFare || totalPayable;
  const savedAmt = Math.max(0, soloBench - totalPayable);

  el('pay-pool-id').textContent = pool.id;
  el('pay-route-summary').textContent = `${pool.airportCode} ${pool.terminal} → ${youStop?.dropAreaLabel || 'Drop Location'} · ${pool.stops.length} Rider(s)`;

  const pay = pool.payment || { status: 'UNPAID' };
  const payPill = el('payment-status-pill');
  payPill.textContent = pay.status;
  payPill.className = `status-pill ${pay.status === 'PAID' ? 'confirmed' : 'pending'}`;

  el('payment-breakdown').innerHTML = `
    <div class="fare-line"><span>Route-Weighted Share</span><strong>${formatInr(pooledShare)}</strong></div>
    <div class="fare-line"><span>Platform Fee</span><span>${formatInr(platformFee)}</span></div>
    <div class="fare-line"><span>GST (5%)</span><span>${formatInr(gst)}</span></div>
    <div class="fare-line cap">
      <span>Total Payable <span class="save-badge">Saved ${formatInr(savedAmt)}</span></span>
      <strong>${formatInr(totalPayable)}</strong>
    </div>
  `;

  if (appState.profile?.preferredPaymentMethod) {
    el('pay-method-select').value = appState.profile.preferredPaymentMethod;
  }

  const payBtn = el('pay-btn');
  const methodField = el('pay-method-select').closest('label');
  const receiptBox = el('receipt-box');
  if (pay.status === 'PAID') {
    payBtn.classList.add('hidden');
    if (methodField) methodField.classList.add('hidden');
    receiptBox.classList.remove('hidden');
    receiptBox.innerHTML = `
      <strong>Receipt ${pay.receiptId}</strong> · Paid ${formatInr(pay.totalPaid)} via ${String(pay.method).toUpperCase()}<br />
      <span class="subtle">Total saved vs solo cab: ${formatInr(pay.savings ?? savedAmt)}</span>
    `;
  } else {
    payBtn.classList.remove('hidden');
    if (methodField) methodField.classList.remove('hidden');
    payBtn.textContent = `Pay ${formatInr(totalPayable)} & Get Receipt`;
    receiptBox.classList.add('hidden');
  }
}

/* ---------- Admin Operations Console (No B2B tab) ---------- */
async function loadAndRenderAdmin() {
  try {
    appState.adminData = await api.getAdminOverview();
    renderAdminConsole();
  } catch (err) {
    el('admin-panel-pools').innerHTML = `<div class="alert-error">${err.message}</div>`;
  }
}

function renderAdminConsole() {
  const data = appState.adminData;
  if (!data) return;

  const m = data.metrics;
  el('admin-metrics-grid').innerHTML = `
    <div class="admin-metric-card"><small>Users</small><strong data-testid="admin-kpi-users">${m.totalUsers}</strong></div>
    <div class="admin-metric-card"><small>Bookings</small><strong data-testid="admin-kpi-bookings">${m.totalBookings}</strong></div>
    <div class="admin-metric-card"><small>Pools (${m.poolMatchRatePct}%)</small><strong data-testid="admin-kpi-pools">${m.totalPools}</strong></div>
    <div class="admin-metric-card"><small>Occupancy</small><strong data-testid="admin-kpi-occupancy">${m.avgOccupancy} pax</strong></div>
    <div class="admin-metric-card"><small>Active SOS</small><strong style="color:${m.activeSosCount > 0 ? '#9f1239' : 'var(--sapphire)'}">${m.activeSosCount}</strong></div>
    <div class="admin-metric-card"><small>Revenue</small><strong>${formatInr(m.totalRevenue)}</strong></div>
  `;

  const integ = data.integrations || {};
  const strip = el('admin-integrations-strip');
  if (strip) {
    strip.innerHTML = `
      <div class="card-header-tight" style="margin-bottom:6px;">
        <strong style="font-size:0.82rem;">Production Integrations</strong>
        <span class="meta-pill">${integ.storage || 'local'}</span>
      </div>
      <div class="int-chips-row">
        <span class="int-chip ${integ.storage === 'supabase-postgres' ? 'live' : ''}">DB: ${integ.storage === 'supabase-postgres' ? 'Supabase' : integ.storage || 'File'}</span>
        <span class="int-chip ${integ.payment?.configured ? 'live' : ''}">Pay: ${integ.payment?.provider || 'checkout'}</span>
        <span class="int-chip ${integ.notifications?.smsConfigured ? 'live' : ''}">SMS: ${integ.notifications?.smsProvider || 'log'}</span>
        <span class="int-chip ${integ.notifications?.emailConfigured ? 'live' : ''}">Email: ${integ.notifications?.emailProvider || 'log'}</span>
        <span class="int-chip ${integ.aviationStackConfigured ? 'live' : ''}">Flights: ${integ.aviationStackConfigured ? 'API+Sync' : 'Sync'}</span>
      </div>
    `;
  }

  document.querySelectorAll('.admin-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.getAttribute('data-admin-tab') === appState.adminTab);
  });

  el('admin-panel-pools').classList.toggle('hidden', appState.adminTab !== 'pools');
  el('admin-panel-flights').classList.toggle('hidden', appState.adminTab !== 'flights');
  el('admin-panel-users').classList.toggle('hidden', appState.adminTab !== 'users');
  el('admin-panel-sos').classList.toggle('hidden', appState.adminTab !== 'sos');

  const poolsPanel = el('admin-panel-pools');
  poolsPanel.innerHTML = `
    <h2 class="section-title" style="margin-bottom:10px;">Active Pools &amp; Bookings</h2>
    ${
      data.bookings.length === 0
        ? '<p class="subtle">No passenger bookings yet.</p>'
        : `<div class="table-scroll"><table class="admin-table">
            <thead><tr><th>Booking</th><th>Passenger</th><th>Flight</th><th>Destination</th><th>Pool / Driver</th><th>Actions</th></tr></thead>
            <tbody>
              ${data.bookings
                .map((b) => {
                  const pool = data.pools.find((p) => p.primaryBookingId === b.id);
                  return `
                  <tr>
                    <td><strong>${b.id}</strong><br/><span class="subtle">${b.status}</span></td>
                    <td>${b.passenger?.fullName}</td>
                    <td>${b.flightNumber} (${b.airportCode})</td>
                    <td>${b.dropPin?.label || b.destination?.label}</td>
                    <td>${pool ? `${pool.id} · ${pool.dispatch?.driverName || 'Unassigned'}` : 'Pending'}</td>
                    <td class="place-actions">
                      <button type="button" class="btn-mini" data-admin-backfill="${b.id}">Backfill</button>
                      <button type="button" class="btn-cancel" data-admin-cancel="${b.id}">Cancel</button>
                    </td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table></div>`
    }
  `;
  poolsPanel.querySelectorAll('[data-admin-backfill]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.adminBackfillPool(btn.getAttribute('data-admin-backfill'));
      await loadAndRenderAdmin();
    });
  });
  poolsPanel.querySelectorAll('[data-admin-cancel]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.adminCancelBooking(btn.getAttribute('data-admin-cancel'));
      await loadAndRenderAdmin();
    });
  });

  const flightsPanel = el('admin-panel-flights');
  flightsPanel.innerHTML = `
    <h2 class="section-title" style="margin-bottom:10px;">Flights Database (${data.flights.length} Scheduled Flights)</h2>
    <form id="admin-add-flight-form" class="admin-inline-form">
      <input id="af-num" type="text" class="input-control" placeholder="Flight # (e.g. AI-999)" required data-testid="af-num" />
      <input id="af-airline" type="text" class="input-control" placeholder="Airline" required data-testid="af-airline" />
      <input id="af-origin" type="text" class="input-control" placeholder="Origin (e.g. LHR)" required data-testid="af-origin" />
      <select id="af-airport" class="input-control" data-testid="af-airport">
        <option value="DEL">DEL</option><option value="BOM">BOM</option><option value="BLR">BLR</option><option value="HYD">HYD</option>
      </select>
      <input id="af-time" type="text" class="input-control" placeholder="ETA 22:45" value="22:45" required data-testid="af-time" />
      <button type="submit" class="btn btn-gold" data-testid="af-submit">Add Flight</button>
    </form>
    <div class="table-scroll"><table class="admin-table">
      <thead><tr><th>Flight</th><th>Airline</th><th>Origin</th><th>Arrival</th><th>Status</th><th>Delay</th></tr></thead>
      <tbody>
        ${data.flights
          .slice(0, 15)
          .map(
            (f) => `
          <tr>
            <td><strong>${f.flightNumber}</strong></td>
            <td>${f.airline}</td>
            <td>${f.origin}</td>
            <td>${f.airportCode} ${f.terminal} · ${f.scheduledArrivalTime}</td>
            <td>${f.status}</td>
            <td>
              <button type="button" class="btn-mini" data-delay-flight="${f.flightNumber}" data-delay-min="30">+30m</button>
              <button type="button" class="btn-mini" data-delay-flight="${f.flightNumber}" data-delay-min="0">On Time</button>
            </td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table></div>
  `;
  el('admin-add-flight-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api.adminAddFlight({
      flightNumber: el('af-num').value,
      airline: el('af-airline').value,
      origin: el('af-origin').value,
      airportCode: el('af-airport').value,
      scheduledArrivalTime: el('af-time').value
    });
    await loadAndRenderAdmin();
  });
  flightsPanel.querySelectorAll('[data-delay-flight]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.adminDelayFlight(
        btn.getAttribute('data-delay-flight'),
        Number(btn.getAttribute('data-delay-min'))
      );
      await loadAndRenderAdmin();
    });
  });

  const usersPanel = el('admin-panel-users');
  usersPanel.innerHTML = `
    <h2 class="section-title" style="margin-bottom:10px;">Registered Users &amp; Driver Approvals</h2>
    <div class="table-scroll"><table class="admin-table">
      <thead><tr><th>Name</th><th>Email / Phone</th><th>Role / Docs</th><th>Verified</th><th>Action</th></tr></thead>
      <tbody>
        ${data.users
          .map(
            (u) => `
          <tr>
            <td><strong>${u.fullName}</strong></td>
            <td>${u.email} · ${u.phone}</td>
            <td>${u.role}${u.driverDocuments?.dlNumber ? `<br/><span class="subtle">DL: ${u.driverDocuments.dlNumber} · RC: ${u.driverDocuments.rcNumber || '-'}</span>` : ''}</td>
            <td>${u.kycVerified ? 'Verified' : 'Pending'}${u.role === 'driver' ? `<br/><span class="subtle">${u.verificationStatus || 'APPROVED'}</span>` : ''}</td>
            <td class="place-actions">
              <button type="button" class="btn-mini" data-kyc-user="${u.id}" data-kyc-next="${!u.kycVerified}">
                ${u.kycVerified ? 'Revoke' : 'Verify'}
              </button>
              ${
                u.role === 'driver'
                  ? `<button type="button" class="btn-mini" data-drv-review="${u.id}" data-drv-status="APPROVED" data-testid="admin-approve-driver-${u.id}">Approve</button>
                     <button type="button" class="btn-cancel" data-drv-review="${u.id}" data-drv-status="REJECTED">Reject</button>`
                  : ''
              }
            </td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table></div>
  `;
  usersPanel.querySelectorAll('[data-kyc-user]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.adminToggleKyc(
        btn.getAttribute('data-kyc-user'),
        btn.getAttribute('data-kyc-next') === 'true'
      );
      await loadAndRenderAdmin();
    });
  });
  usersPanel.querySelectorAll('[data-drv-review]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.adminReviewDriver(
        btn.getAttribute('data-drv-review'),
        btn.getAttribute('data-drv-status')
      );
      await loadAndRenderAdmin();
    });
  });

  const sosPanel = el('admin-panel-sos');
  sosPanel.innerHTML = `
    <h2 class="section-title" style="margin-bottom:10px;">Safety &amp; SOS Incidents</h2>
    ${
      data.sosIncidents.length === 0
        ? '<p class="subtle">No SOS alerts triggered.</p>'
        : `<div class="table-scroll"><table class="admin-table">
            <thead><tr><th>ID</th><th>Passenger</th><th>Pool / Cab</th><th>Emergency Contact</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${data.sosIncidents
                .map(
                  (s) => `
                <tr>
                  <td><strong>${s.id}</strong></td>
                  <td>${s.passengerName}</td>
                  <td>${s.poolId} · ${s.driverName} (${s.licensePlate})</td>
                  <td>${s.emergencyContact}</td>
                  <td>${s.status}</td>
                  <td>
                    ${
                      s.status === 'ACTIVE'
                        ? `<button type="button" class="btn-mini" data-resolve-sos="${s.id}" data-testid="resolve-sos-${s.id}">Resolve</button>`
                        : 'Resolved'
                    }
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table></div>`
    }
  `;
  sosPanel.querySelectorAll('[data-resolve-sos]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.adminResolveSos(btn.getAttribute('data-resolve-sos'));
      await loadAndRenderAdmin();
    });
  });
}

/* ---------- Driver Partner Portal (Driver-Only OTP Verification) ---------- */
async function loadAndRenderDriver() {
  try {
    appState.driverData = await api.getDriverQueue();
    renderDriverPortal();
  } catch (err) {
    el('driver-queue-list').innerHTML = `<div class="alert-error">${err.message}</div>`;
  }
}

function renderDriverPortal() {
  const data = appState.driverData;
  if (!data) return;

  el('driver-portal-heading').textContent = `Pickup Queue · ${data.driver.name}`;
  const approvalPill = el('driver-approval-pill');
  if (approvalPill) {
    const vStatus = data.driver.verificationStatus || 'APPROVED';
    approvalPill.textContent = vStatus.replace(/_/g, ' ');
    approvalPill.className = `status-pill ${vStatus === 'APPROVED' ? 'confirmed' : vStatus === 'REJECTED' ? 'delayed' : 'pending'}`;
  }
  if (data.driver.driverDocuments) {
    if (el('drv-dl-input')) el('drv-dl-input').value = data.driver.driverDocuments.dlNumber || '';
    if (el('drv-rc-input')) el('drv-rc-input').value = data.driver.driverDocuments.rcNumber || '';
    if (el('drv-ins-input')) el('drv-ins-input').value = data.driver.driverDocuments.insurancePolicy || '';
    if (el('drv-permit-input')) el('drv-permit-input').value = data.driver.driverDocuments.commercialPermit || '';
  }

  const list = el('driver-queue-list');
  const pools = data.assignedPools || [];
  if (pools.length === 0) {
    list.innerHTML = `<div class="card"><p class="subtle">No active airport pickups scheduled right now.</p></div>`;
    return;
  }

  list.innerHTML = pools
    .map((p) => {
      const stage = p.trip?.stage || 'DRIVER_ASSIGNED';
      const otpVerified = Boolean(p.trip?.otpVerified);
      const arrivedAtBay = Boolean(p.dispatch?.arrivedAtBay);
      const curIdx = p.trip?.currentStopIndex || 1;
      const delayNotes = p.stops
        .filter((s) => s.delayMinutes > 0)
        .map((s) => `${s.flightNumber} +${s.delayMinutes}m`);
      const gpsLoc = p.dispatch?.driverLocation;

      return `
        <div class="card driver-pool-card" data-testid="driver-pool-${p.id}">
          <div class="card-header-tight">
            <div>
              <strong>${p.id}</strong> · ${p.airportCode} ${p.terminal} (${p.meetupPoint.bay})
              <div class="subtle">Ready ${p.poolCurbsideReadyTime} · ${p.seatsUsed}/${p.maxSeats} seats · ${p.luggageUsed} luggage pts</div>
            </div>
            <span class="status-pill ${stage === 'COMPLETED' || stage === 'IN_TRIP' ? 'confirmed' : 'pending'}" data-testid="driver-stage-${p.id}">${stage.replace(/_/g, ' ')}</span>
          </div>

          ${
            delayNotes.length > 0
              ? `<div class="alert-warning">Live Flight Delay Alert: ${delayNotes.join(', ')}</div>`
              : ''
          }
          ${
            gpsLoc
              ? `<div class="subtle" data-testid="driver-gps-badge-${p.id}">Live GPS shared: ${gpsLoc.lat}, ${gpsLoc.lng}</div>`
              : ''
          }

          <div class="stops-list">
            ${p.stops
              .map(
                (s) => `
              <div class="stop-card ${otpVerified && s.stopNumber < curIdx ? 'you' : ''}">
                <div>
                  <strong>Stop ${s.stopNumber}: ${s.displayName}</strong> (${s.flightNumber} · ${s.flightStatus})
                  <div class="subtle">${s.dropAreaLabel} · ${s.passengers} pax</div>
                </div>
                <span class="meta-pill">${formatInr(s.fareShare)}</span>
              </div>`
              )
              .join('')}
          </div>

          <div class="driver-actions-row">
            ${
              !p.dispatch
                ? `<button type="button" class="btn btn-gold" data-drv-accept="${p.id}" data-testid="drv-accept-${p.id}">Accept Ride &amp; Dispatch</button>`
                : `
                  ${
                    !arrivedAtBay
                      ? `<button type="button" class="btn btn-navy" data-drv-bay="${p.id}" data-testid="drv-bay-${p.id}">Arrive at ${p.meetupPoint.bay}</button>`
                      : `<span class="status-pill confirmed">At Pickup Bay</span>`
                  }
                  <button type="button" class="btn btn-navy-outline sm" data-drv-gps="${p.id}" data-testid="drv-gps-${p.id}">Share Live GPS</button>
                  ${
                    !otpVerified
                      ? `<input type="text" class="input-control" style="max-width:140px;" placeholder="OTP (${p.dispatch?.boardingOtp || '----'})" data-drv-otp-input="${p.id}" data-testid="drv-otp-input-${p.id}" />
                         <button type="button" class="btn btn-gold" data-drv-board="${p.id}" data-testid="drv-board-${p.id}">Verify OTP &amp; Board</button>`
                      : stage !== 'COMPLETED'
                      ? `<button type="button" class="btn btn-gold" data-drv-drop="${p.id}" data-testid="drv-drop-${p.id}">Complete Next Drop</button>`
                      : `<span class="status-pill confirmed">All Stops Completed</span>`
                  }
                `
            }
          </div>
        </div>
      `;
    })
    .join('');

  list.querySelectorAll('[data-drv-accept]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api.driverAcceptPool(btn.getAttribute('data-drv-accept'));
        await loadAndRenderDriver();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  list.querySelectorAll('[data-drv-bay]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.driverArriveBay(btn.getAttribute('data-drv-bay'));
      await loadAndRenderDriver();
    });
  });

  list.querySelectorAll('[data-drv-gps]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const poolId = btn.getAttribute('data-drv-gps');
      const pool = pools.find((x) => x.id === poolId);
      const fallbackLat = pool?.meetupPoint?.pickupLat || 28.5562;
      const fallbackLng = pool?.meetupPoint?.pickupLng || 77.1000;
      const sendCoords = async (lat, lng) => {
        await api.driverUpdateLocation(poolId, { lat, lng, speedKmph: 34 });
        await loadAndRenderDriver();
      };
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => sendCoords(pos.coords.latitude, pos.coords.longitude),
          () => sendCoords(fallbackLat, fallbackLng),
          { timeout: 2500 }
        );
      } else {
        await sendCoords(fallbackLat, fallbackLng);
      }
    });
  });

  list.querySelectorAll('[data-drv-board]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const poolId = btn.getAttribute('data-drv-board');
      const otpVal = list.querySelector(`[data-drv-otp-input="${poolId}"]`)?.value || '';
      await api.driverBoard(poolId, otpVal);
      await loadAndRenderDriver();
    });
  });

  list.querySelectorAll('[data-drv-drop]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.driverDropNext(btn.getAttribute('data-drv-drop'));
      await loadAndRenderDriver();
    });
  });
}

/* ---------- About Us, Legal SLAs, Notifications & Complaints ---------- */
const LEGAL_POLICIES = {
  sla: `<strong>Cancellation &amp; Refund SLA:</strong> Full refund (0 fee) on cancellations before cab dispatch. Post-dispatch cancellations incur up to ₹99 convenience fee, with remaining balance refunded to original payment method within 3–5 business days.<br /><br /><strong>Airport Pickup Wait SLA:</strong> Live flight sync shifts your cab ready window automatically if delayed. Assigned drivers wait up to 30 minutes free past deplaning + baggage buffer.`,
  terms: `<strong>Vayora Link Terms of Service:</strong> Passengers must hold valid flight details and adhere to seat/luggage capacity guidelines. Women-Only pools are strictly enforced for verified female passengers. Misuse of SOS, abusive conduct, or deliberate no-shows may result in account suspension.`,
  privacy: `<strong>Vayora Link Privacy Policy:</strong> Phone numbers and full last names are masked across shared pools and driver queues. Trip share links reveal route stops and cab location only to authorized holders. Account credentials and emergency contacts are encrypted at rest in Supabase Postgres.`
};

async function loadAndRenderNotifications() {
  const list = el('profile-notifications-list');
  if (!list) return;
  try {
    const res = await api.listNotifications();
    const items = res.notifications || [];
    if (items.length === 0) {
      list.innerHTML = `<p class="subtle">No alerts yet.</p>`;
      return;
    }
    list.innerHTML = items
      .slice(0, 8)
      .map(
        (n) => `
      <div class="booking-item" data-testid="notification-item-${n.id}">
        <div>
          <strong>${n.subject}</strong>
          <div class="subtle">${n.message}</div>
          <div class="subtle">${n.channel.toUpperCase()} · ${n.provider}</div>
        </div>
      </div>`
      )
      .join('');
  } catch {
    list.innerHTML = `<p class="subtle">Alerts appear here after trips or verification.</p>`;
  }
}

async function loadAndRenderComplaints() {
  const res = await api.listComplaints().catch(() => ({ complaints: [] }));
  const list = el('complaints-list');
  const items = res.complaints || [];
  if (items.length === 0) {
    list.innerHTML = '';
    return;
  }
  list.innerHTML = items
    .map(
      (c) => `
      <div class="booking-item" data-testid="complaint-item-${c.id}">
        <div>
          <strong>${c.id}</strong> · ${c.subject}
          <div class="subtle">${c.category}${c.bookingRef ? ` · ${c.bookingRef}` : ''} · ${c.status}</div>
        </div>
      </div>
    `
    )
    .join('');
}

/* ---------- My Rides (No AI Pool label) ---------- */
function renderBookings() {
  el('rides-page-count').textContent = String(appState.bookings.length);
  const container = el('bookings-list');

  if (appState.bookings.length === 0) {
    container.innerHTML = `<p class="subtle">No rides yet. Tap Book Ride to arrange your airport cab.</p>`;
    return;
  }

  container.innerHTML = appState.bookings
    .map(
      (b) => `
      <div class="booking-item" data-testid="booking-item-${b.id}">
        <div>
          <strong>${b.id}</strong> · ${b.flightNumber} → ${b.dropPin?.label || b.destination.label}
          <div class="subtle">${b.vehicleName} · ${b.status}${b.womenOnly ? ' · Women-Only' : ''}</div>
        </div>
        <div class="place-actions">
          <button type="button" class="btn-mini" data-view-ride="${b.id}" data-testid="view-ride-${b.id}">Track</button>
          <button type="button" class="btn-cancel" data-cancel-id="${b.id}" data-testid="cancel-booking-${b.id}">Cancel</button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-view-ride]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const bookingId = btn.getAttribute('data-view-ride');
      const existing = appState.pools.find((p) => p.primaryBookingId === bookingId);
      appState.activePool = existing || (await api.matchPool(bookingId));
      appState.navigatingToPickup = false;
      const poolsRes = await api.listPools();
      appState.pools = poolsRes.pools;
      setPage(3);
    });
  });

  container.querySelectorAll('[data-cancel-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.cancelBooking(btn.getAttribute('data-cancel-id'));
      const [bRes, pRes] = await Promise.all([api.listBookings(), api.listPools()]);
      appState.bookings = bRes.bookings;
      appState.pools = pRes.pools;
      appState.activePool = appState.pools[0] || null;
      renderBookings();
    });
  });
}

async function syncUserDataAfterAuth() {
  const [bRes, pRes] = await Promise.all([api.listBookings(), api.listPools()]);
  appState.bookings = bRes.bookings;
  appState.pools = pRes.pools;
  appState.activePool = pRes.pools[0] || null;
  renderProfile();
  if (!appState.pendingBookingConfirm) {
    applyProfileDefaultsToBooking();
  }
  renderBookings();
}

async function completeBookingAndPool() {
  const created = await api.createBooking(appState.form);
  const pool = await api.matchPool(created.id);
  const [bRes, pRes] = await Promise.all([api.listBookings(), api.listPools()]);
  appState.bookings = bRes.bookings;
  appState.pools = pRes.pools;
  appState.activePool = pool;
  appState.navigatingToPickup = false;
  appState.pendingBookingConfirm = false;
  renderBookings();
  setPage(3);
}

async function refreshQuote() {
  el('page1-error').classList.add('hidden');
  el('booking-error').classList.add('hidden');
  if (!appState.form.flightNumber || !appState.form.scheduledArrivalTime || !appState.form.destinationLabel) {
    return;
  }
  try {
    appState.quote = await api.getQuote(appState.form);
    renderCapacityState();
    if (appState.currentPage === 2) {
      renderPage2();
    }
  } catch (err) {
    el('page1-error').textContent = err.message;
    el('page1-error').classList.remove('hidden');
    el('booking-error').textContent = err.message;
    el('booking-error').classList.remove('hidden');
  }
}

async function performFlightLookup(queryInput) {
  const hint = el('flight-resolved-pill');
  const query = String(queryInput ?? el('flight-query').value).trim();
  const date = el('travel-date').value;
  if (!query) {
    hint.classList.add('hidden');
    return false;
  }
  try {
    const info = await api.lookupFlight(query, date);
    applyMatchedFlight(info);
    return true;
  } catch (err) {
    hint.classList.remove('hidden');
    hint.classList.add('error');
    hint.textContent = err.message;
    return false;
  }
}

function wireEvents() {
  el('menu-open-btn').addEventListener('click', openDrawer);
  el('menu-close-btn').addEventListener('click', closeDrawer);
  el('drawer-backdrop').addEventListener('click', closeDrawer);
  el('drawer-theme-btn')?.addEventListener('click', () => {
    toggleTheme();
    closeDrawer();
  });

  document.querySelectorAll('.drawer-item[data-nav]').forEach((item) => {
    item.addEventListener('click', () => {
      const nav = item.getAttribute('data-nav');
      if (nav === 'home') setPage('home');
      else if (nav === 'book') setPage(1);
      else if (nav === 'flight-status') setPage('flight-status');
      else if (nav === 'rides') navigateToProtected('rides');
      else if (nav === 'profile') navigateToProtected('profile');
      else if (nav === 'about') setPage('about');
      else if (nav === 'driver') setPage('driver');
      else if (nav === 'admin') setPage('admin');
    });
  });

  el('drawer-auth-btn').addEventListener('click', async () => {
    if (isSignedIn()) {
      appState.profile = await api.signOut();
      appState.bookings = [];
      appState.pools = [];
      appState.activePool = null;
      appState.needsProfileSetup = false;
      appState.pendingBookingConfirm = false;
      renderProfile();
      renderBookings();
      setPage('home');
    } else {
      setPage('auth');
    }
  });

  document.querySelectorAll('.bottom-nav-btn[data-bnav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-bnav');
      if (target === 'home') setPage('home');
      else if (target === 'book') setPage(1);
      else if (target === 'rides') navigateToProtected('rides');
      else if (target === 'profile') navigateToProtected('profile');
    });
  });

  el('rides-tab-btn').addEventListener('click', () => switchMyRidesTab('rides'));
  el('places-tab-btn').addEventListener('click', () => switchMyRidesTab('places'));

  el('brand-home-btn').addEventListener('click', () => setPage('home'));
  el('hero-get-started-btn').addEventListener('click', () => setPage(1));
  el('hero-signin-btn')?.addEventListener('click', () => {
    if (isSignedIn()) {
      setPage('profile');
    } else {
      switchAuthTab('signin');
      setPage('auth');
    }
  });
  el('home-concierge-btn')?.addEventListener('click', () => setPage(1));
  el('hero-flight-status-btn')?.addEventListener('click', () => setPage('flight-status'));
  el('status-lookup-btn')?.addEventListener('click', () => performStatusFlightLookup());
  el('status-check-submit-btn')?.addEventListener('click', () => performStatusFlightLookup());
  el('status-flight-query')?.addEventListener('input', (e) => {
    const val = e.target.value;
    clearTimeout(flightSearchDebounceTimer);
    flightSearchDebounceTimer = setTimeout(() => {
      showFlightSuggestionsInMenu(
        el('status-flight-results'),
        val,
        el('status-travel-date').value,
        renderLiveFlightStatusCard,
        'status-flight-option'
      );
    }, 280);
  });
  el('status-flight-query')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      performStatusFlightLookup();
    }
  });
  el('fs-back-home-btn')?.addEventListener('click', () => setPage('home'));
  el('fs-book-ride-btn')?.addEventListener('click', () => {
    if (appState.inspectedFlight) {
      applyMatchedFlight(appState.inspectedFlight);
    }
    setPage(1);
  });
  el('open-profile-btn').addEventListener('click', () => navigateToProtected('profile'));
  el('open-admin-btn').addEventListener('click', () => setPage('admin'));
  el('open-driver-btn').addEventListener('click', () => setPage('driver'));
  el('driver-refresh-btn').addEventListener('click', loadAndRenderDriver);
  el('empty-book-btn').addEventListener('click', () => setPage(1));

  el('tab-signin').addEventListener('click', () => switchAuthTab('signin'));
  el('tab-signup').addEventListener('click', () => switchAuthTab('signup'));

  el('signin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = el('signin-error');
    errEl.classList.add('hidden');
    try {
      appState.profile = await api.signIn({
        identifier: el('signin-identifier').value,
        password: el('signin-password').value
      });
      await syncUserDataAfterAuth();
      if (appState.profile.role === 'admin') {
        appState.pendingBookingConfirm = false;
        setPage('admin');
      } else if (appState.profile.role === 'driver') {
        appState.pendingBookingConfirm = false;
        setPage('driver');
      } else if (appState.profile.profileCompleted === false) {
        appState.needsProfileSetup = true;
        renderProfile();
        setPage('profile');
      } else if (appState.pendingBookingConfirm) {
        await completeBookingAndPool();
      } else {
        setPage(appState.postAuthTarget || 1);
      }
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  el('signup-role').addEventListener('change', (e) => {
    const isDriver = e.target.value === 'driver';
    el('signup-driver-fields').classList.toggle('hidden', !isDriver);
    el('signup-vehicle-model').required = isDriver;
    el('signup-license-plate').required = isDriver;
  });

  el('signup-send-otp-btn')?.addEventListener('click', async () => {
    const email = el('signup-email').value.trim();
    const statusEl = el('signup-otp-status');
    const errEl = el('signup-error');
    errEl.classList.add('hidden');
    statusEl.classList.add('hidden');
    try {
      const res = await api.sendSignupOtp(email);
      el('signup-otp-box').classList.remove('hidden');
      statusEl.textContent = `Verification OTP sent to ${res.emailMasked}. Check your email inbox.`;
      statusEl.classList.remove('hidden');
      el('signup-otp-input')?.focus();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  el('signup-verify-otp-btn')?.addEventListener('click', async () => {
    const email = el('signup-email').value.trim();
    const code = el('signup-otp-input').value.trim();
    const errEl = el('signup-error');
    errEl.classList.add('hidden');
    try {
      const res = await api.verifySignupOtp(email, code);
      signupEmailVerificationToken = res.emailVerificationToken;
      signupVerifiedEmail = res.email;
      el('signup-verified-email-label').textContent = res.email;
      setSignupStep(2);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  el('signup-change-email-btn')?.addEventListener('click', () => {
    signupEmailVerificationToken = '';
    signupVerifiedEmail = '';
    el('signup-otp-input').value = '';
    el('signup-otp-box').classList.add('hidden');
    el('signup-otp-status').classList.add('hidden');
    setSignupStep(1);
  });

  el('signup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = el('signup-error');
    errEl.classList.add('hidden');
    try {
      if (!signupEmailVerificationToken) {
        setSignupStep(1);
        errEl.textContent = 'Please verify your email via OTP first.';
        errEl.classList.remove('hidden');
        return;
      }
      const role = el('signup-role').value;
      appState.profile = await api.signUp({
        role,
        fullName: el('signup-name').value,
        phone: el('signup-phone').value,
        email: signupVerifiedEmail || el('signup-email').value,
        emailVerificationToken: signupEmailVerificationToken,
        gender: el('signup-gender').value,
        airportCode: el('signup-airport').value,
        vehicleCategory: el('signup-vehicle-cat').value,
        vehicleModel: el('signup-vehicle-model').value,
        licensePlate: el('signup-license-plate').value,
        dlNumber: el('signup-dl-number')?.value || '',
        rcNumber: el('signup-rc-number')?.value || '',
        password: el('signup-password').value
      });
      signupEmailVerificationToken = '';
      signupVerifiedEmail = '';
      appState.needsProfileSetup = role !== 'driver';
      await syncUserDataAfterAuth();
      setPage(role === 'driver' ? 'driver' : 'profile');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  el('forgot-pwd-open-btn')?.addEventListener('click', () => {
    el('signin-form').classList.add('hidden');
    el('forgot-password-panel').classList.remove('hidden');
    el('reset-code-step').classList.add('hidden');
    el('reset-feedback').classList.add('hidden');
  });

  el('forgot-pwd-back-btn')?.addEventListener('click', () => switchAuthTab('signin'));

  el('request-reset-btn')?.addEventListener('click', async () => {
    const fb = el('reset-feedback');
    fb.classList.remove('hidden');
    try {
      const res = await api.forgotPassword(el('reset-identifier').value);
      el('reset-code-step').classList.remove('hidden');
      fb.textContent = res.message;
    } catch (err) {
      fb.textContent = err.message;
    }
  });

  el('forgot-password-panel')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = el('reset-feedback');
    fb.classList.remove('hidden');
    try {
      const res = await api.resetPassword({
        identifier: el('reset-identifier').value,
        code: el('reset-code-input').value,
        newPassword: el('reset-new-password').value
      });
      fb.textContent = res.message;
      setTimeout(() => switchAuthTab('signin'), 700);
    } catch (err) {
      fb.textContent = err.message;
    }
  });

  el('change-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = el('change-password-feedback');
    fb.classList.remove('hidden');
    try {
      const res = await api.changePassword({
        currentPassword: el('cur-password-input').value,
        newPassword: el('new-password-input').value
      });
      el('cur-password-input').value = '';
      el('new-password-input').value = '';
      fb.textContent = res.message;
    } catch (err) {
      fb.textContent = err.message;
    }
  });

  el('driver-docs-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = el('drv-docs-feedback');
    fb.classList.remove('hidden');
    try {
      await api.updateDriverDocuments({
        dlNumber: el('drv-dl-input').value,
        rcNumber: el('drv-rc-input').value,
        insurancePolicy: el('drv-ins-input').value,
        commercialPermit: el('drv-permit-input').value
      });
      fb.textContent = 'Documents saved and submitted for fleet review.';
      await loadAndRenderDriver();
    } catch (err) {
      fb.textContent = err.message;
    }
  });

  document.querySelectorAll('[data-policy-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const key = tab.getAttribute('data-policy-tab');
      document.querySelectorAll('[data-policy-tab]').forEach((t) => t.classList.toggle('active', t === tab));
      if (el('legal-policy-content') && LEGAL_POLICIES[key]) {
        el('legal-policy-content').innerHTML = LEGAL_POLICIES[key];
      }
    });
  });

  el('signout-btn').addEventListener('click', async () => {
    appState.profile = await api.signOut();
    appState.bookings = [];
    appState.pools = [];
    appState.activePool = null;
    appState.needsProfileSetup = false;
    renderProfile();
    renderBookings();
    setPage('home');
  });

  el('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = el('profile-feedback');
    try {
      const updated = await api.updateProfile({
        fullName: el('profile-name').value,
        phone: el('profile-phone').value,
        email: el('profile-email').value,
        gender: el('profile-gender').value,
        kycVerified: el('profile-kyc').checked,
        emergencyContactName: el('profile-sos-name').value,
        emergencyContactPhone: el('profile-sos-phone').value,
        autoShareNightTrips: el('profile-autoshare').checked,
        womenOnlyPreferred: el('profile-women-default').checked,
        preferredCabCategory: el('profile-cab').value,
        maxWaitMinutes: Number(el('profile-wait').value),
        preferredPaymentMethod: el('profile-payment').value,
        corporateEmail: el('profile-corp-email').value,
        defaultSoloFallback: el('profile-solo-default').checked,
        profileCompleted: true
      });
      const wasSetup = appState.needsProfileSetup;
      appState.needsProfileSetup = false;
      appState.profile = updated;
      renderProfile();
      if (!appState.pendingBookingConfirm) {
        applyProfileDefaultsToBooking();
      }
      feedback.textContent = 'Profile settings saved.';
      await refreshQuote();
      if (appState.pendingBookingConfirm) {
        await completeBookingAndPool();
      } else if (wasSetup) {
        setPage(appState.postAuthTarget && appState.postAuthTarget !== 'profile' ? appState.postAuthTarget : 1);
      }
    } catch (err) {
      feedback.textContent = err.message;
    }
  });

  el('add-place-btn').addEventListener('click', async () => {
    const input = el('new-place-input');
    const val = input.value.trim();
    if (!val) return;
    const next = [...(appState.profile.savedPlaces || []), { label: val, address: val }];
    const updated = await api.updateProfile({ savedPlaces: next });
    appState.profile = updated;
    input.value = '';
    renderProfile();
  });

  el('complaint-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = el('cmp-feedback');
    fb.classList.remove('hidden');
    try {
      const ticket = await api.submitComplaint({
        category: el('cmp-category').value,
        bookingRef: el('cmp-booking-ref').value,
        subject: el('cmp-subject').value,
        details: el('cmp-details').value
      });
      el('cmp-subject').value = '';
      el('cmp-details').value = '';
      fb.textContent = `Complaint ${ticket.id} submitted. Our team will respond shortly.`;
      await loadAndRenderComplaints();
    } catch (err) {
      fb.textContent = err.message;
    }
  });

  el('lookup-btn').addEventListener('click', () => performFlightLookup());
  el('flight-query').addEventListener('input', (e) => {
    const val = e.target.value;
    clearTimeout(flightSearchDebounceTimer);
    flightSearchDebounceTimer = setTimeout(() => openFlightSuggestions(val), 280);
  });
  el('flight-query').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      performFlightLookup();
    }
  });

  el('travel-date').addEventListener('change', (e) => {
    appState.form.travelDate = e.target.value;
    refreshQuote();
  });

  const destInput = el('destination-search');
  destInput.addEventListener('focus', () => openDestinationSuggestions(destInput.value));
  destInput.addEventListener('input', (e) => {
    const val = e.target.value;
    appState.form.destinationLabel = val.trim();
    appState.form.destinationId = '';
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => openDestinationSuggestions(val), 180);
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.autocomplete-wrap')) {
      el('destination-results').classList.add('hidden');
      el('flight-results').classList.add('hidden');
      el('status-flight-results')?.classList.add('hidden');
    }
  });

  document.querySelectorAll('.step-btn, .step-btn-sm').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-target');
      const delta = Number(btn.getAttribute('data-delta'));
      if (target === 'passengers') {
        appState.form.passengers = Math.min(4, Math.max(1, appState.form.passengers + delta));
      } else if (target === 'oversized') {
        appState.form.luggage.oversized = Math.min(4, Math.max(0, appState.form.luggage.oversized + delta));
      } else {
        appState.form.luggage[target] = Math.min(6, Math.max(0, appState.form.luggage[target] + delta));
      }
      renderSteppers();
      renderVehicles();
      refreshQuote();
    });
  });

  el('women-only-toggle').addEventListener('change', (e) => {
    appState.form.womenOnly = e.target.checked;
    refreshQuote();
  });

  el('solo-fallback-toggle').addEventListener('change', (e) => {
    appState.form.soloFallbackConsent = e.target.checked;
    refreshQuote();
  });

  el('next-page-btn').addEventListener('click', async () => {
    const errEl = el('page1-error');
    errEl.classList.add('hidden');

    if (!el('flight-query').value.trim()) {
      errEl.textContent = 'Please search and select a flight or route.';
      errEl.classList.remove('hidden');
      return;
    }

    if (
      !appState.form.flightNumber ||
      el('flight-query').value.trim().toUpperCase() !== appState.form.flightNumber.toUpperCase()
    ) {
      const okFlight = await performFlightLookup();
      if (!okFlight) return;
    }

    const destVal = el('destination-search').value.trim();
    if (!destVal) {
      errEl.textContent = 'Please enter your drop destination.';
      errEl.classList.remove('hidden');
      return;
    }

    if (!appState.form.destinationId && (!appState.form.dropPin.label || appState.form.destinationLabel !== destVal)) {
      const matches = await api.searchDestinations(destVal, appState.form.airportCode).then((r) => r.results).catch(() => []);
      if (matches.length > 0) {
        const best = matches.find((m) => m.label.toLowerCase() === destVal.toLowerCase()) || matches[0];
        selectDestination(best);
      } else {
        errEl.textContent = 'Could not locate that address on the map. Please pick a suggested address.';
        errEl.classList.remove('hidden');
        return;
      }
    }

    if (!Number.isFinite(appState.form.areaLat) || !Number.isFinite(appState.form.areaLng)) {
      errEl.textContent = 'Please select a valid geocoded destination from the suggestions.';
      errEl.classList.remove('hidden');
      return;
    }

    await refreshQuote();
    if (appState.quote?.capacity?.compatible) {
      setPage(2);
      renderPage2();
      await syncRealMap(true);
    }
  });

  el('back-page-btn').addEventListener('click', () => setPage(1));

  el('zoom-in-btn').addEventListener('click', () => {
    if (googleMap) googleMap.setZoom(googleMap.getZoom() + 1);
    else if (leafletMap) leafletMap.zoomIn();
  });

  el('zoom-out-btn').addEventListener('click', () => {
    if (googleMap) googleMap.setZoom(googleMap.getZoom() - 1);
    else if (leafletMap) leafletMap.zoomOut();
  });

  el('recenter-btn').addEventListener('click', () => {
    if (googleMap) {
      googleMap.setCenter({ lat: appState.form.areaLat, lng: appState.form.areaLng });
      googleMap.setZoom(14);
    } else if (leafletMap) {
      leafletMap.setView([appState.form.areaLat, appState.form.areaLng], 14);
    }
  });

  el('confirm-drop-btn').addEventListener('click', () => {
    appState.form.dropPin.confirmed = true;
    refreshQuote();
  });

  el('custom-address-note').addEventListener('input', (e) => {
    appState.form.customAddressNote = e.target.value;
  });

  el('confirm-booking-btn').addEventListener('click', async () => {
    const errEl = el('booking-error');
    errEl.classList.add('hidden');
    if (!isSignedIn()) {
      appState.pendingBookingConfirm = true;
      appState.postAuthTarget = 2;
      setPage('auth');
      return;
    }
    try {
      await completeBookingAndPool();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  el('go-to-payment-btn').addEventListener('click', () => setPage(4));
  el('payment-back-ride-btn').addEventListener('click', () => setPage(3));
  el('payment-my-rides-btn').addEventListener('click', () => setPage('rides'));

  el('navigate-pickup-btn').addEventListener('click', () => {
    appState.navigatingToPickup = !appState.navigatingToPickup;
    renderPoolPage();
  });

  el('share-trip-btn').addEventListener('click', async () => {
    const res = await api.shareTrip(appState.activePool.id);
    appState.activePool = res.pool;
    renderPoolPage();
  });

  el('sos-btn').addEventListener('click', async () => {
    const res = await api.triggerSos(appState.activePool.id, 'Passenger triggered SOS button');
    appState.activePool = res.pool;
    const box = el('sos-alert-box');
    box.classList.remove('hidden');
    box.textContent = `SOS Alert ${res.incident.id} escalated to Safety Ops & ${res.incident.emergencyContact}.`;
  });

  el('masked-call-btn')?.addEventListener('click', () => {
    const box = el('masked-call-box');
    const drv = appState.activePool?.dispatch;
    box.classList.remove('hidden');
    box.textContent = drv
      ? `Masked Safety Bridge ready for ${drv.driverName} (${drv.licensePlate}) via 1800-112-900. Phone numbers remain private.`
      : 'Masked Safety Helpline 1800-112-900 ready once driver accepts.';
  });

  el('pool-chat-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = el('pool-chat-input');
    const text = input.value.trim();
    if (!text || !appState.activePool) return;
    await api.postPoolMessage(appState.activePool.id, text);
    input.value = '';
    await loadAndRenderPoolChat(appState.activePool.id);
  });

  el('pay-btn').addEventListener('click', async () => {
    const method = el('pay-method-select')?.value || appState.profile?.preferredPaymentMethod || 'upi';
    const order = await api.createPaymentOrder(appState.activePool.id, method);
    if (order.provider === 'razorpay' && window.Razorpay && order.razorpayKeyId) {
      const rzp = new window.Razorpay({
        key: order.razorpayKeyId,
        amount: order.amountPaise,
        currency: 'INR',
        name: 'Vayora Link',
        description: `Airport Pool ${appState.activePool.id}`,
        order_id: order.orderId,
        handler: async (resp) => {
          appState.activePool = await api.verifyPayment({
            poolId: appState.activePool.id,
            paymentMethod: method,
            orderId: resp.razorpay_order_id,
            paymentId: resp.razorpay_payment_id,
            signature: resp.razorpay_signature
          });
          renderPaymentPage();
        }
      });
      rzp.open();
      return;
    }
    const updated = await api.verifyPayment({
      poolId: appState.activePool.id,
      paymentMethod: method,
      orderId: order.orderId
    });
    appState.activePool = updated;
    renderPaymentPage();
  });

  document.querySelectorAll('.admin-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      appState.adminTab = tab.getAttribute('data-admin-tab');
      renderAdminConsole();
    });
  });
  el('admin-refresh-btn').addEventListener('click', loadAndRenderAdmin);
}

async function init() {
  try {
    const savedTheme = localStorage.getItem('vayora_theme') || localStorage.getItem('arrivo_theme');
    if (savedTheme === 'dark' || savedTheme === 'light') {
      applyTheme(savedTheme);
    } else if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      applyTheme('dark');
    } else {
      applyTheme('light');
    }
  } catch {
    applyTheme('light');
  }
  el('travel-date').value = appState.form.travelDate;
  if (el('status-travel-date')) el('status-travel-date').value = appState.form.travelDate;
  wireEvents();
  setPage('home');

  const [config, catalog, profile, bookingsRes, poolsRes] = await Promise.all([
    api.getConfig(),
    api.getCatalog(),
    api.getProfile(),
    api.listBookings(),
    api.listPools()
  ]);

  appState.config = config;
  appState.catalog = catalog;
  appState.profile = profile;
  appState.bookings = bookingsRes.bookings;
  appState.pools = poolsRes.pools;
  appState.activePool = poolsRes.pools[0] || null;

  renderProfile();
  applyProfileDefaultsToBooking();
  renderSteppers();
  renderVehicles();
  renderBookings();
}

init();
