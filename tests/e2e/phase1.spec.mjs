import { test, expect } from '@playwright/test';

test.describe('Vayora Link Phase 1 — Pure Emerald & Ivory Theme, Dark/Light Toggle & Guest Book Ride (Non-Headless)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post('/api/test/reset');
    expect(res.ok()).toBeTruthy();

    // Seed a real schedule entry via Admin API for offline Playwright test mode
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

  test('Premium Home, clean drawer menu, Sign Up -> Profile Setup, clean empty Book Ride & My Places', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.getByTestId('bottom-nav')).toBeVisible();

    // Verify Vayora Link title, logo, tagline, zero em-dashes, zero maroon styling anywhere
    await expect(page).toHaveTitle(/Vayora Link \| Better Journeys, Together/);
    await expect(page.getByTestId('page-home')).toContainText('BETTER JOURNEYS, TOGETHER');
    const logoLoaded = await page.getByTestId('brand-logo-img').evaluate((img) => img.complete && img.naturalWidth > 0);
    expect(logoLoaded).toBeTruthy();
    const homeAudit = await page.evaluate(() => {
      const homeText = document.getElementById('page-home')?.innerText || '';
      const hasEmDash = /[\u2013\u2014]/.test(homeText);
      const html = document.documentElement.outerHTML;
      const hasMaroonClass = /maroon/i.test(html);
      const noOverflow = document.documentElement.scrollWidth <= window.innerWidth + 1;
      const initialTheme = document.documentElement.getAttribute('data-theme');
      return { hasEmDash, hasMaroonClass, noOverflow, initialTheme };
    });
    expect(homeAudit.hasEmDash).toBeFalsy();
    expect(homeAudit.hasMaroonClass).toBeFalsy();
    expect(homeAudit.noOverflow).toBeTruthy();
    expect(homeAudit.initialTheme).toBe('light');

    // Home page does not leak flight data source branding ("Google")
    await expect(page.getByTestId('page-home')).not.toContainText(/google/i);

    // Browser tab favicons (including SVG and Safari pinned tab mask-icon) return 200 OK
    for (const favPath of [
      '/favicon.svg',
      '/safari-pinned-tab.svg',
      '/favicon.ico',
      '/favicon-32x32.png',
      '/favicon-192x192.png',
      '/apple-touch-icon.png'
    ]) {
      const favRes = await page.request.get(favPath);
      expect(favRes.status()).toBe(200);
    }

    // Topbar has ivory background, no dark toggle, no Get Started button, and SVG profile symbol without text
    await expect(page.getByTestId('theme-toggle-btn')).toHaveCount(0);
    await expect(page.getByTestId('top-get-started-btn')).toHaveCount(0);
    await expect(page.locator('#open-profile-btn svg')).toHaveCount(1);
    await expect(page.getByTestId('open-profile-btn')).not.toContainText('👤');
    await expect(page.getByTestId('open-profile-btn')).not.toContainText('Sign In');
    await expect(page.getByTestId('open-profile-btn')).not.toContainText('KYC');
    await expect(page.locator('#kyc-dot')).toHaveCount(0);
    await expect(page.getByTestId('open-partners-btn')).toHaveCount(0);

    // Menu drawer in Light Mode is Ivory with Dark Navy text, and Dark Mode toggle sits right after About Us
    await page.getByTestId('menu-open-btn').click();
    await expect(page.getByTestId('app-drawer')).toBeVisible();
    const lightDrawerAudit = await page.evaluate(() => {
      const drawer = document.getElementById('app-drawer');
      const style = getComputedStyle(drawer);
      const navButtons = Array.from(drawer.querySelectorAll('.drawer-links > button')).map((b) => b.id || b.dataset.testid);
      return { bg: style.backgroundColor, color: style.color, navButtons };
    });
    expect(lightDrawerAudit.bg).toBe('rgb(250, 246, 236)');
    expect(lightDrawerAudit.color).toBe('rgb(7, 22, 54)');
    expect(lightDrawerAudit.navButtons.indexOf('drawer-theme-btn')).toBe(
      lightDrawerAudit.navButtons.indexOf('drawer-about') + 1
    );

    // Toggle to Dark Mode from drawer, reload to verify persistence, check Dark Navy drawer with Ivory text
    await page.getByTestId('drawer-theme-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('app-drawer')).toBeHidden();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.getByTestId('menu-open-btn').click();
    const darkDrawerAudit = await page.evaluate(() => {
      const drawer = document.getElementById('app-drawer');
      const style = getComputedStyle(drawer);
      return { bg: style.backgroundColor, color: style.color };
    });
    expect(darkDrawerAudit.bg).toBe('rgb(6, 19, 43)');
    expect(darkDrawerAudit.color).toBe('rgb(246, 241, 228)');

    // Toggle back to Light Mode via drawer
    await page.getByTestId('drawer-theme-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByTestId('app-drawer')).toBeHidden();

    // Home hero has Sign In replacing Book Ride
    await expect(page.getByTestId('hero-book-btn')).toHaveCount(0);
    await expect(page.getByTestId('hero-signin-btn')).toContainText('Sign In');
    await page.getByTestId('hero-signin-btn').click();
    await expect(page.getByTestId('page-auth')).toBeVisible();
    await page.getByTestId('brand-home-btn').click();
    await expect(page.getByTestId('page-home')).toBeVisible();

    // Home Live Flight Status button opens tracker and displays live flight details (even without hyphen)
    await expect(page.getByTestId('hero-flight-status-btn')).toBeVisible();
    await page.getByTestId('hero-flight-status-btn').click();
    await expect(page.getByTestId('page-flight-status')).toBeVisible();
    await page.getByTestId('status-flight-query-input').fill('ek512');
    await page.getByTestId('status-check-submit-btn').click();
    await expect(page.getByTestId('flight-status-result')).toBeVisible();
    await expect(page.getByTestId('fs-flight-title')).toContainText('EK-512');
    await expect(page.getByTestId('fs-flight-title')).toContainText('Emirates');
    await expect(page.getByTestId('fs-origin')).toContainText('DXB (Dubai)');
    await expect(page.getByTestId('fs-destination')).toContainText('DEL');
    await expect(page.getByTestId('fs-arr-time')).toContainText('02:10');
    await expect(page.getByTestId('fs-terminal')).toContainText('T3');
    await expect(page.getByTestId('fs-type')).toContainText('International');
    await page.getByTestId('fs-back-home-btn').click();
    await expect(page.getByTestId('page-home')).toBeVisible();

    // Open slide-out app menu drawer and verify options including Live Flight Status
    await page.getByTestId('menu-open-btn').click();
    await expect(page.getByTestId('app-drawer')).toBeVisible();
    await expect(page.getByTestId('drawer-home')).toContainText('Home');
    await expect(page.getByTestId('drawer-book')).toContainText('Book Ride');
    await expect(page.getByTestId('drawer-flight-status')).toContainText('Live Flight Status');
    await expect(page.getByTestId('drawer-rides')).toContainText('My Rides');
    await expect(page.getByTestId('drawer-profile')).toContainText('Profile');
    await expect(page.getByTestId('drawer-about')).toContainText('About Us');
    await page.getByTestId('drawer-flight-status').click();
    await expect(page.getByTestId('page-flight-status')).toBeVisible();
    await page.getByTestId('brand-home-btn').click();
    await expect(page.getByTestId('page-home')).toBeVisible();

    // Guest can start Book Ride directly via Get Started on Home without forced Sign In upfront (no Google Flight text)
    await page.getByTestId('hero-get-started-btn').click();
    await expect(page.getByTestId('page-1')).toBeVisible();
    await expect(page.getByTestId('page-1')).not.toContainText(/google/i);
    await expect(page.getByTestId('vehicle-card-sedan')).toHaveClass(/selected/);
    await expect(page.getByTestId('flight-query-input')).toHaveValue('');
    await expect(page.getByTestId('cabin-value')).toHaveText('0');
    await expect(page.getByTestId('solo-fallback-toggle')).not.toBeChecked();

    // Go to Profile / Sign In via top-right pill
    await page.getByTestId('open-profile-btn').click();
    await expect(page.getByTestId('page-auth')).toBeVisible();
    await expect(page.locator('.auth-demo-hint')).toHaveCount(0);

    // Sign up new passenger: Step 1 Email OTP -> Verify -> Step 2 Account Setup -> Profile Setup
    await page.getByTestId('tab-signup').click();
    await page.getByTestId('signup-email-input').fill('priya@example.com');
    await page.getByTestId('signup-send-otp-btn').click();
    await expect(page.getByTestId('signup-otp-box')).toBeVisible();
    await expect(page.getByTestId('signup-otp-status')).not.toContainText('Code:');
    const otpInboxRes = await page.request.get('/api/test/last-otp?email=priya@example.com');
    const otpInboxJson = await otpInboxRes.json();
    await expect(page.getByTestId('signup-otp-status')).not.toContainText(otpInboxJson.code);
    await page.getByTestId('signup-otp-input').fill(otpInboxJson.code);
    await page.getByTestId('signup-verify-otp-btn').click();
    await expect(page.getByTestId('signup-step-details')).toBeVisible();

    await page.getByTestId('signup-name-input').fill('Priya Nair');
    await page.getByTestId('signup-phone-input').fill('+91 98200 11223');
    await page.getByTestId('signup-gender-select').selectOption('female');
    await page.getByTestId('signup-password-input').fill('pass1234');
    await page.getByTestId('signup-submit-btn').click();

    await expect(page.getByTestId('page-profile')).toBeVisible();
    await expect(page.getByTestId('profile-setup-banner')).toBeVisible();

    await page.getByTestId('profile-sos-name-input').fill('Kiran Nair');
    await page.getByTestId('profile-sos-phone-input').fill('+91 98200 99887');
    await page.getByTestId('profile-cab-select').selectOption('suv');
    await page.getByTestId('save-profile-btn').click();

    // Lands on Book Ride with SUV preference saved, lookup flight EK-512
    await expect(page.getByTestId('page-1')).toBeVisible();
    await expect(page.getByTestId('vehicle-card-suv')).toHaveClass(/selected/);
    await page.getByTestId('flight-query-input').fill('EK-512');
    await page.getByTestId('lookup-btn').click();
    await expect(page.getByTestId('flight-lookup-banner')).toContainText('Emirates · DEL T3 · 02:10');

    // Reload keeps signed-in account automatically!
    await page.reload();
    await expect(page.getByTestId('open-profile-btn')).toContainText('Priya');
    await expect(page.getByTestId('open-profile-btn')).not.toContainText('KYC');

    // My Rides -> My Places (zero pre-set places until user adds one)
    await page.getByTestId('bnav-rides').click();
    await expect(page.getByTestId('page-rides')).toBeVisible();
    await page.getByTestId('places-tab-btn').click();
    await expect(page.getByTestId('saved-places-list')).not.toContainText('CyberHub, Gurgaon');
    await page.getByTestId('new-place-input').fill('CyberHub, Gurgaon');
    await page.getByTestId('add-place-btn').click();
    await expect(page.getByTestId('saved-places-list')).toContainText('CyberHub, Gurgaon');

    // Sign Out -> Sign In again
    await page.getByTestId('bnav-account').click();
    await page.getByTestId('signout-btn').click();
    await expect(page.getByTestId('page-home')).toBeVisible();

    await page.getByTestId('open-profile-btn').click();
    await page.getByTestId('signin-identifier-input').fill('priya@example.com');
    await page.getByTestId('signin-password-input').fill('pass1234');
    await page.getByTestId('signin-submit-btn').click();
    await expect(page.getByTestId('profile-sos-name-input')).toHaveValue('Kiran Nair');
  });

  test('Mobile 375px layout audit: date bar and all controls stay inside cards across every screen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');

    const assertNoOverflow = async (label) => {
      const result = await page.evaluate((viewLabel) => {
        const vw = window.innerWidth;
        const docScrollWidth = document.documentElement.scrollWidth;
        const violations = [];

        if (docScrollWidth > vw + 1) {
          violations.push(`${viewLabel}: document scrollWidth (${docScrollWidth}) > innerWidth (${vw})`);
        }

        const els = document.querySelectorAll('main input, main select, main textarea, main button, main .card, main .input-shell, main .luggage-segment, main .step-pill, main .switch-card, main .table-scroll');
        for (const el of els) {
          if (el.closest('.table-scroll') && !el.classList.contains('table-scroll')) continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          const style = getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') continue;

          if (rect.left < -1 || rect.right > vw + 1) {
            violations.push(`${viewLabel}: ${el.tagName.toLowerCase()}#${el.id || el.className} [${Math.round(rect.left)}..${Math.round(rect.right)}] outside viewport ${vw}`);
          }

          const card = el.closest('.card');
          if (card && card !== el) {
            const cardRect = card.getBoundingClientRect();
            if (rect.right > cardRect.right + 1 || rect.left < cardRect.left - 1) {
              violations.push(`${viewLabel}: ${el.tagName.toLowerCase()}#${el.id || el.className} [${Math.round(rect.left)}..${Math.round(rect.right)}] outside .card [${Math.round(cardRect.left)}..${Math.round(cardRect.right)}]`);
            }
          }
        }
        return violations;
      }, label);

      expect(result, `Overflow detected on ${label}`).toEqual([]);
    };

    // 1. Home
    await expect(page.getByTestId('page-home')).toBeVisible();
    await assertNoOverflow('home');

    // 2. Live Flight Status (specifically check date input bar inside card!)
    await page.getByTestId('hero-flight-status-btn').click();
    await expect(page.getByTestId('page-flight-status')).toBeVisible();
    await assertNoOverflow('flight-status-initial');
    await page.getByTestId('status-flight-query-input').fill('EK-512');
    await page.getByTestId('status-check-submit-btn').click();
    await expect(page.getByTestId('flight-status-result')).toBeVisible();
    await assertNoOverflow('flight-status-result');

    // 3. Auth (Sign In & Sign Up)
    await page.getByTestId('open-profile-btn').click();
    await expect(page.getByTestId('page-auth')).toBeVisible();
    await assertNoOverflow('auth-signin');
    await page.getByTestId('tab-signup').click();
    await expect(page.getByTestId('signup-form')).toBeVisible();
    await assertNoOverflow('auth-signup-step1-email');
    await page.getByTestId('signup-email-input').fill('layout-audit@example.com');
    await page.getByTestId('signup-send-otp-btn').click();
    await expect(page.getByTestId('signup-otp-box')).toBeVisible();
    const auditOtp = await (await page.request.get('/api/test/last-otp?email=layout-audit@example.com')).json();
    await page.getByTestId('signup-otp-input').fill(auditOtp.code);
    await page.getByTestId('signup-verify-otp-btn').click();
    await expect(page.getByTestId('signup-step-details')).toBeVisible();
    await assertNoOverflow('auth-signup-passenger');
    await page.getByTestId('signup-role-select').selectOption('driver');
    await expect(page.locator('#signup-driver-fields')).toBeVisible();
    await assertNoOverflow('auth-signup-driver');

    // 4. Sign in as admin to inspect Admin console + Profile + Book Ride + My Rides + About Us
    await page.getByTestId('tab-signin').click();
    await page.getByTestId('signin-identifier-input').fill('admin@vayoralink.live');
    await page.getByTestId('signin-password-input').fill('admin123');
    await page.getByTestId('signin-submit-btn').click();
    await expect(page.getByTestId('page-admin')).toBeVisible();
    await expect(page.getByTestId('admin-integrations-strip')).toContainText('Production Integrations');
    await assertNoOverflow('admin-pools');
    await page.getByTestId('admin-tab-flights').click();
    await assertNoOverflow('admin-flights');
    await page.getByTestId('admin-tab-users').click();
    await assertNoOverflow('admin-users');
    await page.getByTestId('admin-tab-sos').click();
    await assertNoOverflow('admin-sos');

    // Driver Portal 375px check
    await page.getByTestId('open-driver-btn').click();
    await expect(page.getByTestId('page-driver')).toBeVisible();
    await page.getByTestId('drv-dl-input').fill('DL012026001');
    await page.getByTestId('drv-rc-input').fill('DL1ZARC001');
    await assertNoOverflow('driver-portal');

    // 5. Book Ride Step 1 (Flight+Date, Passengers+Luggage, Cab Category, Switches)
    await page.getByTestId('bnav-book').click();
    await expect(page.getByTestId('page-1')).toBeVisible();
    await assertNoOverflow('book-step1');

    // 6. Book Ride Step 2 (Map + Confirm + Fare)
    await page.getByTestId('flight-query-input').fill('EK-512');
    await page.getByTestId('lookup-btn').click();
    await expect(page.getByTestId('flight-lookup-banner')).toContainText('DEL T3');
    await page.getByTestId('destination-search-input').fill('Connaught Place');
    await page.getByTestId('destination-search-input').press('Enter');
    await page.getByTestId('next-page-btn').click();
    await expect(page.getByTestId('page-2')).toBeVisible();
    await assertNoOverflow('book-step2');

    // 7. Confirm Drop -> Step 3 Live Ride (Chat + Masked Call) -> Step 4 Payment (SLA)
    await page.getByTestId('confirm-drop-btn').click();
    await expect(page.getByTestId('confirm-booking-btn')).toBeEnabled();
    await page.getByTestId('confirm-booking-btn').click();
    await expect(page.getByTestId('page-3-pool')).toBeVisible();
    await page.getByTestId('masked-call-btn').click();
    await expect(page.getByTestId('masked-call-box')).toBeVisible();
    await page.getByTestId('pool-chat-input').fill('Reaching bay shortly, call +91 98100 00001');
    await page.getByTestId('pool-chat-send-btn').click();
    await expect(page.getByTestId('pool-chat-messages')).toContainText('[protected number]');
    await assertNoOverflow('book-step3-pool');

    await page.getByTestId('go-to-payment-btn').click();
    await expect(page.getByTestId('page-4-payment')).toBeVisible();
    await expect(page.getByTestId('payment-sla-note')).toContainText('Cancellation SLA');
    await assertNoOverflow('book-step4-payment');

    // 8. My Rides & My Places
    await page.getByTestId('bnav-rides').click();
    await expect(page.getByTestId('page-rides')).toBeVisible();
    await assertNoOverflow('rides-list');
    await page.getByTestId('places-tab-btn').click();
    await expect(page.getByTestId('my-places-panel')).toBeVisible();
    await assertNoOverflow('rides-places');

    // 9. Profile (Password security & Notifications — no OTP clutter in Profile)
    await page.getByTestId('bnav-account').click();
    await expect(page.getByTestId('page-profile')).toBeVisible();
    await expect(page.getByTestId('send-phone-otp-btn')).toHaveCount(0);
    await expect(page.getByTestId('profile-security-card')).toBeVisible();
    await assertNoOverflow('profile');

    // 10. Drawer & About Us (Legal/SLA tabs)
    await page.getByTestId('menu-open-btn').click();
    await expect(page.getByTestId('app-drawer')).toBeVisible();
    await page.getByTestId('drawer-about').click();
    await expect(page.getByTestId('page-about')).toBeVisible();
    await page.getByTestId('policy-tab-terms').click();
    await expect(page.getByTestId('legal-policy-content')).toContainText('Terms of Service');
    await page.getByTestId('policy-tab-privacy').click();
    await expect(page.getByTestId('legal-policy-content')).toContainText('Privacy Policy');
    await assertNoOverflow('about-us');
  });
});
