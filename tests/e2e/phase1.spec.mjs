import { test, expect } from '@playwright/test';

test.describe('Arrivo Phase 1 — Mobile App UI, Drawer Menu, Auth & Flights DB (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();
  });

  test('Mobile Home, Drawer Menu, Sign Up -> Profile Setup, Bottom Nav & Flights DB', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.getByTestId('bottom-nav')).toBeVisible();

    // Ensure mobile viewport fits cleanly without horizontal overflow
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    expect(noOverflow).toBeTruthy();

    // Open slide-out app menu drawer and verify options
    await page.getByTestId('menu-open-btn').click();
    await expect(page.getByTestId('app-drawer')).toBeVisible();
    await expect(page.getByTestId('drawer-rides')).toBeVisible();
    await expect(page.getByTestId('drawer-profile')).toBeVisible();
    await page.getByTestId('menu-close-btn').click();

    await page.getByTestId('top-get-started-btn').click();
    await expect(page.getByTestId('page-auth')).toBeVisible();
    await expect(page.locator('.auth-demo-hint')).toHaveCount(0);

    // Sign up new user -> prompts Profile Setup
    await page.getByTestId('tab-signup').click();
    await page.getByTestId('signup-name-input').fill('Priya Nair');
    await page.getByTestId('signup-phone-input').fill('+91 98200 11223');
    await page.getByTestId('signup-gender-select').selectOption('female');
    await page.getByTestId('signup-email-input').fill('priya@example.com');
    await page.getByTestId('signup-password-input').fill('pass1234');
    await page.getByTestId('signup-submit-btn').click();

    await expect(page.getByTestId('page-profile')).toBeVisible();
    await expect(page.getByTestId('profile-setup-banner')).toBeVisible();

    await page.getByTestId('profile-sos-name-input').fill('Kiran Nair');
    await page.getByTestId('profile-sos-phone-input').fill('+91 98200 99887');
    await page.getByTestId('profile-cab-select').selectOption('suv');
    await page.getByTestId('save-profile-btn').click();

    // After saving profile setup -> lands on Book Ride (page-1) with SUV selected
    await expect(page.getByTestId('page-1')).toBeVisible();
    await expect(page.getByTestId('vehicle-card-suv')).toHaveClass(/selected/);

    // Lookup Emirates flight EK-512 from scheduled flights DB
    await page.getByTestId('flight-query-input').fill('EK-512');
    await page.getByTestId('lookup-btn').click();
    await expect(page.getByTestId('flight-lookup-banner')).toContainText('Emirates · DEL T3 · 21:35');

    // Navigate via Bottom Nav to Account -> Sign Out -> Sign back in
    await page.getByTestId('bnav-account').click();
    await expect(page.getByTestId('page-profile')).toBeVisible();
    await page.getByTestId('signout-btn').click();
    await expect(page.getByTestId('page-home')).toBeVisible();

    await page.getByTestId('open-profile-btn').click();
    await page.getByTestId('signin-identifier-input').fill('priya@example.com');
    await page.getByTestId('signin-password-input').fill('pass1234');
    await page.getByTestId('signin-submit-btn').click();
    await expect(page.getByTestId('profile-sos-name-input')).toHaveValue('Kiran Nair');
  });
});
