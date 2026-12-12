# Arrivo | AI Airport Cab Pooling

> *"Land smoothly. Your shared cab awaits."*

## Live Architecture & Accounts

Arrivo runs with live data and zero pre-set demo passengers, demo co-flyers, or hardcoded ride locations:

- **Live Flight Matching (Google Flights + ADSBDB):** Enter any flight number (e.g. `EK-512`, `AI-102`, `BA-257`, `LH-760`) or route (e.g. `DXB to DEL`) on **Book Ride** to fetch live schedule, arrival airport, and duration data from **Google Flights**.
- **Live Address & Map Pinning (Google Maps / OpenStreetMap):** Destination search and map pin-drops center dynamically around your matched flight's arrival airport coordinates anywhere in the world.
- **Real Co-Passenger AI Pooling:** Pools form strictly between real bookings submitted by registered travelers on compatible arrivals and corridors.
- **Self-Service Sign Up (Passengers & Drivers):** Any traveler or driver partner can register directly on the **Sign Up** tab with isolated personal rides, saved places, and driver pickup queues.

### Operations Admin Account

| Role | Email | Password | Access |
| :--- | :--- | :--- | :--- |
| **Admin Ops** | `admin@arrivo.app` | `admin123` | Admin Operations Console (Pools, Flights Overrides, Users & KYC, SOS Incidents, Analytics) |

*Passengers and Driver Partners can create real accounts anytime on the **Sign Up** screen (`Driver Partner` option collects hub airport, vehicle model, and plate number).*

---

## Quick Start

```bash
cd /Users/abhishekdhatarwal/Documents/Apps/Arrivo
npm start
```

Open `http://127.0.0.1:3000` in your browser.

*(Optional: set `export GOOGLE_MAPS_API_KEY="your-key"` before `npm start` for native Google Maps Places/Geocoding, or `export AVIATIONSTACK_API_KEY="your-key"` for AviationStack alongside live Google Flights.)*

---

## Testing

```bash
# Run all unit tests
npm run test:unit

# Run all non-headless Playwright E2E tests (opens Chromium window)
npm run test:e2e
```

---

## Agile Documentation Index
- **Product Requirements Document:** [Documents/PRD.md](Documents/PRD.md)
- **Agile Phase Plan:** [Documents/AGILE_PLAN.md](Documents/AGILE_PLAN.md)
- **System Architecture & API Spec:** [Documents/ARCHITECTURE.md](Documents/ARCHITECTURE.md)
- **Phase Reports:**
  - [Phase 1 Report](Documents/phases/PHASE_1.md)
  - [Phase 2 Report](Documents/phases/PHASE_2.md)
  - [Phase 3 Report](Documents/phases/PHASE_3.md)
  - [Phase 4 Report](Documents/phases/PHASE_4.md)
  - [Phase 5 Report](Documents/phases/PHASE_5.md)
