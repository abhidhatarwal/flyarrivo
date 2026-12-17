import { test, expect } from '@playwright/test';

test.describe('Vayora Link Phase 2 — Real Co-Passenger Pooling, Pickup Countdown & Nav Toggle (Non-Headless)', () => {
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

    // Real Passenger 1 signs up and books EK-512 -> Cyber City, Gurgaon
    await request.post('/api/auth/signup', {
      data: {
        fullName: 'Ananya Kapoor',
        phone: '+91 98100 11111',
        email: 'ananya@example.com',
        gender: 'female',
        password: 'pass1'
      }
    });
    const b1 = await request.post('/api/bookings', {
      data: {
        airportCode: 'DEL',
        terminal: 'T3',
        flightNumber: 'EK-512',
        flightType: 'international',
        scheduledArrivalTime: '02:10',
        destinationLabel: 'Cyber City, Gurgaon',
        areaLat: 28.495,
        areaLng: 77.089,
        dropPin: { lat: 28.495, lng: 77.089, label: 'Cyber City, Gurgaon', confirmed: true },
        passengers: 1,
        luggage: { cabin: 1, checkin: 1, oversized: 0 },
        vehicleCategory: 'sedan',
        womenOnly: false
      }
    });
    const b1Data = await b1.json();
    await request.post('/api/pools/match', { data: { bookingId: b1Data.id } });
    await request.post('/api/auth/signout');
  });

  test('Second real traveler matches live with first traveler, views pickup countdown & toggles map navigation', async ({ page }) => {
    await page.goto('/');

    // Real Passenger 2 starts as Guest directly from Home -> Book Ride -> Drop Pin!
    await page.getByTestId('hero-get-started-btn').click();
    await expect(page.getByTestId('page-1')).toBeVisible();

    await page.getByTestId('flight-query-input').fill('EK-512');
    await page.getByTestId('lookup-btn').click();
    await expect(page.getByTestId('flight-lookup-banner')).toContainText('Emirates');
    await page.getByTestId('destination-search-input').fill('MG Road, Gurgaon');
    await page.getByTestId('next-page-btn').click();

    // Step 2 as guest -> confirm drop -> prompts auth to finalize booking
    await expect(page.getByTestId('page-2')).toBeVisible();
    await page.getByTestId('confirm-drop-btn').click();
    await page.getByTestId('confirm-booking-btn').click();

    await expect(page.getByTestId('page-auth')).toBeVisible();
    await expect(page.getByTestId('auth-context-banner')).toBeVisible();
    await page.getByTestId('tab-signup').click();
    await page.getByTestId('signup-email-input').fill('rohan@example.com');
    await page.getByTestId('signup-send-otp-btn').click();
    await expect(page.getByTestId('signup-otp-box')).toBeVisible();
    const rohanOtp = await (await page.request.get('/api/test/last-otp?email=rohan@example.com')).json();
    await page.getByTestId('signup-otp-input').fill(rohanOtp.code);
    await page.getByTestId('signup-verify-otp-btn').click();
    await expect(page.getByTestId('signup-step-details')).toBeVisible();
    await page.getByTestId('signup-name-input').fill('Rohan Verma');
    await page.getByTestId('signup-phone-input').fill('+91 98100 22222');
    await page.getByTestId('signup-gender-select').selectOption('male');
    await page.getByTestId('signup-password-input').fill('pass2');
    await page.getByTestId('signup-submit-btn').click();

    // Complete profile setup -> resumes straight to Step 3 Live Ride matched pool!
    await expect(page.getByTestId('page-profile')).toBeVisible();
    await page.getByTestId('save-profile-btn').click();

    // Page 3: Real 2-Rider Pool Matched with Ananya K.
    await expect(page.getByTestId('page-3-pool')).toBeVisible();
    await expect(page.getByTestId('pool-status-pill')).toContainText('2 Riders');
    await expect(page.getByTestId('pool-stops-list')).toContainText('Ananya K.');

    await expect(page.getByTestId('pool-meetup-card')).toBeVisible();
    await expect(page.getByTestId('pickup-minutes-left')).toContainText('min left');
    await expect(page.getByTestId('pool-meetup-bay')).toContainText('Vayora Link Smart Bay A4');
    await expect(page.getByTestId('stop-flight-status-1')).toBeVisible();

    await expect(page.getByTestId('pool-map-title')).toHaveText('Your Shared Ride Route');
    await page.getByTestId('navigate-pickup-btn').click();
    await expect(page.getByTestId('pool-map-title')).toContainText('Walking to Vayora Link Smart Bay A4');
    await page.getByTestId('navigate-pickup-btn').click();
    await expect(page.getByTestId('pool-map-title')).toHaveText('Your Shared Ride Route');
  });
});
