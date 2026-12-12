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

    // Top-right button must not contain KYC & B2B entry must be absent
    await expect(page.getByTestId('open-profile-btn')).not.toContainText('KYC');
    await expect(page.locator('#kyc-dot')).toHaveCount(0);
    await expect(page.getByTestId('open-partners-btn')).toHaveCount(0);

    // Open slide-out app menu drawer and verify cleaned-up menu labels
    await page.getByTestId('menu-open-btn').click();
    await expect(page.getByTestId('app-drawer')).toBeVisible();
    await expect(page.getByTestId('drawer-home')).toContainText('Home');
    await expect(page.getByTestId('drawer-book')).toContainText('Book Ride');
    await expect(page.getByTestId('drawer-rides')).toContainText('My Rides');
    await expect(page.getByTestId('drawer-profile')).toContainText('Profile');
    await expect(page.getByTestId('drawer-about')).toContainText('About Us');
    await expect(page.getByTestId('drawer-account')).toHaveCount(0);
    await expect(page.getByTestId('drawer-partners')).toHaveCount(0);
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

    // Top-right button displays first name without KYC
    await expect(page.getByTestId('open-profile-btn')).toContainText('Priya');
    await expect(page.getByTestId('open-profile-btn')).not.toContainText('KYC');

    // Navigate via Bottom Nav to My Rides -> My Places (moved out of Profile)
    await page.getByTestId('bnav-rides').click();
    await expect(page.getByTestId('page-rides')).toBeVisible();
    await page.getByTestId('places-tab-btn').click();
    await expect(page.getByTestId('my-places-panel')).toBeVisible();
    await page.getByTestId('new-place-input').fill('CyberHub, Gurgaon');
    await page.getByTestId('add-place-btn').click();
    await expect(page.getByTestId('saved-places-list')).toContainText('CyberHub, Gurgaon');

    // Profile must no longer contain saved places or bookings history
    await page.getByTestId('bnav-account').click();
    await expect(page.getByTestId('page-profile')).toBeVisible();
    await expect(page.getByTestId('page-profile')).not.toContainText('CyberHub, Gurgaon');
    await page.getByTestId('signout-btn').click();
    await expect(page.getByTestId('page-home')).toBeVisible();

    await page.getByTestId('open-profile-btn').click();
    await page.getByTestId('signin-identifier-input').fill('priya@example.com');
    await page.getByTestId('signin-password-input').fill('pass1234');
    await page.getByTestId('signin-submit-btn').click();
    await expect(page.getByTestId('profile-sos-name-input')).toHaveValue('Kiran Nair');
  });
});
