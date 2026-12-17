import { test, expect } from '@playwright/test';

test.describe('Vayora Link Phase 4 — About Us, Complaints & Self-Registered Driver Partner Portal (Non-Headless)', () => {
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
  });

  test('About Us support/complaint submission + Passenger booking -> Driver Partner signup, Accept Ride, OTP boarding & sequential drops', async ({ page }) => {
    await page.goto('/');

    // 1. Open About Us from menu drawer & submit complaint
    await page.getByTestId('menu-open-btn').click();
    await page.getByTestId('drawer-about').click();
    await expect(page.getByTestId('page-about')).toBeVisible();
    await expect(page.getByTestId('customer-care-card')).toContainText('1800-112-900');
    await expect(page.getByTestId('customer-care-card')).toContainText('care@vayoralink.live');
    await expect(page.getByTestId('customer-care-card')).toContainText('info@vayoralink.live');

    await page.getByTestId('cmp-category').selectOption('Ride Experience');
    await page.getByTestId('cmp-subject').fill('Bay signage clarity');
    await page.getByTestId('cmp-details').fill('Need brighter sign near Pillar 14 at DEL T3.');
    await page.getByTestId('cmp-submit-btn').click();
    await expect(page.getByTestId('cmp-feedback')).toContainText('CMP-');
    await expect(page.getByTestId('complaints-list')).toContainText('Bay signage clarity');

    // 2. Passenger starts Book Ride -> Drop Pin -> Signs Up at Checkout -> Driver awaits
    await page.getByTestId('menu-open-btn').click();
    await page.getByTestId('drawer-book').click();
    await expect(page.getByTestId('page-1')).toBeVisible();
    await page.getByTestId('flight-query-input').fill('EK-512');
    await page.getByTestId('lookup-btn').click();
    await expect(page.getByTestId('flight-lookup-banner')).toContainText('Emirates');
    await page.getByTestId('destination-search-input').fill('MG Road, Gurgaon');
    await page.getByTestId('next-page-btn').click();

    await expect(page.getByTestId('page-2')).toBeVisible();
    await page.getByTestId('confirm-drop-btn').click();
    await page.getByTestId('confirm-booking-btn').click();

    await expect(page.getByTestId('page-auth')).toBeVisible();
    await page.getByTestId('tab-signup').click();
    await page.getByTestId('signup-email-input').fill('devika@example.com');
    await page.getByTestId('signup-send-otp-btn').click();
    await expect(page.getByTestId('signup-otp-box')).toBeVisible();
    const devikaOtp = await (await page.request.get('/api/test/last-otp?email=devika@example.com')).json();
    await page.getByTestId('signup-otp-input').fill(devikaOtp.code);
    await page.getByTestId('signup-verify-otp-btn').click();
    await expect(page.getByTestId('signup-step-details')).toBeVisible();
    await page.getByTestId('signup-name-input').fill('Devika Rao');
    await page.getByTestId('signup-phone-input').fill('+91 98100 33333');
    await page.getByTestId('signup-password-input').fill('pass123');
    await page.getByTestId('signup-submit-btn').click();
    await page.getByTestId('save-profile-btn').click();

    await expect(page.getByTestId('page-3-pool')).toBeVisible();
    await expect(page.getByTestId('driver-details-box')).toContainText('Awaiting Online Driver');

    // Sign out passenger
    await page.getByTestId('bnav-account').click();
    await page.getByTestId('signout-btn').click();

    // 3. Real Driver Partner signs up via Sign Up form
    await page.getByTestId('open-profile-btn').click();
    await page.getByTestId('tab-signup').click();
    await page.getByTestId('signup-email-input').fill('vikram.drv@vayoralink.live');
    await page.getByTestId('signup-send-otp-btn').click();
    await expect(page.getByTestId('signup-otp-box')).toBeVisible();
    const drvOtp = await (await page.request.get('/api/test/last-otp?email=vikram.drv@vayoralink.live')).json();
    await page.getByTestId('signup-otp-input').fill(drvOtp.code);
    await page.getByTestId('signup-verify-otp-btn').click();
    await expect(page.getByTestId('signup-step-details')).toBeVisible();
    await page.getByTestId('signup-role-select').selectOption('driver');
    await page.getByTestId('signup-name-input').fill('Vikram Singh');
    await page.getByTestId('signup-phone-input').fill('+91 98100 88888');
    await page.getByTestId('signup-airport-input').fill('DEL');
    await page.getByTestId('signup-vehicle-model-input').fill('Toyota Innova Crysta');
    await page.getByTestId('signup-license-plate-input').fill('DL 1Z D 9042');
    await page.getByTestId('signup-password-input').fill('drv123');
    await page.getByTestId('signup-submit-btn').click();

    // Driver lands on Driver Portal -> Accepts waiting ride -> Arrives at bay -> OTP boarding -> Sequential drops
    await expect(page.getByTestId('page-driver')).toBeVisible();
    const firstPoolCard = page.locator('[data-testid^="driver-pool-"]').first();
    await expect(firstPoolCard).toBeVisible();

    const poolTestId = await firstPoolCard.getAttribute('data-testid');
    const poolId = poolTestId.replace('driver-pool-', '');

    await page.getByTestId(`drv-accept-${poolId}`).click();
    await expect(page.getByTestId(`drv-bay-${poolId}`)).toBeVisible();

    await page.getByTestId(`drv-bay-${poolId}`).click();
    await expect(firstPoolCard).toContainText('At Pickup Bay');

    const otpPlaceholder = await page.getByTestId(`drv-otp-input-${poolId}`).getAttribute('placeholder');
    const otpCode = otpPlaceholder.match(/\d{4}/)[0];
    await page.getByTestId(`drv-otp-input-${poolId}`).fill(otpCode);
    await page.getByTestId(`drv-board-${poolId}`).click();
    await expect(page.getByTestId(`driver-stage-${poolId}`)).toHaveText('IN TRIP');

    for (let i = 0; i < 4; i++) {
      const dropBtn = page.getByTestId(`drv-drop-${poolId}`);
      if (await dropBtn.isVisible()) {
        await dropBtn.click();
      } else {
        break;
      }
    }
    await expect(page.getByTestId(`driver-stage-${poolId}`)).toHaveText('COMPLETED');
  });
});
