import { test, expect } from '@playwright/test';

test.describe('Arrivo Phase 1 — Home, Auth Gate, User Profile & 2-Step Map Booking (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();
  });

  test('Home Page has no top nav clutter, Get Started prompts Sign In / Sign Up then goes to Book Ride', async ({ page }) => {
    await page.goto('/');

    // Ensure Home / Book Ride / AI Pools top nav links are removed
    await expect(page.getByTestId('nav-home-btn')).toHaveCount(0);
    await expect(page.getByTestId('nav-book-btn')).toHaveCount(0);
    await expect(page.getByTestId('nav-pools-btn')).toHaveCount(0);

    await expect(page.getByTestId('page-home')).toBeVisible();
    for (const id of ['hero-photo', 'showcase-photo-1', 'showcase-photo-2']) {
      const loaded = await page.getByTestId(id).evaluate((img) => img.complete && img.naturalWidth > 0);
      expect(loaded).toBeTruthy();
    }

    // Click Get Started while signed out -> opens Sign In / Sign Up
    await page.getByTestId('top-get-started-btn').click();
    await expect(page.getByTestId('page-auth')).toBeVisible();

    // Sign Up -> takes user straight to Book Ride (page-1)
    await page.getByTestId('tab-signup').click();
    await page.getByTestId('signup-name-input').fill('Priya Nair');
    await page.getByTestId('signup-phone-input').fill('+91 98200 11223');
    await page.getByTestId('signup-gender-select').selectOption('female');
    await page.getByTestId('signup-email-input').fill('priya@example.com');
    await page.getByTestId('signup-password-input').fill('pass1234');
    await page.getByTestId('signup-submit-btn').click();

    await expect(page.getByTestId('page-1')).toBeVisible();
    await expect(page.getByTestId('open-profile-btn')).toContainText('Priya');
  });

  test('User Profile Page: Sign In -> Profile updates -> Saved places -> Book Ride', async ({ page }) => {
    await page.goto('/');

    // Clicking profile pill when signed out prompts Sign In
    await page.getByTestId('open-profile-btn').click();
    await expect(page.getByTestId('page-auth')).toBeVisible();

    await page.getByTestId('signin-identifier-input').fill('aarav.sharma@example.com');
    await page.getByTestId('signin-password-input').fill('pass1234');
    await page.getByTestId('signin-submit-btn').click();

    await expect(page.getByTestId('page-profile')).toBeVisible();
    await page.getByTestId('profile-sos-name-input').fill('Kiran Sharma');
    await page.getByTestId('profile-cab-select').selectOption('suv');
    await page.getByTestId('save-profile-btn').click();
    await expect(page.getByTestId('profile-feedback')).toContainText('saved');

    await page.getByTestId('new-place-input').fill('Saket, New Delhi');
    await page.getByTestId('add-place-btn').click();
    await expect(page.getByTestId('saved-places-list')).toContainText('Saket, New Delhi');

    await page.getByTestId('saved-places-list').getByRole('button', { name: 'Book' }).last().click();
    await expect(page.getByTestId('page-1')).toBeVisible();
    await expect(page.getByTestId('destination-search-input')).toHaveValue('Saket, New Delhi');
    await expect(page.getByTestId('vehicle-card-suv')).toHaveClass(/selected/);
  });
});
