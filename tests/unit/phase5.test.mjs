import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.DB_PATH = './data/unit-test-phase5-db.json';
process.env.DISABLE_REMOTE_GEO = '1';

const { resetStore } = await import('../../src/data/store.mjs');
const { signInUser, updateProfile } = await import('../../src/services/profileService.mjs');
const { buildQuote } = await import('../../src/services/bookingService.mjs');
const {
  evaluateCorporatePolicyForEmail,
  upsertCorporatePolicy,
  getAirlineTransferOffer,
  createHotelConciergeTransfer
} = await import('../../src/services/b2bService.mjs');
const { getAdminOverview } = await import('../../src/services/adminService.mjs');

test.beforeEach(() => {
  resetStore();
});

test.after(() => {
  const p = path.resolve(process.cwd(), './data/unit-test-phase5-db.json');
  if (fs.existsSync(p)) fs.unlinkSync(p);
});

test('Phase 5: Corporate policy auto-enforces Women-Only at night', () => {
  const user = signInUser({ identifier: 'aarav.sharma@example.com', password: 'arrivo123' }).data;
  const updated = updateProfile(user.id, { corporateEmail: 'aarav@acme.com' }).data;

  const pol = evaluateCorporatePolicyForEmail(updated.corporateEmail, true);
  assert.equal(pol.companyName, 'Acme Corp India');
  assert.equal(pol.nightSafetyEnforced, true);

  const quote = buildQuote({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'AI-302',
    scheduledArrivalTime: '22:15',
    vehicleCategory: 'sedan',
    womenOnly: false
  }, updated);
  assert.equal(quote.status, 200);
  assert.equal(quote.data.womenOnly, true);

  const newPol = upsertCorporatePolicy({ companyName: 'Global Tech', domain: 'globaltech.io' });
  assert.equal(newPol.status, 200);
});

test('Phase 5: Airline PNR bundle offer & Hotel Concierge transfer dispatch', async () => {
  const offer = await getAirlineTransferOffer('PNR8842AI');
  assert.equal(offer.status, 200);
  assert.equal(offer.data.flight.flightNumber, 'AI-302');
  assert.ok(offer.data.estimatedPooledFare < offer.data.soloBenchmarkFare);

  const concierge = await createHotelConciergeTransfer({
    hotelName: 'The Oberoi Gurgaon',
    guestName: 'Vikramaditya Sen',
    flightQuery: 'AI-302'
  });
  assert.equal(concierge.status, 201);
  assert.equal(concierge.data.dispatchRecord.hotelName, 'The Oberoi Gurgaon');

  const overview = getAdminOverview();
  assert.equal(overview.b2bDispatches.length, 1);
  assert.equal(overview.bookings.length, 1);
});
