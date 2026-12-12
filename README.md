# Arrivo — AI-Powered Airport Cab Pooling

> *"Land. Collect your luggage. Your shared cab is already arranged."*

## Accounts & Credentials

Use these seeded accounts to test each role on the Sign In screen:

| Role | Email / Identifier | Password | Access |
| :--- | :--- | :--- | :--- |
| **Passenger** | `aarav.sharma@example.com` (or `+91 98100 44210`) | `arrivo123` | Home, Profile, Ride Booking, Map Pin Drop, AI Pool, Dispatch, Safety SOS & Payment |
| **Admin Ops** | `admin@arrivo.app` | `admin123` | Admin Operations Console (Pools & Bookings, Flights DB, Users & KYC, SOS Incidents, Analytics) |
| **Driver Partner** | `driver@arrivo.app` | `driver123` | Driver Portal (Airport Pickup Queue, Manifest, Bay Check-in, OTP Boarding & Sequential Drop-Offs) |

*Any new passenger can also register on the **Sign Up** tab, complete Profile Setup, and maintain their own isolated bookings and preferences.*

---

## Quick Start

```bash
cd /Users/abhishekdhatarwal/Documents/Apps/Arrivo
npm start
```

Open `http://127.0.0.1:3000` in your browser.

*(Optional: set `export GOOGLE_MAPS_API_KEY="your-key"` before `npm start` to use native Google Maps Places & JS SDK instead of zero-key Google road tiles + OpenStreetMap Nominatim.)*

---

## Testing

```bash
# Run all unit tests (Phases 1–5)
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
