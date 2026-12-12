import { test, expect } from '@playwright/test';

test.describe('Arrivo Phase 2 — AI Pool, Pickup Countdown, Navigation Toggle & Flight Status (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();
  });

  test('Shows pickup point, minutes left, co-passenger flight statuses, and toggles map between Ride Route and Pickup Navigation', async ({ page }) => {
    await page.goto('/');

    // Home -> Book Ride -> Sign In -> Page 1
    await page.getByTestId('hero-book-btn').click();
    await expect(page.getByTestId('page-auth')).toBeVisible();
    await page.getByTestId('signin-identifier-input').fill('+91 98100 44210');
    await page.getByTestId('signin-password-input').fill('pass1234');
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

    // Delay simulator must NOT be shown
    await expect(page.getByTestId('delay-simulator-card')).toHaveCount(0);

    // Pickup point & minutes left shown
    await expect(page.getByTestId('pool-meetup-card')).toBeVisible();
    await expect(page.getByTestId('pickup-minutes-left')).toContainText('min left');
    await expect(page.getByTestId('pool-meetup-bay')).toContainText('Arrivo Smart Bay A4');

    // Co-passengers' flights and live statuses visible
    await expect(page.getByTestId('stop-flight-status-1')).toBeVisible();
    await expect(page.getByTestId('pool-stops-list')).toContainText('Landed');

    // Default map shows shared ride route
    await expect(page.getByTestId('pool-map-title')).toHaveText('Your Shared Ride Route');

    // Click Navigate to Pickup Point -> switches map to walking navigation
    await page.getByTestId('navigate-pickup-btn').click();
    await expect(page.getByTestId('pool-map-title')).toContainText('Walking to Arrivo Smart Bay A4');
    await expect(page.getByTestId('navigate-pickup-btn')).toHaveText('Show Shared Ride Route');

    // Toggle back to ride route
    await page.getByTestId('navigate-pickup-btn').click();
    await expect(page.getByTestId('pool-map-title')).toHaveText('Your Shared Ride Route');
  });

  test('Women-Only pool isolates co-passengers and persists via Profile Ride Requests', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('hero-get-started-btn').click();

    await page.getByTestId('signin-identifier-input').fill('+91 98100 44210');
    await page.getByTestId('signin-password-input').fill('pass1234');
    await page.getByTestId('signin-submit-btn').click();

    await page.getByTestId('flight-query-input').fill('AI-302');
    await page.getByTestId('lookup-btn').click();
    await page.getByTestId('destination-search-input').fill('Cyber City, Gurgaon');
    await page.getByTestId('women-only-toggle').check();
    await page.getByTestId('next-page-btn').click();

    await page.getByTestId('confirm-drop-btn').click();
    await page.getByTestId('confirm-booking-btn').click();

    await expect(page.getByTestId('pool-women-pill')).toBeVisible();
    await expect(page.getByTestId('pool-stops-list')).not.toContainText('Rohan');
    await expect(page.getByTestId('pool-stops-list')).toContainText('Neha');

    // Reload -> Sign in state persisted -> open Profile -> View AI Pool & cancel
    await page.reload();
    await page.getByTestId('open-profile-btn').click();
    await expect(page.getByTestId('profile-bookings-count')).toHaveText('1');
    await page.getByTestId('profile-bookings-list').getByRole('button', { name: 'AI Pool' }).click();
    await expect(page.getByTestId('page-3-pool')).toBeVisible();

    await page.getByTestId('pool-profile-btn').click();
    await page.getByTestId('profile-bookings-list').locator('.btn-cancel').first().click();
    await expect(page.getByTestId('profile-bookings-count')).toHaveText('0');
  });
});
