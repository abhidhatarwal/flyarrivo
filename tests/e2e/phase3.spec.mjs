import { test, expect } from '@playwright/test';

test.describe('Arrivo Phase 3 — Cab Dispatch, OTP, Safety SOS, Fair Split Payment & Admin Operations (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();
  });

  test('Passenger completes Phase 3 dispatch, OTP boarding, live trip, share, SOS, payment & Admin resolves operations', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('hero-get-started-btn').click();

    // Sign in as passenger Aarav
    await page.getByTestId('signin-identifier-input').fill('aarav.sharma@example.com');
    await page.getByTestId('signin-password-input').fill('arrivo123');
    await page.getByTestId('signin-submit-btn').click();

    await page.getByTestId('flight-query-input').fill('AI-302');
    await page.getByTestId('lookup-btn').click();
    await page.getByTestId('destination-search-input').fill('MG Road, Gurgaon');
    await page.getByTestId('next-page-btn').click();

    await page.getByTestId('confirm-drop-btn').click();
    await page.getByTestId('confirm-booking-btn').click();

    // Phase 3: Assigned Driver & Boarding OTP
    await expect(page.getByTestId('dispatch-card')).toBeVisible();
    const otp = (await page.getByTestId('boarding-otp-display').innerText()).trim();
    expect(otp).toMatch(/^\d{4}$/);

    await page.getByTestId('otp-input').fill(otp);
    await page.getByTestId('verify-otp-btn').click();
    await expect(page.getByTestId('trip-stage-pill')).toHaveText('IN TRIP');
    await expect(page.getByTestId('live-trip-bar')).toBeVisible();

    // Share Live Trip & Emergency SOS
    await page.getByTestId('share-trip-btn').click();
    await expect(page.getByTestId('share-link-box')).toContainText('arrivo.app/track/');

    await page.getByTestId('sos-btn').click();
    await expect(page.getByTestId('sos-alert-box')).toContainText('SOS Alert');

    // Fair Split Payment & Receipt
    await page.getByTestId('pay-btn').click();
    await expect(page.getByTestId('payment-status-pill')).toHaveText('PAID');
    await expect(page.getByTestId('receipt-box')).toContainText('INV-');

    // Sign Out and Sign In as Admin to manage operations
    await page.getByTestId('pool-profile-btn').click();
    await page.getByTestId('signout-btn').click();

    await page.getByTestId('open-profile-btn').click();
    await page.getByTestId('signin-identifier-input').fill('admin@arrivo.app');
    await page.getByTestId('signin-password-input').fill('admin123');
    await page.getByTestId('signin-submit-btn').click();

    await expect(page.getByTestId('page-admin')).toBeVisible();
    await expect(page.getByTestId('admin-kpi-bookings')).toHaveText('1');
    await expect(page.getByTestId('admin-kpi-pools')).toHaveText('1');

    // Flights Database tab -> add new flight
    await page.getByTestId('admin-tab-flights').click();
    await page.getByTestId('af-num').fill('AI-999');
    await page.getByTestId('af-airline').fill('Air India');
    await page.getByTestId('af-origin').fill('NRT (Tokyo)');
    await page.getByTestId('af-submit').click();
    await expect(page.getByTestId('admin-panel-flights')).toContainText('AI-999');

    // SOS Incidents tab -> resolve active SOS
    await page.getByTestId('admin-tab-sos').click();
    await expect(page.getByTestId('admin-panel-sos')).toContainText('ACTIVE');
    await page.getByTestId('admin-panel-sos').locator('[data-resolve-sos]').first().click();
    await expect(page.getByTestId('admin-panel-sos')).toContainText('RESOLVED');
  });
});
