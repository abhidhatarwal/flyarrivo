import { test, expect } from '@playwright/test';

test.describe('Arrivo Phase 4 — About Us, Customer Care, Complaints & Driver Portal (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();
  });

  test('About Us support/complaint submission + Passenger booking -> Driver Portal OTP boarding & sequential drops', async ({ page }) => {
    await page.goto('/');

    // 1. Open About Us from slide-out menu drawer & check Customer Care + Team
    await page.getByTestId('menu-open-btn').click();
    await page.getByTestId('drawer-about').click();
    await expect(page.getByTestId('page-about')).toBeVisible();
    await expect(page.getByTestId('customer-care-card')).toContainText('1800-112-900');
    await expect(page.getByTestId('customer-care-card')).toContainText('support@arrivo.app');

    // Submit a support complaint
    await page.getByTestId('cmp-category').selectOption('Ride Experience');
    await page.getByTestId('cmp-subject').fill('Bay signage clarity');
    await page.getByTestId('cmp-details').fill('Need brighter sign near Pillar 14 at DEL T3.');
    await page.getByTestId('cmp-submit-btn').click();
    await expect(page.getByTestId('cmp-feedback')).toContainText('CMP-');
    await expect(page.getByTestId('complaints-list')).toContainText('Bay signage clarity');

    // 2. Book a ride as passenger so Driver Portal has an active dispatched pool
    await page.getByTestId('menu-open-btn').click();
    await page.getByTestId('drawer-book').click();
    await expect(page.getByTestId('page-auth')).toBeVisible();
    await page.getByTestId('signin-identifier-input').fill('aarav.sharma@example.com');
    await page.getByTestId('signin-password-input').fill('arrivo123');
    await page.getByTestId('signin-submit-btn').click();

    await expect(page.getByTestId('page-1')).toBeVisible();
    await page.getByTestId('flight-query-input').fill('AI302');
    await page.getByTestId('lookup-btn').click();
    await page.getByTestId('destination-search-input').fill('MG Road, Gurgaon');
    await page.getByTestId('next-page-btn').click();

    await expect(page.getByTestId('page-2')).toBeVisible();
    await page.getByTestId('confirm-drop-btn').click();
    await page.getByTestId('confirm-booking-btn').click();
    await expect(page.getByTestId('page-3-pool')).toBeVisible();

    // Sign out via Profile
    await page.getByTestId('bnav-account').click();
    await page.getByTestId('signout-btn').click();

    // 3. Sign in as Driver Partner (driver@arrivo.app / driver123)
    await page.getByTestId('open-profile-btn').click();
    await expect(page.getByTestId('page-auth')).toBeVisible();
    await page.getByTestId('signin-identifier-input').fill('driver@arrivo.app');
    await page.getByTestId('signin-password-input').fill('driver123');
    await page.getByTestId('signin-submit-btn').click();

    await expect(page.getByTestId('page-driver')).toBeVisible();
    const firstPoolCard = page.locator('[data-testid^="driver-pool-"]').first();
    await expect(firstPoolCard).toBeVisible();

    const poolTestId = await firstPoolCard.getAttribute('data-testid');
    const poolId = poolTestId.replace('driver-pool-', '');

    // Driver arrives at pickup bay
    await page.getByTestId(`drv-bay-${poolId}`).click();
    await expect(firstPoolCard).toContainText('At Pickup Bay');

    // Extract OTP hint from placeholder & verify OTP boarding
    const otpPlaceholder = await page.getByTestId(`drv-otp-input-${poolId}`).getAttribute('placeholder');
    const otpCode = otpPlaceholder.match(/\d{4}/)[0];
    await page.getByTestId(`drv-otp-input-${poolId}`).fill(otpCode);
    await page.getByTestId(`drv-board-${poolId}`).click();
    await expect(page.getByTestId(`driver-stage-${poolId}`)).toHaveText('IN TRIP');

    // Complete sequential drops until COMPLETED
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
