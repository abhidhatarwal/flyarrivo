# Arrivo — Agile Development Plan & Phase Roadmap

**Reference PRD:** [PRD.md](file:///Users/abhishekdhatarwal/Documents/Apps/Arrivo/Documents/PRD.md)  
**Source Brief:** [Arrivo.pdf](file:///Users/abhishekdhatarwal/Documents/Apps/Arrivo/Documents/Arrivo.pdf)  
**Methodology:** Iterative Agile Delivery (Gate-approved phases; each phase includes working code, documentation, and non-headless Playwright E2E validation before proceeding to the next phase).

---

## Agile Delivery Rules
1. **Incremental Vertical Slices:** Every phase delivers usable, end-to-end tested functionality (UI + API + persistence).
2. **Gate Approval:** At the end of each phase, a Playwright E2E test suite runs in **non-headless mode** (`headless: false`) to visually and functionally validate every acceptance criterion. Development pauses for user approval ("thumbs up") before beginning the next phase.
3. **Documentation First & Continuous:** Every phase updates:
   - Architecture & API contracts (`Documents/ARCHITECTURE.md`)
   - Phase-specific implementation & test report (`Documents/phases/PHASE_<N>.md`)
   - Automated Playwright E2E specs (`tests/e2e/phase<N>.spec.js`)

---

## Phase Overview

| Phase | Name | Core Scope | Gate Criteria |
| :--- | :--- | :--- | :--- |
| **Phase 1** | **Home Vision, User Profile & 2-Step Map Booking Intake** *(Completed & Approved)* | Gradient Home page with vision/benefits/photos + top Get Started CTA, full User Profile (KYC, SOS, ride/payment defaults, saved places), clutter-free Page 1 intake, Page 2 real navigable Leaflet/Google map + exact drop confirmation + fare details. | Passed 6/6 unit + 3/3 non-headless Playwright E2E; user approved. |
| **Phase 2** | **AI Pool Matching Engine & Delay Adaptation** *(In Progress)* | 5-tier Priority Matching (Same flight → Nearby landing → Same destination → Same corridor → Nearby destination), Hard constraints (capacity, luggage, Women-Only, ≤25% detour), Multi-rider Pool UI (`AI-302` scenario), Optimal drop-off sequencing, Airport Meet-Up unlock after pooling, Live Flight Delay Simulator & Auto Re-Pooling. | Matcher tests + non-headless Playwright UI flow pass for multi-passenger pools & flight delays. |
| **Phase 3** | **Pre-Landing Dispatch, Safety Suite & Split Payments** | Pre-assigned Driver & Vehicle details, Airport Pickup Bay guidance, Offline-ready Boarding Card, Co-passenger privacy-masked status, Live Trip Tracking simulation, Trip Sharing link, SOS escalation modal, Boarding OTP, Route-weighted Fair Fare Split, Cancellations & Itemized Receipt. | Non-headless Playwright E2E passes for dispatch, SOS, OTP, split billing & cancellation fallback. |
| **Phase 4** | **Driver / Fleet Partner Portal & Ops Console** | Driver scheduled airport queue, Combined passenger/luggage manifest, Live delay alerts, Multi-stop sequential drop-off workflow, Ops dashboard (occupancy, wait time, backfill). | Non-headless Playwright multi-role E2E validates Driver ↔ Passenger state sync. |
| **Phase 5** | **B2B Partnerships & Full Regression** | Corporate travel policies (auto night-safety rules), Airline/OTA 1-click transfer widget, Hotel concierge booking, Mobile responsiveness & full cross-phase Playwright regression suite. | All Phase 1–5 Playwright specs pass in non-headless mode. |

---

## Phase 1 Detailed Backlog (Current Sprint)

### Epic 1.1: Brand Experience & Passenger Profile
- **US-1.1:** As an arriving traveler, I see Arrivo's core value proposition (*"Land. Collect your luggage. Your shared cab is already arranged."*) and clear 5-step workflow overview.
- **US-1.2:** As a passenger, I can set/verify my profile (Full Name, Phone, Email, KYC Verification Status, Gender/Women-Only Pool eligibility) so co-passengers and drivers can trust verified profiles.

### Epic 1.2: Flight-Aware Ride Intake (PRD Step 1)
- **US-1.3:** As a passenger, I can enter a **PNR number** (e.g., `PNR8842AI`) or **Flight Number** (e.g., `AI-302`, `6E-214`, `UK-835`) to auto-populate arrival airport, terminal, scheduled touchdown time, and flight type (Domestic/International).
- **US-1.4:** As a passenger, I can select my destination corridor & specific drop-off address (e.g., *Gurgaon MG Road*, *Golf Course Road*, *Cyber City*, *South Delhi — Saket*, *Noida Sector 18*).
- **US-1.5:** As a passenger, I can specify **Passenger Count (1–4)** and **Structured Luggage Units** (Cabin bags, Check-in bags, Oversized bags) plus **Preferred Cab Category** (`Economy`, `Sedan`, `SUV`, `Luxury`).
- **US-1.6:** As a passenger, I receive real-time validation if my party size or luggage volume exceeds the chosen cab category's capacity, with 1-click upgrade suggestions (e.g., Economy → Sedan or SUV).

### Epic 1.3: Dynamic Arrival ETA & Upfront Pricing Preview
- **US-1.7:** As a passenger, the system calculates my **Expected Curbside Ready Time** based on flight touchdown time + terminal/luggage deplaning buffer (e.g., +15 min cabin-only domestic, +30 min with check-in bags, +45 min international).
- **US-1.8:** As a passenger, I see an upfront fare breakdown comparing:
  - **Solo Cab Benchmark**
  - **Estimated Pooled Share** (projected 2-rider and 3-rider split)
  - **Guaranteed Maximum Fare** (price protection cap)
- **US-1.9:** As a passenger, I can confirm and persist my pre-landing ride request and view/manage my upcoming bookings list (persisted on the backend across page reloads).
