# Vayora Link | Airport Cab Pooling

> *"Land smoothly. Your shared cab awaits."*

## Live Architecture & Accounts

Vayora Link runs with live data and zero pre-set demo passengers, demo co-flyers, or hardcoded ride locations:

- **Live Flight Matching (Google Flights + ADSBDB):** Enter any flight number (e.g. `EK-512`, `AI-102`, `BA-257`, `LH-760`) or route (e.g. `DXB to DEL`) on **Book Ride** to fetch live schedule, arrival airport, and duration data from **Google Flights**.
- **Live Address & Map Pinning (Google Maps / OpenStreetMap):** Destination search and map pin-drops center dynamically around your matched flight's arrival airport coordinates anywhere in the world.
- **Real Co-Passenger AI Pooling:** Pools form strictly between real bookings submitted by registered travelers on compatible arrivals and corridors.
- **Self-Service Sign Up (Passengers & Drivers):** Any traveler or driver partner can register directly on the **Sign Up** tab with isolated personal rides, saved places, and driver pickup queues.

### Operations Admin Account

| Role | Email | Password | Access |
| :--- | :--- | :--- | :--- |
| **Admin Ops** | `admin@vayoralink.live` | `admin123` | Admin Operations Console (Pools, Flights Overrides, Users & KYC, SOS Incidents, Analytics) |

*Customer Care: `care@vayoralink.live` · Info: `info@vayoralink.live`*

*Passengers and Driver Partners can create real accounts anytime on the **Sign Up** screen (`Driver Partner` option collects hub airport, vehicle model, and plate number).*

---

## Quick Start

```bash
cd "/Users/abhishekdhatarwal/Documents/Apps/Vayora Link"
npm start
```

Open `http://127.0.0.1:3000` in your browser.

*(Optional: set `export GOOGLE_MAPS_API_KEY="your-key"` before `npm start` for native Google Maps Places/Geocoding, or `export AVIATIONSTACK_API_KEY="your-key"` for AviationStack alongside live Google Flights.)*

---

## Hosting on Vercel & Custom Domain

Vayora Link includes Vercel deployment configuration (`vercel.json`, `api/index.mjs`, `scripts/build-public.mjs` for Leaflet static assets, serverless `/tmp` safe fallback, and optional **Upstash Redis** REST persistence):

1. Push `/Users/abhishekdhatarwal/Documents/Apps/Vayora Link` to GitHub (or install Vercel CLI: `npm i -g vercel`).
2. Import the repository at **vercel.com/new** (or run `vercel --prod` from this directory).
3. **(Recommended for persistent multi-user production data)** Open Project **Storage / Marketplace → Upstash Redis** and connect a database so `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are automatically configured.
4. Open **Project Settings → Domains**, add your custom domain, and add the exact DNS records (`A` / `CNAME` / `TXT`) shown by Vercel at your domain registrar.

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
