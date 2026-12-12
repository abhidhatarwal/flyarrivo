import { test, expect } from '@playwright/test';

test.describe('Arrivo Phase 1 — Home, Full User Profile & Booking Flow (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();
  });

  test('Home Page: Displays gradient vision, 4 benefits, loaded photos, and Get Started starts booking', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.getByTestId('page-1')).toBeHidden();
    await expect(page.getByRole('heading', { name: /Land\. Collect your luggage\./i })).toBeVisible();
    await expect(page.getByTestId('benefits-grid').locator('.benefit-card')).toHaveCount(4);

    // Confirm all 3 local photos loaded with non-zero dimensions
    for (const id of ['hero-photo', 'showcase-photo-1', 'showcase-photo-2']) {
      const loaded = await page.getByTestId(id).evaluate((img) => img.complete && img.naturalWidth > 0);
      expect(loaded).toBeTruthy();
    }

    // Click top Get Started button -> opens booking Page 1
    await page.getByTestId('top-get-started-btn').click();
    await expect(page.getByTestId('page-1')).toBeVisible();
    await expect(page.getByTestId('page-home')).toBeHidden();
  });

  test('User Profile Page: Saves safety/SOS, cab/payment preferences, saved places, and applies defaults', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('open-profile-btn').click();

    await expect(page.getByTestId('page-profile')).toBeVisible();
    await page.getByTestId('profile-name-input').fill('Priya Nair');
    await page.getByTestId('profile-gender-select').selectOption('female');
    await page.getByTestId('profile-sos-name-input').fill('Kiran Nair');
    await page.getByTestId('profile-sos-phone-input').fill('+91 98200 11223');
    await page.getByTestId('profile-cab-select').selectOption('suv');
    await page.getByTestId('profile-payment-select').selectOption('corporate');
    await page.getByTestId('profile-corp-email-input').fill('priya@acme.com');
    await page.getByTestId('profile-women-default-checkbox').check();
    await page.getByTestId('save-profile-btn').click();

    await expect(page.getByTestId('profile-feedback')).toContainText('saved');
    await expect(page.getByTestId('profile-heading-name')).toHaveText('Priya Nair');

    // Add a saved place and reload to verify persistence
    await page.getByTestId('new-place-input').fill('Saket, New Delhi');
    await page.getByTestId('add-place-btn').click();
    await expect(page.getByTestId('saved-places-list')).toContainText('Saket, New Delhi');

    await page.reload();
    await page.getByTestId('open-profile-btn').click();
    await expect(page.getByTestId('profile-sos-name-input')).toHaveValue('Kiran Nair');
    await expect(page.getByTestId('profile-cab-select')).toHaveValue('suv');
    await expect(page.getByTestId('saved-places-list')).toContainText('Saket, New Delhi');

    // 1-click Book from saved place applies defaults (SUV + Women-Only + Destination)
    await page.getByTestId('saved-places-list').getByRole('button', { name: 'Book' }).last().click();
    await expect(page.getByTestId('page-1')).toBeVisible();
    await expect(page.getByTestId('destination-search-input')).toHaveValue('Saket, New Delhi');
    await expect(page.getByTestId('vehicle-card-suv')).toHaveClass(/selected/);
    await expect(page.getByTestId('women-only-toggle')).toBeChecked();
  });

  test('End-to-End Booking: Get Started -> AI302 + MG Road -> Navigable Map Pin Confirm -> Handoff', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('hero-get-started-btn').click();

    await page.getByTestId('flight-query-input').fill('AI302');
    await page.getByTestId('lookup-btn').click();
    await expect(page.getByTestId('flight-lookup-banner')).toContainText('DEL T3 · 22:15');

    await page.getByTestId('destination-search-input').fill('MG Road');
    await page.getByTestId('next-page-btn').click();

    await expect(page.getByTestId('page-2')).toBeVisible();
    await expect(page.getByTestId('meetup-card')).toHaveCount(0);

    await page.getByTestId('zoom-in-btn').click();
    await expect(page.getByTestId('zoom-level-label')).toHaveText('15z');

    const mapBox = await page.getByTestId('interactive-map').boundingBox();
    await page.mouse.click(mapBox.x + mapBox.width * 0.65, mapBox.y + mapBox.height * 0.6);

    await page.getByTestId('confirm-drop-btn').click();
    await expect(page.getByTestId('drop-status-badge')).toContainText('Exact Drop Confirmed');
    await page.getByTestId('confirm-booking-btn').click();

    await expect(page.getByTestId('page-3-handoff')).toBeVisible();

    // Verify booking also shows on Profile Ride Requests list & can be cancelled
    await page.getByTestId('open-profile-btn').click();
    await expect(page.getByTestId('profile-bookings-count')).toHaveText('1');
    await page.getByTestId('profile-bookings-list').locator('.btn-cancel').first().click();
    await expect(page.getByTestId('profile-bookings-count')).toHaveText('0');
  });
});
