import { test, expect } from '@playwright/test';

test.describe('Arrivo Phase 3 — Passenger PIN Display (No OTP Input), Safety SOS, Payment & Admin Ops (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();
  });

  test('Passenger sees PIN only (no OTP input & no footer profile/new-ride buttons), shares trip, triggers SOS, pays & Admin manages ops', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('hero-get-started-btn').click();

    await page.getByTestId('signin-identifier-input').fill('aarav.sharma@example.com');
    await page.getByTestId('signin-password-input').fill('arrivo123');
    await page.getByTestId('signin-submit-btn').click();

    await page.getByTestId('flight-query-input').fill('AI-302');
    await page.getByTestId('lookup-btn').click();
    await page.getByTestId('destination-search-input').fill('MG Road, Gurgaon');
    await page.getByTestId('next-page-btn').click();

    await page.getByTestId('confirm-drop-btn').click();
    await page.getByTestId('confirm-booking-btn').click();

    await expect(page.getByTestId('page-3-pool')).toBeVisible();
    await expect(page.getByTestId('dispatch-card')).toBeVisible();

    // Passenger MUST NOT have OTP input box or footer New Ride / My Rides & Profile buttons
    await expect(page.getByTestId('otp-input')).toHaveCount(0);
    await expect(page.getByTestId('verify-otp-btn')).toHaveCount(0);
    await expect(page.getByTestId('pool-new-ride-btn')).toHaveCount(0);
    await expect(page.getByTestId('pool-profile-btn')).toHaveCount(0);

    // Read-only PIN is displayed for passenger to share with driver
    const pin = (await page.getByTestId('boarding-otp-display').innerText()).trim();
    expect(pin).toMatch(/^\d{4}$/);

    // Share Live Trip & Emergency SOS
    await page.getByTestId('share-trip-btn').click();
    await expect(page.getByTestId('share-link-box')).toContainText('arrivo.app/track/');

    await page.getByTestId('sos-btn').click();
    await expect(page.getByTestId('sos-alert-box')).toContainText('SOS Alert');

    // Fair Split Payment & Receipt
    await page.getByTestId('pay-btn').click();
    await expect(page.getByTestId('payment-status-pill')).toHaveText('PAID');
    await expect(page.getByTestId('receipt-box')).toContainText('INV-');

    // Check My Rides via Bottom Nav (no 'AI Pool' label shown)
    await page.getByTestId('bnav-rides').click();
    await expect(page.getByTestId('page-rides')).toBeVisible();
    await expect(page.getByTestId('bookings-count')).toHaveText('1');
    await expect(page.getByTestId('bookings-list')).not.toContainText('AI Pool');
    await expect(page.getByTestId('bookings-list')).toContainText('Track');

    // Sign Out via Account Bottom Nav -> Sign In as Admin
    await page.getByTestId('bnav-account').click();
    await page.getByTestId('signout-btn').click();

    await page.getByTestId('open-profile-btn').click();
    await page.getByTestId('signin-identifier-input').fill('admin@arrivo.app');
    await page.getByTestId('signin-password-input').fill('admin123');
    await page.getByTestId('signin-submit-btn').click();

    await expect(page.getByTestId('page-admin')).toBeVisible();
    await expect(page.getByTestId('admin-kpi-bookings')).toHaveText('1');
    await expect(page.getByTestId('admin-tab-b2b')).toHaveCount(0);

    await page.getByTestId('admin-tab-flights').click();
    await page.getByTestId('af-num').fill('AI-999');
    await page.getByTestId('af-airline').fill('Air India');
    await page.getByTestId('af-origin').fill('NRT (Tokyo)');
    await page.getByTestId('af-submit').click();
    await expect(page.getByTestId('admin-panel-flights')).toContainText('AI-999');

    await page.getByTestId('admin-tab-sos').click();
    await page.getByTestId('admin-panel-sos').locator('[data-resolve-sos]').first().click();
    await expect(page.getByTestId('admin-panel-sos')).toContainText('RESOLVED');
  });
});
