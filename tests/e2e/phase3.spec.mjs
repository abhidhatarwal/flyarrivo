import { test, expect } from '@playwright/test';

test.describe('Vayora Link Phase 3 — Passenger PIN Display, Safety SOS, Payment & Admin Ops (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();

    await request.post('/api/auth/signin', {
      data: { identifier: 'admin@vayoralink.live', password: 'admin123' }
    });
    await request.post('/api/admin/flights', {
      data: {
        flightNumber: 'EK-512',
        airline: 'Emirates',
        origin: 'DXB (Dubai)',
        airportCode: 'DEL',
        terminal: 'T3',
        flightType: 'international',
        scheduledArrivalTime: '02:10'
      }
    });
    await request.post('/api/auth/signout');

    // Register a real Driver Partner so dispatch can auto-assign a live driver
    await request.post('/api/auth/signup', {
      data: {
        role: 'driver',
        fullName: 'Rajesh Driver',
        phone: '+91 98100 77412',
        email: 'rajesh.drv@vayoralink.live',
        airportCode: 'DEL',
        vehicleCategory: 'sedan',
        vehicleModel: 'Maruti Dzire Tour S',
        licensePlate: 'DL 1Z C 4821',
        password: 'driver123'
      }
    });
    await request.post('/api/auth/signout');
  });

  test('Passenger signs up, books ride, sees PIN only, shares trip, triggers SOS, pays & Admin manages ops', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('open-profile-btn').click();

    await page.getByTestId('tab-signup').click();
    await page.getByTestId('signup-email-input').fill('kabir.sharma@example.com');
    await page.getByTestId('signup-send-otp-btn').click();
    await expect(page.getByTestId('signup-otp-box')).toBeVisible();
    const kabirOtp = await (await page.request.get('/api/test/last-otp?email=kabir.sharma@example.com')).json();
    await page.getByTestId('signup-otp-input').fill(kabirOtp.code);
    await page.getByTestId('signup-verify-otp-btn').click();
    await expect(page.getByTestId('signup-step-details')).toBeVisible();
    await page.getByTestId('signup-name-input').fill('Kabir Sharma');
    await page.getByTestId('signup-phone-input').fill('+91 98100 44210');
    await page.getByTestId('signup-password-input').fill('pass123');
    await page.getByTestId('signup-submit-btn').click();

    await page.getByTestId('save-profile-btn').click();

    await page.getByTestId('flight-query-input').fill('EK-512');
    await page.getByTestId('lookup-btn').click();
    await expect(page.getByTestId('flight-lookup-banner')).toContainText('Emirates');
    await page.getByTestId('destination-search-input').fill('MG Road, Gurgaon');
    await page.getByTestId('next-page-btn').click();

    await page.getByTestId('confirm-drop-btn').click();
    await page.getByTestId('confirm-booking-btn').click();

    await expect(page.getByTestId('page-3-pool')).toBeVisible();
    await expect(page.getByTestId('dispatch-card')).toBeVisible();

    await expect(page.getByTestId('otp-input')).toHaveCount(0);
    await expect(page.getByTestId('verify-otp-btn')).toHaveCount(0);
    await expect(page.getByTestId('pool-new-ride-btn')).toHaveCount(0);
    await expect(page.getByTestId('pool-profile-btn')).toHaveCount(0);

    const pin = (await page.getByTestId('boarding-otp-display').innerText()).trim();
    expect(pin).toMatch(/^\d{4}$/);

    await page.getByTestId('share-trip-btn').click();
    await expect(page.getByTestId('share-link-box')).toContainText('vayoralink.live/track/');

    await page.getByTestId('sos-btn').click();
    await expect(page.getByTestId('sos-alert-box')).toContainText('SOS Alert');

    // Last step: Dedicated Payment page (Step 4)
    await page.getByTestId('go-to-payment-btn').click();
    await expect(page.getByTestId('page-4-payment')).toBeVisible();
    await page.getByTestId('pay-method-select').selectOption('card');
    await page.getByTestId('pay-btn').click();
    await expect(page.getByTestId('payment-status-pill')).toHaveText('PAID');
    await expect(page.getByTestId('receipt-box')).toContainText('INV-');
    await expect(page.getByTestId('receipt-box')).toContainText('CARD');

    await page.getByTestId('bnav-rides').click();
    await expect(page.getByTestId('page-rides')).toBeVisible();
    await expect(page.getByTestId('bookings-count')).toHaveText('1');
    await expect(page.getByTestId('bookings-list')).not.toContainText('AI Pool');
    await expect(page.getByTestId('bookings-list')).toContainText('Track');

    await page.getByTestId('bnav-account').click();
    await page.getByTestId('signout-btn').click();

    await page.getByTestId('open-profile-btn').click();
    await page.getByTestId('signin-identifier-input').fill('admin@vayoralink.live');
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
