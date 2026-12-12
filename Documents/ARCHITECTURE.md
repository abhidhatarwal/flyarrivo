# Arrivo — System Architecture & API Specification

**Last Updated:** 2026-12-11 (Phase 1)  
**Tech Stack:**
- **Runtime:** Node.js v22 (ESM, zero external runtime dependencies for deterministic local execution)
- **Backend:** Modular HTTP REST API (`src/server.mjs`) + Domain Services (`src/services/*`)
- **Persistence:** Atomic JSON Store (`src/data/store.mjs` → `data/db.json`, isolated `data/test-db.json` for automated tests)
- **Frontend:** Vanilla ES Modules SPA (`public/`) with responsive CSS design system
- **Testing:** Node built-in test runner (`tests/unit/*.test.mjs`) + Playwright (`tests/e2e/*.spec.mjs`, configured with `headless: false`)

---

## Directory Structure

```text
Arrivo/
├── Documents/
│   ├── Arrivo.pdf               # Original product concept brief
│   ├── PRD.md                   # Full Product Requirements Document
│   ├── AGILE_PLAN.md            # Phased agile backlog & gate criteria
│   ├── ARCHITECTURE.md          # System architecture & API contract (this file)
│   └── phases/
│       └── PHASE_1.md           # Phase 1 implementation & validation report
├── src/
│   ├── server.mjs               # HTTP server + static router + /api/* dispatch
│   ├── data/
│   │   ├── flightsCatalog.mjs   # 37+ scheduled domestic/international arrivals & fleet drivers
│   │   ├── catalog.mjs          # Airports, known places, vehicle specs & driver exports
│   │   └── store.mjs            # Atomic multi-user JSON store with scrypt auth & session tokens
│   └── services/
│       ├── profileService.mjs   # Multi-user auth (signup/signin/signout), sessions & profile setup
│       ├── flightService.mjs    # Flights DB search + optional AviationStack live lookup
│       ├── geoService.mjs       # Google Places / OSM Nominatim geocoding & reverse geocoding
│       ├── bookingService.mjs   # Per-user booking CRUD, ETA buffer, capacity & Haversine quote
│       ├── poolService.mjs      # 5-tier AI pool matcher, TSP stop sequencing, pickup countdown
│       ├── dispatchService.mjs  # Phase 3: Driver/OTP dispatch, live trip, share, SOS & payment
│       ├── adminService.mjs     # Admin Ops console: KPIs, flights DB, KYC, backfill & SOS
│       ├── driverService.mjs    # Phase 4: Driver queue, bay check-in, OTP board & drop progression
│       └── b2bService.mjs       # Phase 5: Corporate policies, Airline PNR add-on & Hotel concierge
├── public/
│   ├── images/                  # Local Home page photography (hero-arrival.jpg, shared-ride.jpg, night-safety.jpg)
│   ├── index.html               # Single-page app (Home, Profile, Page 1 Intake, Page 2 Map, Phase 2 Handoff)
│   ├── styles.css               # UI tokens, layout, responsive styles
│   └── js/
│       ├── api.js               # REST client wrapper
│       ├── state.js             # Client-side state store
│       └── app.js               # UI components & event handlers
├── tests/
│   ├── unit/phase1.test.mjs     # Unit tests for domain logic
│   └── e2e/phase1.spec.mjs      # Non-headless Playwright E2E test suite
├── package.json
└── playwright.config.mjs
```

---

## Domain Rules Implemented in Phase 1

### 1. Luggage & Vehicle Capacity Matrix
Each luggage item maps to standardized trunk volume points:
- `cabin` (Cabin/Carry-on bag): **1 point**
- `checkin` (Check-in suitcase): **2 points**
- `oversized` (Golf bag / stroller / XL trunk): **3 points**

| Category | Max Poolable Seats | Max Luggage Score | Fare Multiplier |
| :--- | :---: | :---: | :---: |
| `economy` | 3 | 4 | 1.00x |
| `sedan` | 3 | 6 | 1.22x |
| `suv` | 5 | 10 | 1.52x |
| `luxury` | 3 | 7 | 2.15x |

### 2. Dynamic Curbside Ready Time Calculation
`curbsideReadyTime = scheduledArrival + deplaningBuffer`
- Base deplaning time: **10 min** (Domestic) / **25 min** (International)
- Baggage claim buffer: **0 min** if `checkin === 0 && oversized === 0`; **+18 min** if check-in/oversized bags ≥ 1 (plus +3 min per extra large bag beyond 2)
- Night-time indicator: automatically flagged when `curbsideReadyTime` falls between **21:00 and 06:00**.

### 3. Upfront Fare Preview Formula
- `distanceKm = clamp(haversineKm(airport.lat, airport.lng, dropPin.lat, dropPin.lng) * 1.25, 4, 85)` (updates dynamically as the user pans/zooms and drops a pin on Page 2's map)
- `rawDistanceFare = max(220, round(160 + distanceKm * 34))`
- `soloBase = round(rawDistanceFare * vehicle.fareMultiplier) + airportAccessFee (₹80)`
- `estimatedPool2 = round(soloBase * 0.58)` (two-rider split estimate)
- `estimatedPool3 = round(soloBase * 0.42)` (three-rider split estimate)
- `maxGuaranteedFare = soloBase` (price-protection ceiling: passenger never pays more than solo benchmark even if pool does not fill)

---

## REST API Contract

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health check |
| `POST` | `/api/auth/signin` | Sign in with email/phone & password (`signedIn: true`) |
| `POST` | `/api/auth/signup` | Register user profile & sign in (`signedIn: true`) |
| `POST` | `/api/auth/signout` | Sign out current session (`signedIn: false`) |
| `GET` | `/api/catalog` | Returns airports, known places, and vehicle specs |
| `GET` | `/api/config` | Returns map mode (`google` if `GOOGLE_MAPS_API_KEY` is set, else `leaflet-google-tiles`) |
| `GET` | `/api/destinations/search?q=<query>&airportCode=<code>` | Searches Google Places / OSM Nominatim + curated places + user's preferred location |
| `GET` | `/api/destinations/reverse?lat=<lat>&lng=<lng>` | Reverse geocodes a dropped map pin to a street/locality label |
| `GET` | `/api/flights/lookup?query=<PNR_OR_FLIGHT>&date=<YYYY-MM-DD>` | Resolves a PNR or Flight Number to flight details, airport, terminal, and arrival time |
| `GET` | `/api/profile` | Fetch active passenger profile & KYC verification status |
| `PUT` | `/api/profile` | Update passenger details, KYC verification, gender & Women-Only preference |
| `POST` | `/api/bookings/quote` | Compute capacity validation, dynamic curbside ETA, and Haversine pin-adjusted fare |
| `GET` | `/api/bookings` | List all persisted ride requests (newest first) |
| `POST` | `/api/bookings` | Validate confirmed drop pin, compute quote, and persist ride request |
| `DELETE` | `/api/bookings/:id` | Cancel/remove a booking and linked pool |
| `GET` | `/api/pools` | List AI-matched pools and current flight delays |
| `POST` | `/api/pools/match` | Run 5-tier AI Pool Matcher for a booking ID |
| `POST` | `/api/pools/simulate-delay` | Simulate flight delay (`flightNumber`, `delayMinutes`) and auto re-pool |
