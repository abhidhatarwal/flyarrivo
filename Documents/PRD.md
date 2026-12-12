# Product Requirements Document (PRD): Arrivo

**Source Document:** [Arrivo.pdf](file:///Users/abhishekdhatarwal/Documents/Apps/Arrivo/Documents/Arrivo.pdf)  
**Product Name:** Arrivo  
**Document Status:** Draft v1.0  
**Last Updated:** 2026-12-11  

---

## 1. Executive Summary

**Arrivo** is an AI-powered airport cab-pooling platform that automatically connects passengers arriving at the same airport who are travelling in the same direction or to nearby destinations. Instead of each arriving traveller booking an individual cab or waiting in long taxi queues after collecting luggage, Arrivo groups compatible passengers based on flight arrival time, destination corridor, passenger count, luggage volume, and preferred vehicle category—pre-arranging a shared cab around their landing time.

**Core Customer Proposition:**  
> *"Land. Collect your luggage. Your shared cab is already arranged."*

---

## 2. Objectives & Key Benefits

| Objective | Description | Target Impact |
| :--- | :--- | :--- |
| **Lower Cab Fares** | Divide ride costs fairly across co-passengers heading along the same route/corridor. | 35%–60% lower fare per passenger vs. solo airport cab |
| **Faster Allocation & Reduced Waiting** | Pre-match pools and pre-assign drivers based on live flight arrival times rather than post-baggage booking. | Near-zero post-baggage booking wait time |
| **Safer Late-Night Travel** | Built-in passenger/driver KYC, live tracking, trip sharing, SOS, and dedicated women-friendly pools. | High trust & safety score for night arrivals |
| **Flexible Vehicle Tiers** | Support Economy, Sedan, SUV, and Luxury vehicle preferences. | Choice across budget and premium travelers |
| **Higher Fleet Utilization & Sustainability** | Consolidate overlapping airport-to-city trips into fewer vehicles, reducing empty trips, congestion, and emissions. | Higher passenger-per-cab ratio at airport bays |

---

## 3. Target User Personas

1. **Cost-Conscious Solo & Frequent Flyers** — Domestic/international arrivals looking to save on expensive airport transfers without sacrificing comfort or convenience.
2. **Late-Night & Safety-Focused Travelers (including Solo Women Travelers)** — Passengers arriving during off-peak/night hours who prioritize verified co-passengers, vetted drivers, live trip sharing, and women-friendly pool options.
3. **Premium / Business Travelers** — Flyers preferring Sedan, SUV, or Luxury vehicles who still value pre-arranged pickups and corporate-expensed shared rides.
4. **Drivers & Fleet Operators (Supply Side)** — Commercial airport-permitted cab operators seeking pre-scheduled, high-utilization trips with predictable pickup windows.
5. **B2B / Enterprise Partners** — Airlines, hotels, OTAs/travel agencies, and corporate travel desks offering pre-arranged arrival transfers.

---

## 4. End-to-End User Flow

```
[Step 1: Intake] ──▶ [Step 2: AI Matching] ──▶ [Step 3: Pool Creation] ──▶ [Step 4: Pre-Landing Dispatch] ──▶ [Step 5: Fair Split & Pay]
Enter PNR/Flight,    Match airport, ETA,       Group riders along          Pre-assign cab around ETA;        Each passenger pays
Airport, Dropoff,    direction/corridor,       optimal drop sequence       auto-adjust if flight delays     route-weighted share
Pax, Luggage, Tier   luggage & vehicle tier
```

**Reference Scenario (from concept brief):**  
Flight `AI-302` arriving at **Delhi Airport → Gurgaon**:  
- **Passenger A:** Gurgaon MG Road  
- **Passenger B:** Golf Course Road  
- **Passenger C:** Cyber City  
All three are grouped into a single SUV/Sedan pool with sequential drop-offs along the Gurgaon corridor.

---

## 5. Functional Requirements

### FR-1: Onboarding, Verification & Safety Profile
- **FR-1.1 User Registration:** Phone/email OTP authentication with optional corporate/airline SSO.
- **FR-1.2 Passenger Verification (KYC):** Mandatory lightweight identity verification (e.g., government ID / DigiLocker / selfie or verified payment + PNR match) before joining shared pools so every co-passenger is verified.
- **FR-1.3 Women-Friendly Pool Preference:** Female passengers can opt into **Women-Only Pools** (verified female co-passengers; prioritized female driver availability where fleet supply permits).

### FR-2: Flight-Aware Ride Intake (Step 1)
Passengers must be able to schedule a ride before departure or prior to landing via:
- **FR-2.1 Flight Input:** PNR number (auto-extracting flight number, airport, scheduled arrival, and passenger name match where supported) OR manual Flight Number + Travel Date.
- **FR-2.2 Arrival Airport & Terminal:** Auto-populated from flight data, editable if needed.
- **FR-2.3 Destination Address:** Map pin / autocomplete drop-off address.
- **FR-2.4 Party & Luggage Details:**
  - Number of passengers (1–4 per booking, subject to pool capacity).
  - Luggage requirement broken into structured units (e.g., Cabin/Small bags, Check-in/Large bags, Oversized items).
- **FR-2.5 Preferred Cab Category:** Selectable tiers: **Economy**, **Sedan**, **SUV**, **Luxury**.
- **FR-2.6 Pool Preferences:** Willingness to wait window (e.g., 10 / 20 / 30 min max post-baggage), Women-Only Pool toggle, and Solo-Fallback consent (what happens if no match is found).

### FR-3: Flight Tracking & Expected Arrival Estimation
- **FR-3.1 Live Flight Status Integration:** Ingest real-time flight schedules, takeoff status, en-route ETA, actual touchdown time, and baggage belt/terminal info via aviation data feeds.
- **FR-3.2 Dynamic Pickup Window Calculation:** Compute `Expected Curbside Ready Time = Estimated Touchdown + Deplaning & Baggage Buffer` (adjusted dynamically by terminal, domestic vs. international arrival, and whether the passenger has check-in luggage).
- **FR-3.3 Delay Propagation:** Automatically shift the passenger's pickup window when a flight is delayed or early, triggering pool re-evaluation if the delay exceeds the pool tolerance window.

### FR-4: AI Pool Matching Engine (Steps 2 & 3)
- **FR-4.1 Hard Constraints (Must Satisfy):**
  1. Same arrival airport (and compatible terminal pickup zone).
  2. Overlapping curbside-ready time window (within configurable max wait threshold, e.g., ≤ 20–30 minutes).
  3. Combined passenger count ≤ vehicle seating capacity.
  4. Combined luggage units ≤ vehicle trunk capacity matrix (defined per Economy, Sedan, SUV, Luxury).
  5. Compatible cab category (or explicit passenger opt-in to upgrade/downgrade).
  6. Safety constraints (e.g., Women-Only pool rules strictly enforced).
- **FR-4.2 Priority Matching Hierarchy:** The matching engine must score and rank candidate pools using the following ordered priority tiers:
  1. **Same flight** (highest synchronization, identical touchdown/delays).
  2. **Same / nearby landing time** (cross-flight matching within tight arrival window).
  3. **Same destination** (identical drop-off locality/landmark).
  4. **Same route / corridor** (linear progression along an arterial highway/corridor, e.g., Airport → Cyber City → MG Road → Golf Course Road).
  5. **Nearby destination** (bounded detour radius/time penalty).
- **FR-4.3 Detour & Sequencing Guardrails:**
  - Optimize drop-off order using Travelling Salesperson / Shortest Corridor Sequence.
  - Enforce a maximum detour cap (e.g., no passenger's trip duration increases by more than +25% or +20 mins compared to a direct ride).
- **FR-4.4 Dynamic Re-Pooling:** Continuously re-optimize pools until pool lock-in (e.g., 45–60 mins before touchdown or upon flight departure) to handle late bookings, cancellations, and flight delays.

### FR-5: Pre-Landing Cab Dispatch & Airport Pickup (Step 4)
- **FR-5.1 Pre-Assignment:** Assign driver and vehicle before or around flight landing so passengers receive driver/vehicle details immediately upon turning off airplane mode.
- **FR-5.2 Automatic Delay Adjustment:** If an inbound flight is delayed before dispatch lock-in, automatically reschedule driver arrival or reassign to an updated pool without manual passenger rebooking.
- **FR-5.3 Airport Pickup Zone Guidance:** Provide terminal-specific walking directions, designated Arrivo/commercial pickup bay numbers, and driver live location on arrival.
- **FR-5.4 In-Pool Coordination & Privacy:** Allow passengers in a locked pool to view co-passenger first names/verified badges and pickup status (e.g., *"Landed"*, *"At Baggage Claim"*, *"At Pickup Bay"*) without exposing co-passengers' exact home/drop-off addresses or phone numbers.

### FR-6: Fare Estimation & Split Payment (Step 5)
- **FR-6.1 Upfront Price Range / Cap:** At booking, show the passenger:
  - Guaranteed **Maximum Fare** (worst-case if pool doesn't fill or solo fallback applies).
  - **Estimated Pooled Fare** (based on 2-way or 3-way split).
- **FR-6.2 Fair Fare-Splitting Algorithm:** Divide total trip fare + airport pickup fees/tolls proportionally based on each passenger's solo-equivalent distance/route contribution and occupancy overlap—not blindly equal if one rider travels 5 km and another travels 30 km.
- **FR-6.3 Payment Methods:** Cards, UPI/digital wallets, corporate billing accounts, and pre-authorization holds released/settled upon trip completion.
- **FR-6.4 Individual Receipts:** Generate itemized invoices per booking (including GST/tax breakdown for corporate expense reimbursement).

### FR-7: Night-Time & In-Trip Safety Suite
Mandatory safety features (elevated prominently for night arrivals, e.g., 9:00 PM – 6:00 AM, and available 24/7):
- **FR-7.1 Verified Drivers:** Background checks, commercial license validation, and real-time selfie/shift verification.
- **FR-7.2 Pre-Pickup Transparency:** Driver name, photo, rating, vehicle model, license plate, and OTP/PIN start code pushed before pickup.
- **FR-7.3 Live Trip Tracking:** Real-time GPS route monitoring with automated anomaly detection (unexpected stops or major route deviations).
- **FR-7.4 Trip Sharing:** One-tap live tracking link shareable with family/friends via SMS/WhatsApp/link.
- **FR-7.5 Emergency / SOS Button:** Persistent in-app SOS triggering immediate 24/7 safety operations escalation, live audio/location snapshot, and optional local emergency services dispatch.
- **FR-7.6 Verified Fellow Passengers:** Visual "ID Verified" badge for all co-passengers in the pool.
- **FR-7.7 Women-Friendly Pooling:** Dedicated Women-Only pooling mode with strict matching enforcement.

### FR-8: Cancellations, No-Shows & Fallbacks
- **FR-8.1 Free Cancellation Window:** Allow free cancellation prior to pool lock-in (e.g., up to 2 hours before scheduled arrival).
- **FR-8.2 Late Cancellation & No-Show Policy:** Graduated cancellation fee after cab assignment; automatic removal of no-show passengers after the grace period (e.g., 10–15 mins past agreed bay ready time) so co-passengers are not stranded.
- **FR-8.3 Pool Re-Balancing Protection:** If one passenger cancels or their flight is heavily delayed after lock-in, remaining passengers' fares must be price-protected (never abruptly spiked above their quoted Max Fare) while the system attempts an instant backfill from nearby arrivals.

### FR-9: Driver & Fleet Partner Application Requirements
- **FR-9.1 Scheduled Airport Queue:** View pre-assigned pool manifest (number of passengers, total luggage count, terminal bay, flight ETAs).
- **FR-9.2 Live Flight Delay Alerts:** Automatic shift notifications if a flight is delayed, eliminating wasted curb wait time.
- **FR-9.3 Multi-Stop Navigation & OTP Verification:** Guided sequential drop-offs with per-passenger boarding OTP and drop confirmation.

### FR-10: B2B & Enterprise Integrations
- **FR-10.1 Corporate Accounts:** Centralized billing, employee travel policies (e.g., Sedan/SUV only, Women-Only default at night), and expense reporting.
- **FR-10.2 Partner Booking APIs / Widgets:** White-label or deep-linked booking integration for airlines (post-booking confirmation page), hotels (airport arrival concierge), and OTAs/travel companies.

---

## 6. Challenges & Risk Mitigation Matrix

Directly addressing the operational risks identified in the concept brief:

| Challenge (from Brief) | Product & Operational Mitigation |
| :--- | :--- |
| **1. Passenger Availability** | Start with high-density airport-to-CBD corridors (e.g., Delhi Airport → Gurgaon/Noida); enable cross-flight matching within 20–30 min windows; offer guaranteed Max Fare with seamless solo-cab fallback or B2B airline/hotel demand seeding. |
| **2. Flight Delays** | Real-time aviation telemetry updates pickup ETA automatically; split-window re-matching moves delayed passengers into later pools while protecting unaffected pool members. |
| **3. Destination Variations** | Corridor-based clustering + strict detour cap (≤ 25% time/distance overhead) + distance-weighted fare splitting so short-trip riders don't subsidize far-off drops. |
| **4. Waiting for Co-Passengers** | Account for check-in vs. cabin baggage in readiness ETA; enforce strict max wait time (e.g., 15–20 mins at bay) and clear countdown timers; offer instant solo-upgrade or split if a co-passenger misses the window. |
| **5. Trust & Safety** | Mandatory passenger & driver verification, masked contact info, hidden exact drop-off addresses between riders, OTP boarding, live tracking, SOS, trip sharing, and Women-Only pools. |
| **6. Luggage** | Standardized luggage unit selector at booking + strict vehicle trunk-space capacity rules inside the AI matcher so oversized/excess bags never overflow the cab. |
| **7. Cancellations** | Pre-auth holds, tiered late-cancellation fees after driver dispatch, real-time backfill matching at the airport, and upfront Max Fare price protection for remaining riders. |
| **8. Airport Regulations** | Geofenced pickup bays compliant with airport authority commercial rules; transparent pass-through of official airport parking/access fees; partnerships with licensed airport fleet operators. |

---

## 7. Business Model & Monetization

| Revenue Stream | Mechanics |
| :--- | :--- |
| **Ride Commission** | Percentage commission taken from total pooled cab fare on every completed booking. |
| **Platform / Convenience Fee** | Fixed or tiered per-passenger booking fee supporting flight tracking, pre-assignment, and safety monitoring. |
| **Corporate Travel Partnerships** | Monthly/per-seat B2B contracts with enterprises for employee airport commutes with consolidated invoicing. |
| **B2B Travel Partnerships** | Revenue-share / affiliate integrations with airlines, hotels, and travel companies bundling Arrivo transfers at flight/hotel checkout. |

---

## 8. Non-Functional Requirements

- **Reliability & Availability:** 99.9% uptime for booking, flight-tracking webhooks, dispatch, and SOS endpoints.
- **Latency:** Matching engine evaluation < 2 seconds for single-ride pool lookup; batch re-optimization cycle every 30–60 seconds.
- **Data Privacy:** Strict masking of co-passenger PII (phone numbers, last names, exact residential addresses) in accordance with regional data protection laws (e.g., DPDP / GDPR).
- **Offline Resilience:** Cache assigned driver, vehicle, pickup bay instructions, and boarding OTP locally on the passenger's device prior to takeoff/landing so details are accessible immediately upon landing even with weak airport cellular signal.

---

## 9. Success Metrics & KPIs

### Acquisition & Conversion
- **Booking-to-Landing Completion Rate:** % of scheduled bookings that convert into completed rides.
- **Pool Match Rate:** % of requests successfully matched with ≥ 1 co-passenger (target: > 70% on launch corridors).

### Experience & Efficiency
- **Post-Baggage Wait Time:** Average minutes from passenger marking "Ready at Bay" to cab departure (target: < 8 minutes).
- **Detour Overhead:** Average % extra travel time vs. direct cab (target: < 20%).
- **Average Savings per Passenger:** % cost reduction vs. baseline solo airport cab fare.
- **Average Occupancy:** Mean passengers per dispatched vehicle (target: ≥ 2.2 pax/cab).

### Safety & Trust
- **Safety Incident Rate:** Zero critical safety incidents; SOS response SLA < 30 seconds.
- **Night-Time & Women-Only Adoption:** % of female/night arrivals utilizing safety features and repeat booking rate.

### Unit Economics
- **Gross Merchandise Value (GMV) & Take Rate** (commission + convenience fee).
- **Cancellation / No-Show Rate:** % of locked pools disrupted by drop-offs.

---

## 10. Phased Rollout Roadmap

### Phase 1: MVP (Single Airport, High-Density Corridors)
- Launch at **1 major airport** (e.g., Delhi IGI) targeting **top 3–5 high-volume destination corridors** (e.g., Gurgaon, South Delhi, Noida).
- Flight Number / PNR intake, live flight delay sync, AI priority matching (same flight + narrow time window), Economy/Sedan/SUV tiers, luggage unit enforcement, pre-landing dispatch, split payment, and core safety suite (verified drivers/riders, OTP, live tracking, trip sharing, SOS, Women-Only toggle).

### Phase 2: Scale & Optimization
- Add **Luxury** tier and multi-terminal cross-flight pooling.
- Launch dynamic backfill matching for last-minute airport walk-ups/cancellations.
- Expand to top 5–10 metro airports and introduce corporate travel portals.

### Phase 3: B2B Ecosystem
- Airline & OTA checkout integrations (1-click transfer add-on from PNR).
- Hotel concierge dispatch dashboards.
- Predictive demand pricing and fleet pre-positioning using historical flight load data.

---

## 11. Open Questions for Discovery

1. **Supply Model:** Will Arrivo launch by partnering with existing licensed airport fleet operators/aggregators or onboarding independent commercial drivers directly?
2. **Airport Bay Access:** Which specific terminal pickup bays / commercial permits are required at the initial launch airport?
3. **PNR Parsing Source:** Will PNR lookup integrate directly via GDS/airline partnerships, email parsing, or start with Flight Number lookup + optional boarding pass scan?
4. **Solo-Fallback Pricing:** When a match isn't found before landing, should the default be automatic conversion to a discounted solo ride, passenger opt-out, or a brief airport wait extension?
