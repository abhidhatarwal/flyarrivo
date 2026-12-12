import { test, expect } from '@playwright/test';

test.describe('Arrivo Phase 2 — AI Pool, Pickup Countdown, Navigation Toggle & Flight Status (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();
  });

  test('Shows pickup point, minutes left, co-passenger flight statuses, and toggles map between Ride Route and Pickup Navigation', async ({ page }) => {
    await page.goto('/');

    // Home -> Book Ride -> Sign In with seeded user -> Page 1
    await page.getByTestId('hero-book-btn').click();
    await expect(page.getByTestId('page-auth')).toBeVisible();
    await page.getByTestId('signin-identifier-input').fill('aarav.sharma@example.com');
    await page.getByTestId('signin-password-input').fill('arrivo123');
    await page.getByTestId('signin-submit-btn').click();
    await expect(page.getByTestId('page-1')).toBeVisible();

    // Page 1: AI302 + MG Road
    await page.getByTestId('flight-query-input').fill('AI302');
    await page.getByTestId('lookup-btn').click();
    await page.getByTestId('destination-search-input').fill('MG Road, Gurgaon');
    await page.getByTestId('next-page-btn').click();

    // Page 2: Drop confirm -> AI Pool
    await expect(page.getByTestId('page-2')).toBeVisible();
    await page.getByTestId('confirm-drop-btn').click();
    await page.getByTestId('confirm-booking-btn').click();

    // Page 3: AI Pool
    await expect(page.getByTestId('page-3-pool')).toBeVisible();

    await expect(page.getByTestId('pool-meetup-card')).toBeVisible();
    await expect(page.getByTestId('pickup-minutes-left')).toContainText('min left');
    await expect(page.getByTestId('pool-meetup-bay')).toContainText('Arrivo Smart Bay A4');
    await expect(page.getByTestId('stop-flight-status-1')).toBeVisible();
    await expect(page.getByTestId('pool-stops-list')).toContainText('Landed');

    await expect(page.getByTestId('pool-map-title')).toHaveText('Your Shared Ride Route');
    await page.getByTestId('navigate-pickup-btn').click();
    await expect(page.getByTestId('pool-map-title')).toContainText('Walking to Arrivo Smart Bay A4');
    await page.getByTestId('navigate-pickup-btn').click();
    await expect(page.getByTestId('pool-map-title')).toHaveText('Your Shared Ride Route');
  });
});
