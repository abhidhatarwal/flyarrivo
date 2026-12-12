import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.DB_PATH = './data/unit-test-phase5-db.json';
process.env.DISABLE_REMOTE_GEO = '1';

const { resetStore } = await import('../../src/data/store.mjs');
const { signUpUser, updateProfile } = await import('../../src/services/profileService.mjs');
const { buildQuote } = await import('../../src/services/bookingService.mjs');
const {
  evaluateCorporatePolicyForEmail,
  upsertCorporatePolicy
} = await import('../../src/services/b2bService.mjs');

test.beforeEach(() => {
  resetStore();
});

test.after(() => {
  const p = path.resolve(process.cwd(), './data/unit-test-phase5-db.json');
  if (fs.existsSync(p)) fs.unlinkSync(p);
});

test('Phase 5: Explicit corporate policy enforces Women-Only at night when configured', () => {
  const user = signUpUser({
    fullName: 'Corporate Flyer',
    phone: '+91 98100 77701',
    email: 'corp@globaltech.io',
    gender: 'female',
    password: 'pass123'
  }).data;

  const updated = updateProfile(user.id, { corporateEmail: 'corp@globaltech.io' }).data;
  upsertCorporatePolicy({
    companyName: 'Global Tech',
    domain: 'globaltech.io',
    enforceWomenOnlyAtNight: true
  });

  const pol = evaluateCorporatePolicyForEmail(updated.corporateEmail, true);
  assert.equal(pol.companyName, 'Global Tech');
  assert.equal(pol.nightSafetyEnforced, true);

  const quote = buildQuote({
    airportCode: 'DEL',
    destinationLabel: 'MG Road, Gurgaon',
    flightNumber: 'EK-512',
    scheduledArrivalTime: '22:15',
    vehicleCategory: 'sedan',
    womenOnly: false
  }, updated);
  assert.equal(quote.status, 200);
  assert.equal(quote.data.womenOnly, true);
});
