import { test, expect } from '@playwright/test';

test.describe('Arrivo Phases 4 & 5 — Driver Partner Portal & B2B Partnerships (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();
  });

  test('Phase 5 B2B Hotel Concierge & Airline Add-On + Phase 4 Driver Portal OTP boarding & sequential drops', async ({ page }) => {
    await page.goto('/');

    // Phase 5: Open B2B Partners from Home
    await page.getByTestId('open-partners-btn').click();
    await expect(page.getByTestId('page-partners')).toBeVisible();
    await expect(page.getByTestId('b2b-policies-list')).toContainText('Acme Corp India');

    // Airline PNR add-on check
    await page.getByTestId('b2b-pnr-btn').click();
    await expect(page.getByTestId('b2b-airline-offer')).toContainText('AI-302');

    // Hotel Concierge creates real booking + pool + dispatched driver
    await page.getByTestId('hotel-guest-input').fill('Vikramaditya Sen');
    await page.getByTestId('hotel-flight-input').fill('AI-302');
    await page.getByTestId('hotel-dispatch-btn').click();
    await expect(page.getByTestId('hotel-dispatch-result')).toContainText('Vikramaditya Sen');
    await expect(page.getByTestId('hotel-dispatch-result')).toContainText('POOL-');

    // Phase 4: Sign in as Driver Partner (driver@arrivo.app / driver123)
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
