import { api } from './api.js';
import { appState } from './state.js';

const el = (id) => document.getElementById(id);

let leafletMap = null;
let leafletMarker = null;
let googleMap = null;
let googleMarker = null;
let poolMap = null;
let poolLayerGroup = null;
let searchDebounceTimer = null;

function formatInr(amount) {
  return `₹${Number(amount).toLocaleString('en-IN')}`;
}

function getLuggageScore() {
  const { luggage } = appState.form;
  const w = appState.catalog.luggageWeights;
  return luggage.cabin * w.cabin + luggage.checkin * w.checkin + luggage.oversized * w.oversized;
}

function isSignedIn() {
  return Boolean(appState.profile?.signedIn);
}

function setPage(page) {
  appState.currentPage = page;
  el('page-home').classList.toggle('hidden', page !== 'home');
  el('page-auth').classList.toggle('hidden', page !== 'auth');
  el('page-profile').classList.toggle('hidden', page !== 'profile');
  el('page-1').classList.toggle('hidden', page !== 1);
  el('page-2').classList.toggle('hidden', page !== 2);
  el('page-3-pool').classList.toggle('hidden', page !== 3);

  el('open-profile-btn').classList.toggle('active', page === 'profile');
  el('top-get-started-btn').classList.toggle('hidden', page !== 'home');

  if (page === 3) {
    renderPoolPage();
  }
}

function navigateToProtected(targetPage) {
  if (!isSignedIn()) {
    appState.postAuthTarget = targetPage;
    setPage('auth');
    return;
  }
  setPage(targetPage);
}

function switchAuthTab(mode) {
  const isSignIn = mode === 'signin';
  el('tab-signin').classList.toggle('active', isSignIn);
  el('tab-signup').classList.toggle('active', !isSignIn);
  el('signin-form').classList.toggle('hidden', !isSignIn);
  el('signup-form').classList.toggle('hidden', isSignIn);
}

function renderProfile() {
  const p = appState.profile;
  if (!p) return;

  const first = (p.fullName || 'User').split(' ')[0];
  if (p.signedIn) {
    el('profile-pill-label').textContent = `${first} · ${p.kycVerified ? 'KYC ✓' : 'Verify'}`;
    el('kyc-dot').classList.toggle('unverified', !p.kycVerified);
  } else {
    el('profile-pill-label').textContent = 'Sign In';
    el('kyc-dot').classList.add('unverified');
  }

  el('profile-avatar').textContent = first.charAt(0).toUpperCase();
  el('profile-heading-name').textContent = p.fullName;
  const kycBadge = el('profile-kyc-badge');
  kycBadge.textContent = p.kycVerified ? 'KYC Verified' : 'KYC Pending';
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
  el('profile-solo-default').checked = p.defaultSoloFallback !== false;

  renderSavedPlaces();
}

function applyProfileDefaultsToBooking() {
  const p = appState.profile;
  if (!p) return;
  if (p.preferredCabCategory) {
    appState.form.vehicleCategory = p.preferredCabCategory;
  }
  appState.form.soloFallbackConsent = p.defaultSoloFallback !== false;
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
    statusBadge.textContent = 'Exact Drop Confirmed ✓';
    statusBadge.className = 'status-pill confirmed';
    confirmDropBtn.textContent = 'Drop Location Confirmed ✓';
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

/* ---------- Phase 2: AI Pool Map (Ride Route vs Pickup Walking Navigation) ---------- */
function renderPoolMap(pool) {
  if (!window.L || !pool) return;
  const airport = appState.catalog.airports.find((a) => a.code === pool.airportCode);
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
    window.L.polyline([startPt, endPt], { color: '#059669', weight: 5, dashArray: '6 6' }).addTo(poolLayerGroup);

    setTimeout(() => {
      poolMap.invalidateSize();
      poolMap.fitBounds([startPt, endPt], { padding: [55, 55], maxZoom: 17 });
    }, 80);
    return;
  }

  // Default: show the shared ride route
  const points = [[airport.lat, airport.lng]];
  const airportIcon = window.L.divIcon({
    className: 'arrivo-map-pin',
    html: `<div class="airport-marker-badge">✈</div>`,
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

  window.L.polyline(points, { color: '#2563eb', weight: 4, dashArray: '8 6' }).addTo(poolLayerGroup);

  setTimeout(() => {
    poolMap.invalidateSize();
    if (points.length > 1) {
      poolMap.fitBounds(points, { padding: [32, 32] });
    }
  }, 80);
}

function renderPoolPage() {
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

  el('pool-id-badge').textContent = pool.id;
  const isMatched = pool.status === 'POOL_MATCHED';
  el('pool-status-pill').textContent = isMatched
    ? `Pool Matched · ${pool.stops.length} Riders`
    : 'Solo Fallback Protected';
  el('pool-night-pill').classList.toggle('hidden', !pool.isNightArrival);
  el('pool-women-pill').classList.toggle('hidden', !pool.womenOnly);

  el('pool-headline').textContent = isMatched
    ? `${pool.vehicleName} Pool Arranged (${pool.airportCode} ${pool.terminal})`
    : `${pool.vehicleName} Reserved with Max Fare Cap`;

  el('pool-tiers-row').innerHTML =
    pool.priorityTiersMatched.length > 0
      ? pool.priorityTiersMatched
          .map((t) => `<span class="tier-chip">Tier ${t.tier}: ${t.label}</span>`)
          .join('')
      : `<span class="tier-chip">No overlap within wait window · Solo price protected</span>`;

  el('pool-seats-stat').textContent = `${pool.seatsUsed}/${pool.maxSeats}`;
  el('pool-luggage-stat').textContent = `${pool.luggageUsed}/${pool.maxLuggageScore}`;
  el('pool-detour-stat').textContent = `+${pool.maxDetourPct}%`;

  // Map header reflects current map mode (Ride Route vs Walking Navigation to Pickup)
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
    navBtn.textContent = 'Navigate to Pickup Point →';
  }

  // Co-passengers & flight status
  el('pool-stops-list').innerHTML = pool.stops
    .map(
      (s) => `
      <div class="stop-card ${s.isPrimaryUser ? 'you' : ''}" data-testid="pool-stop-${s.stopNumber}">
        <div class="stop-left">
          <div class="stop-num">${s.stopNumber}</div>
          <div>
            <div class="stop-name">
              ${s.displayName} ${s.isPrimaryUser ? '(You)' : ''} ${s.kycVerified ? '· KYC ✓' : ''}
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

  // Pickup Point & Minutes Left
  el('pickup-minutes-left').textContent = `${pool.minutesUntilPickup ?? 30} min left`;
  el('pool-ready-time').textContent = `Pickup at ${pool.poolCurbsideReadyTime}`;
  el('pool-meetup-bay').textContent = pool.meetupPoint.bay;
  el('pool-meetup-zone').textContent = pool.meetupPoint.zone;
  el('pool-meetup-walk').textContent = pool.meetupPoint.walkGuide;

  renderPoolMap(pool);
}

function renderBookingsListInto(container, emptyText) {
  if (appState.bookings.length === 0) {
    container.innerHTML = emptyText ? `<p class="subtle">${emptyText}</p>` : '';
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
          <button type="button" class="btn-mini" data-view-pool="${b.id}" data-testid="view-pool-${b.id}">AI Pool</button>
          <button type="button" class="btn-cancel" data-cancel-id="${b.id}" data-testid="cancel-booking-${b.id}">Cancel</button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-view-pool]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const bookingId = btn.getAttribute('data-view-pool');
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

function renderBookings() {
  const strip = el('saved-bookings-strip');
  el('bookings-count').textContent = String(appState.bookings.length);
  el('profile-bookings-count').textContent = String(appState.bookings.length);
  strip.classList.toggle('hidden', appState.bookings.length === 0);

  renderBookingsListInto(el('bookings-list'), '');
  renderBookingsListInto(
    el('profile-bookings-list'),
    'No pre-landing requests yet. Click "Book a Ride" to schedule your arrival.'
  );
}

async function refreshQuote() {
  el('page1-error').classList.add('hidden');
  el('booking-error').classList.add('hidden');
  if (!appState.form.flightNumber || !appState.form.destinationLabel) {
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
    appState.form.flightNumber = info.flightNumber;
    appState.form.pnr = info.pnr || null;
    appState.form.airportCode = info.airportCode;
    appState.form.terminal = info.terminal;
    appState.form.flightType = info.flightType;
    appState.form.scheduledArrivalTime = info.scheduledArrivalTime;
    appState.form.travelDate = info.travelDate;

    hint.classList.remove('hidden', 'error');
    hint.textContent = `${info.airportCode} ${info.terminal} · ${info.scheduledArrivalTime}`;
    await refreshQuote();
    return true;
  } catch (err) {
    hint.classList.remove('hidden');
    hint.classList.add('error');
    hint.textContent = err.message;
    return false;
  }
}

function wireEvents() {
  el('brand-home-btn').addEventListener('click', () => setPage('home'));
  el('top-get-started-btn').addEventListener('click', () => navigateToProtected(1));
  el('hero-get-started-btn').addEventListener('click', () => navigateToProtected(1));
  el('hero-book-btn').addEventListener('click', () => navigateToProtected(1));
  el('open-profile-btn').addEventListener('click', () => navigateToProtected('profile'));
  el('profile-book-btn').addEventListener('click', () => navigateToProtected(1));
  el('empty-book-btn').addEventListener('click', () => navigateToProtected(1));
  el('pool-new-ride-btn').addEventListener('click', () => navigateToProtected(1));
  el('pool-profile-btn').addEventListener('click', () => navigateToProtected('profile'));

  // Auth tabs & forms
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
      renderProfile();
      applyProfileDefaultsToBooking();
      setPage(appState.postAuthTarget || 1);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  el('signup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = el('signup-error');
    errEl.classList.add('hidden');
    try {
      appState.profile = await api.signUp({
        fullName: el('signup-name').value,
        phone: el('signup-phone').value,
        email: el('signup-email').value,
        gender: el('signup-gender').value,
        password: el('signup-password').value
      });
      renderProfile();
      applyProfileDefaultsToBooking();
      setPage(appState.postAuthTarget || 1);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  el('signout-btn').addEventListener('click', async () => {
    appState.profile = await api.signOut();
    renderProfile();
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
        defaultSoloFallback: el('profile-solo-default').checked
      });
      appState.profile = updated;
      renderProfile();
      applyProfileDefaultsToBooking();
      feedback.textContent = 'Profile settings saved.';
      await refreshQuote();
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

  el('lookup-btn').addEventListener('click', () => performFlightLookup());
  el('flight-query').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      performFlightLookup();
    }
  });
  el('flight-query').addEventListener('blur', () => {
    if (el('flight-query').value.trim()) performFlightLookup();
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
      errEl.textContent = 'Please enter your Flight Number or PNR.';
      errEl.classList.remove('hidden');
      return;
    }

    const okFlight = await performFlightLookup();
    if (!okFlight) return;

    const destVal = el('destination-search').value.trim();
    if (!destVal) {
      errEl.textContent = 'Please enter your destination.';
      errEl.classList.remove('hidden');
      return;
    }

    if (!appState.form.destinationId && (!appState.form.dropPin.label || appState.form.destinationLabel !== destVal)) {
      const matches = await api.searchDestinations(destVal, appState.form.airportCode).then((r) => r.results).catch(() => []);
      if (matches.length > 0) {
        const best = matches.find((m) => m.label.toLowerCase() === destVal.toLowerCase()) || matches[0];
        selectDestination(best);
      } else {
        appState.form.destinationLabel = destVal;
      }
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
    try {
      const created = await api.createBooking(appState.form);
      const pool = await api.matchPool(created.id);
      const [bRes, pRes] = await Promise.all([api.listBookings(), api.listPools()]);
      appState.bookings = bRes.bookings;
      appState.pools = pRes.pools;
      appState.activePool = pool;
      appState.navigatingToPickup = false;
      renderBookings();
      setPage(3);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  el('navigate-pickup-btn').addEventListener('click', () => {
    appState.navigatingToPickup = !appState.navigatingToPickup;
    renderPoolPage();
  });
}

async function init() {
  el('travel-date').value = appState.form.travelDate;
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
  wireEvents();
  setPage('home');
}

init();
