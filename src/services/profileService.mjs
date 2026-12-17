import crypto from 'node:crypto';
import { hashPassword, readStore, verifyPassword, writeStore } from '../data/store.mjs';
import {
  dispatchMultiChannelAlert,
  getNotificationProviderStatus,
  stashTestCodeIfLocal
} from './notificationsService.mjs';

const ALLOWED_GENDERS = new Set(['female', 'male', 'non_binary', 'prefer_not_to_say']);
const ALLOWED_CABS = new Set(['economy', 'sedan', 'suv', 'luxury']);
const ALLOWED_PAYMENTS = new Set(['upi', 'card', 'corporate', 'wallet']);

function getSessionSecret() {
  return (
    process.env.ARRIVO_SESSION_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.VERCEL_PROJECT_ID ||
    'arrivo-persistent-session-secret-v1'
  );
}

function createSignedAccountToken(user) {
  if (!user) return '';
  const safeUser = sanitizeUser(user);
  const payload = Buffer.from(JSON.stringify(safeUser), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySignedAccountToken(rawToken) {
  if (!rawToken || !rawToken.includes('.')) return null;
  const [payload, sig] = String(rawToken).split('.');
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    return parsed && parsed.id && parsed.email ? parsed : null;
  } catch {
    return null;
  }
}

export function buildAuthCookies(user, sessionToken, { isSecure = false } = {}) {
  const maxAge = 60 * 60 * 24 * 30; // 30 days
  const acctToken = createSignedAccountToken(user);
  const sec = isSecure ? '; Secure' : '';
  return [
    `vayora_sid=${encodeURIComponent(sessionToken)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${sec}`,
    `vayora_account=${encodeURIComponent(acctToken)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${sec}`
  ];
}

export function clearAuthCookies({ isSecure = false } = {}) {
  const sec = isSecure ? '; Secure' : '';
  return [
    `vayora_sid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${sec}`,
    `vayora_account=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${sec}`,
    `arrivo_sid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${sec}`,
    `arrivo_account=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${sec}`
  ];
}

export function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

export function resolveSessionUser(req) {
  const store = readStore();
  const cookies = parseCookies(req?.headers?.cookie);
  const token = cookies.vayora_sid || cookies.arrivo_sid || req?.headers?.['x-session-token'] || '';
  const userId = token ? store.sessions[token] : null;
  const user = userId ? store.users.find((u) => u.id === userId) || null : null;

  const accountCookie = cookies.vayora_account || cookies.arrivo_account;
  if (!user && accountCookie) {
    const restored = verifySignedAccountToken(accountCookie);
    if (restored) {
      let existing = store.users.find(
        (u) =>
          u.id === restored.id ||
          String(u.email || '').toLowerCase() === String(restored.email || '').toLowerCase()
      );
      if (!existing) {
        store.users.push(restored);
        existing = restored;
      }
      const nextToken = token || crypto.randomBytes(24).toString('hex');
      store.sessions[nextToken] = existing.id;
      writeStore(store);
      return { user: existing, token: nextToken };
    }
  }

  return { user, token: user ? token : null };
}

export function getProfileForRequest(req) {
  const { user } = resolveSessionUser(req);
  if (!user) {
    return { signedIn: false, user: null };
  }
  return {
    ...sanitizeUser(user),
    signedIn: true
  };
}

export function signInUser(payload = {}) {
  const identifier = String(payload.identifier || '').trim().toLowerCase();
  const password = String(payload.password || '');
  if (!identifier || !password) {
    return { error: 'Email/phone and password are required.', status: 400 };
  }

  const store = readStore();
  const user = store.users.find(
    (u) =>
      String(u.email || '').toLowerCase() === identifier ||
      String(u.phone || '').replace(/\s+/g, '').toLowerCase() === identifier.replace(/\s+/g, '')
  );

  if (!user || !verifyPassword(password, user.passwordHash)) {
    return { error: 'Invalid email/phone or password.', status: 401 };
  }

  const token = crypto.randomBytes(24).toString('hex');
  store.sessions[token] = user.id;
  writeStore(store);

  return {
    status: 200,
    token,
    fullUser: user,
    data: {
      ...sanitizeUser(user),
      signedIn: true
    }
  };
}

function createEmailVerificationToken(email) {
  const payloadObj = { email: String(email || '').trim().toLowerCase(), exp: Date.now() + 30 * 60 * 1000 };
  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`email:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyEmailVerificationToken(rawToken, expectedEmail) {
  if (!rawToken || !String(rawToken).includes('.')) return false;
  const [payload, sig] = String(rawToken).split('.');
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`email:${payload}`)
    .digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (!parsed || parsed.exp < Date.now()) return false;
    return String(parsed.email || '').toLowerCase() === String(expectedEmail || '').trim().toLowerCase();
  } catch {
    return false;
  }
}

export async function sendSignupEmailOtp(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return { error: 'Please enter a valid email address.', status: 400 };
  }

  const store = readStore();
  const existing = store.users.find((u) => String(u.email || '').toLowerCase() === email);
  if (existing) {
    return { error: 'An account with this email already exists. Please sign in.', status: 409 };
  }

  const emailStatus = getNotificationProviderStatus();
  if (process.env.VERCEL && !emailStatus.emailConfigured) {
    return {
      error: 'Email delivery is not configured on the server yet. Add RESEND_API_KEY or SMTP settings in Vercel Environment Variables to send verification emails.',
      status: 503
    };
  }

  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  store.otpChallenges = store.otpChallenges || {};
  store.otpChallenges[`signup:${email}`] = {
    channel: 'email',
    codeHash: hashPassword(code, 'signupotp'),
    expiresAt,
    attempts: 0
  };
  writeStore(store);

  stashTestCodeIfLocal(email, code);

  const dispatches = await dispatchMultiChannelAlert({
    email,
    subject: 'Your Vayora Link Email Verification Code',
    message: `Welcome to Vayora Link! Your verification code is ${code}. It expires in 10 minutes.`,
    html: `<div style="font-family:-apple-system,sans-serif;max-width:460px;padding:20px;background:#faf6ec;color:#071636;border-radius:12px;"><h2 style="margin:0 0 8px;">Vayora Link</h2><p style="margin:0 0 12px;">Use this one-time verification code to verify your email and continue creating your account:</p><div style="font-size:28px;font-weight:800;letter-spacing:6px;background:#071636;color:#faf6ec;padding:12px 18px;border-radius:10px;text-align:center;">${code}</div><p style="margin:12px 0 0;font-size:12px;color:#4d5a73;">This code expires in 10 minutes. Better Journeys, Together.</p></div>`
  });

  if (process.env.VERCEL && !dispatches.some((d) => d.delivered)) {
    return {
      error: 'Could not deliver verification email. Please verify your email provider settings (RESEND_API_KEY or SMTP) and try again.',
      status: 502
    };
  }

  return {
    status: 200,
    data: {
      sent: true,
      emailMasked: email.replace(/(^.).*(@.*$)/, '$1***$2'),
      expiresAt,
      provider: dispatches[0]?.provider || 'smtp'
    }
  };
}

export function verifySignupEmailOtp(rawEmail, rawCode) {
  const email = String(rawEmail || '').trim().toLowerCase();
  const code = String(rawCode || '').trim();
  if (!email || !email.includes('@') || !code) {
    return { error: 'Email and 6-digit OTP code are required.', status: 400 };
  }

  const store = readStore();
  const key = `signup:${email}`;
  const challenge = (store.otpChallenges || {})[key];
  if (!challenge) {
    return { error: 'No active OTP found for this email. Please tap Send OTP first.', status: 400 };
  }
  if (new Date(challenge.expiresAt).getTime() < Date.now()) {
    return { error: 'OTP expired. Please request a fresh code.', status: 400 };
  }
  if (challenge.attempts >= 5) {
    return { error: 'Too many invalid attempts. Please request a fresh OTP.', status: 429 };
  }

  const ok = verifyPassword(code, challenge.codeHash);
  if (!ok) {
    challenge.attempts += 1;
    writeStore(store);
    return { error: 'Incorrect OTP code. Please check your email and try again.', status: 400 };
  }

  delete store.otpChallenges[key];
  writeStore(store);

  return {
    status: 200,
    data: {
      verified: true,
      email,
      emailVerificationToken: createEmailVerificationToken(email)
    }
  };
}

export function signUpUser(payload = {}) {
  const fullName = String(payload.fullName || '').trim();
  const phone = String(payload.phone || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  const password = String(payload.password || '');
  const gender = ALLOWED_GENDERS.has(payload.gender) ? payload.gender : 'prefer_not_to_say';

  if (!fullName || fullName.length < 2) {
    return { error: 'Full name must be at least 2 characters.', status: 400 };
  }
  if (!phone || phone.length < 7) {
    return { error: 'Please provide a valid phone number.', status: 400 };
  }
  if (!email || !email.includes('@')) {
    return { error: 'Please provide a valid email address.', status: 400 };
  }
  if (!password || password.length < 4) {
    return { error: 'Password must be at least 4 characters.', status: 400 };
  }

  const store = readStore();
  const normPhone = phone.replace(/\s+/g, '');
  const duplicate = store.users.find(
    (u) =>
      String(u.email || '').toLowerCase() === email ||
      String(u.phone || '').replace(/\s+/g, '') === normPhone
  );
  if (duplicate) {
    return { error: 'An account with this email or phone already exists. Please sign in.', status: 409 };
  }

  const role = payload.role === 'driver' ? 'driver' : 'passenger';
  const airportCode = String(payload.airportCode || 'DEL').trim().toUpperCase();
  const vehicleCategory = ALLOWED_CABS.has(payload.vehicleCategory) ? payload.vehicleCategory : 'sedan';
  const vehicleModel = String(payload.vehicleModel || '').trim();
  const licensePlate = String(payload.licensePlate || '').trim().toUpperCase();

  if (role === 'driver' && (!vehicleModel || !licensePlate)) {
    return { error: 'Driver Partners must provide both vehicle model and license plate.', status: 400 };
  }

  const requireEmailOtp =
    process.env.REQUIRE_EMAIL_OTP === '1' ||
    (Boolean(process.env.VERCEL) && getNotificationProviderStatus().emailConfigured);
  const emailVerifiedByToken = payload.emailVerificationToken
    ? verifyEmailVerificationToken(payload.emailVerificationToken, email)
    : false;
  if (payload.emailVerificationToken && !emailVerifiedByToken) {
    return { error: 'Email verification expired or invalid. Please verify your email again.', status: 400 };
  }
  if (requireEmailOtp && !emailVerifiedByToken) {
    return { error: 'Please verify your email with the OTP sent to your inbox first.', status: 400 };
  }

  const requireOtp = process.env.REQUIRE_OTP_VERIFICATION === '1';
  const dlNumber = String(payload.dlNumber || '').trim().toUpperCase();
  const rcNumber = String(payload.rcNumber || '').trim().toUpperCase();
  const insurancePolicy = String(payload.insurancePolicy || '').trim().toUpperCase();
  const commercialPermit = String(payload.commercialPermit || '').trim().toUpperCase();
  const hasDriverDocs = Boolean(dlNumber && rcNumber);

  const now = new Date().toISOString();
  const newUser = {
    id: `usr-${crypto.randomBytes(4).toString('hex')}`,
    role,
    ...(role === 'driver'
      ? {
          driverId: `DRV-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          airportCode,
          vehicleCategory,
          vehicleModel,
          licensePlate,
          femaleDriver: gender === 'female',
          rating: 5.0,
          tripsCompleted: 0,
          verificationStatus:
            process.env.REQUIRE_DRIVER_APPROVAL === '1'
              ? 'PENDING_APPROVAL'
              : hasDriverDocs
                ? 'APPROVED'
                : 'PENDING_REVIEW',
          driverDocuments: {
            dlNumber,
            rcNumber,
            insurancePolicy,
            commercialPermit,
            submittedAt: hasDriverDocs ? now : null
          }
        }
      : {}),
    fullName,
    phone,
    email,
    passwordHash: hashPassword(password),
    gender,
    profileCompleted: role === 'driver' ? true : false,
    phoneVerified: !requireOtp,
    emailVerified: emailVerifiedByToken || !requireOtp,
    kycVerified: emailVerifiedByToken || !requireOtp,
    kycMethod: emailVerifiedByToken
      ? role === 'driver'
        ? 'Email OTP + Commercial DL/RC'
        : 'Email OTP Verified'
      : requireOtp
        ? 'OTP Verification Required'
        : role === 'driver'
          ? hasDriverDocs
            ? 'Commercial DL + RC Verified'
            : 'Commercial DL + RC Registered'
          : 'Phone + Email Verified',
    womenOnlyPreferred: gender === 'female',
    emergencyContactName: '',
    emergencyContactPhone: '',
    autoShareNightTrips: true,
    preferredCabCategory: vehicleCategory,
    maxWaitMinutes: 20,
    defaultSoloFallback: false,
    preferredPaymentMethod: 'upi',
    corporateEmail: '',
    savedPlaces: [],
    createdAt: now,
    updatedAt: now
  };

  store.users.push(newUser);
  const token = crypto.randomBytes(24).toString('hex');
  store.sessions[token] = newUser.id;
  writeStore(store);

  return {
    status: 201,
    token,
    fullUser: newUser,
    data: {
      ...sanitizeUser(newUser),
      signedIn: true
    }
  };
}

export function signOutUser(token) {
  const store = readStore();
  if (token && store.sessions[token]) {
    delete store.sessions[token];
    writeStore(store);
  }
  return { status: 200, data: { signedIn: false } };
}

export function updateProfile(userId, payload = {}) {
  const store = readStore();
  const idx = store.users.findIndex((u) => u.id === userId);
  if (idx === -1) {
    return { error: 'Authentication required.', status: 401 };
  }
  const current = store.users[idx];

  const fullName = typeof payload.fullName === 'string' ? payload.fullName.trim() : current.fullName;
  const phone = typeof payload.phone === 'string' ? payload.phone.trim() : current.phone;
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : current.email;
  const gender = ALLOWED_GENDERS.has(payload.gender) ? payload.gender : current.gender;
  const kycVerified = typeof payload.kycVerified === 'boolean' ? payload.kycVerified : current.kycVerified;

  if (!fullName || fullName.length < 2) {
    return { error: 'Full name must be at least 2 characters.', status: 400 };
  }
  if (!phone || phone.length < 7) {
    return { error: 'Please provide a valid phone number.', status: 400 };
  }

  let womenOnlyPreferred =
    typeof payload.womenOnlyPreferred === 'boolean'
      ? payload.womenOnlyPreferred
      : current.womenOnlyPreferred;

  if (!kycVerified) {
    womenOnlyPreferred = false;
  }

  const emergencyContactName =
    typeof payload.emergencyContactName === 'string'
      ? payload.emergencyContactName.trim()
      : current.emergencyContactName;
  const emergencyContactPhone =
    typeof payload.emergencyContactPhone === 'string'
      ? payload.emergencyContactPhone.trim()
      : current.emergencyContactPhone;

  const autoShareNightTrips =
    typeof payload.autoShareNightTrips === 'boolean'
      ? payload.autoShareNightTrips
      : current.autoShareNightTrips;

  const preferredCabCategory = ALLOWED_CABS.has(payload.preferredCabCategory)
    ? payload.preferredCabCategory
    : current.preferredCabCategory;

  const maxWaitMinutes = [10, 20, 30].includes(Number(payload.maxWaitMinutes))
    ? Number(payload.maxWaitMinutes)
    : current.maxWaitMinutes;

  const defaultSoloFallback =
    typeof payload.defaultSoloFallback === 'boolean'
      ? payload.defaultSoloFallback
      : current.defaultSoloFallback;

  const preferredPaymentMethod = ALLOWED_PAYMENTS.has(payload.preferredPaymentMethod)
    ? payload.preferredPaymentMethod
    : current.preferredPaymentMethod;

  const corporateEmail =
    typeof payload.corporateEmail === 'string'
      ? payload.corporateEmail.trim()
      : current.corporateEmail;

  let savedPlaces = current.savedPlaces || [];
  if (Array.isArray(payload.savedPlaces)) {
    savedPlaces = payload.savedPlaces
      .filter((p) => p && typeof p.label === 'string' && p.label.trim())
      .map((p) => ({
        id: p.id || `sp-${crypto.randomBytes(2).toString('hex')}`,
        label: p.label.trim(),
        address: String(p.address || p.label).trim()
      }))
      .slice(0, 8);
  }

  const updated = {
    ...current,
    fullName,
    phone,
    email,
    gender,
    profileCompleted: payload.profileCompleted !== undefined ? Boolean(payload.profileCompleted) : true,
    kycVerified,
    kycMethod: kycVerified
      ? payload.kycMethod || current.kycMethod || 'DigiLocker + PNR Match'
      : 'Pending Verification',
    womenOnlyPreferred,
    emergencyContactName,
    emergencyContactPhone,
    autoShareNightTrips,
    preferredCabCategory,
    maxWaitMinutes,
    defaultSoloFallback,
    preferredPaymentMethod,
    corporateEmail,
    savedPlaces,
    updatedAt: new Date().toISOString()
  };

  store.users[idx] = updated;
  writeStore(store);
  return { fullUser: updated, data: { ...sanitizeUser(updated), signedIn: true }, status: 200 };
}

export async function sendVerificationOtp(userId, channel = 'phone') {
  const store = readStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return { error: 'User not found.', status: 404 };

  const targetChannel = channel === 'email' ? 'email' : 'phone';
  const recipient = targetChannel === 'email' ? user.email : user.phone;
  if (!recipient) return { error: `No ${targetChannel} on file.`, status: 400 };

  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  store.otpChallenges = store.otpChallenges || {};
  store.otpChallenges[user.id] = {
    channel: targetChannel,
    codeHash: hashPassword(code, 'otpchallenge'),
    expiresAt,
    attempts: 0
  };
  writeStore(store);

  stashTestCodeIfLocal(recipient, code);

  const dispatches = await dispatchMultiChannelAlert({
    userId: user.id,
    phone: targetChannel === 'phone' ? recipient : '',
    email: targetChannel === 'email' ? recipient : '',
    subject: 'Vayora Link Verification OTP',
    message: `Your Vayora Link verification code is ${code}. Valid for 10 minutes.`
  });

  return {
    status: 200,
    data: {
      sent: true,
      channel: targetChannel,
      recipientMasked: targetChannel === 'email'
        ? recipient.replace(/(^.).*(@.*$)/, '$1***$2')
        : recipient.replace(/(\d{2})\d+(\d{3})/, '$1***$2'),
      expiresAt,
      provider: dispatches[0]?.provider || 'smtp'
    }
  };
}

export function verifyVerificationOtp(userId, codeInput) {
  const store = readStore();
  const idx = store.users.findIndex((u) => u.id === userId);
  if (idx === -1) return { error: 'User not found.', status: 404 };

  const challenge = (store.otpChallenges || {})[userId];
  if (!challenge) return { error: 'No active OTP challenge. Please request a new code.', status: 400 };
  if (new Date(challenge.expiresAt).getTime() < Date.now()) {
    return { error: 'OTP expired. Please request a new code.', status: 400 };
  }
  if (challenge.attempts >= 5) {
    return { error: 'Too many invalid attempts. Request a fresh OTP.', status: 429 };
  }

  const ok = verifyPassword(String(codeInput || '').trim(), challenge.codeHash);
  if (!ok) {
    challenge.attempts += 1;
    writeStore(store);
    return { error: 'Invalid OTP code.', status: 400 };
  }

  const user = store.users[idx];
  if (challenge.channel === 'email') user.emailVerified = true;
  else user.phoneVerified = true;
  user.kycVerified = true;
  user.kycMethod = challenge.channel === 'email' ? 'Email OTP + Profile Verified' : 'Phone OTP + Profile Verified';
  user.updatedAt = new Date().toISOString();
  delete store.otpChallenges[userId];
  writeStore(store);

  return { status: 200, fullUser: user, data: { ...sanitizeUser(user), signedIn: true } };
}

export async function requestPasswordReset(identifier) {
  const ident = String(identifier || '').trim().toLowerCase();
  if (!ident) return { error: 'Enter your registered email or phone number.', status: 400 };

  const store = readStore();
  const user = store.users.find(
    (u) =>
      String(u.email || '').toLowerCase() === ident ||
      String(u.phone || '').replace(/\s+/g, '').toLowerCase() === ident.replace(/\s+/g, '')
  );

  // Generic success shape even if not found, unless demo/test preview needed
  if (!user) {
    return {
      status: 200,
      data: {
        sent: true,
        message: 'If an account matches that email or phone, reset instructions were issued.'
      }
    };
  }

  const resetCode = crypto.randomBytes(3).toString('hex').toUpperCase();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  store.passwordResets = store.passwordResets || {};
  store.passwordResets[user.id] = {
    codeHash: hashPassword(resetCode, 'pwdreset'),
    expiresAt
  };
  writeStore(store);

  stashTestCodeIfLocal(user.email || ident, resetCode);

  const dispatches = await dispatchMultiChannelAlert({
    userId: user.id,
    phone: user.phone,
    email: user.email,
    subject: 'Vayora Link Password Reset Code',
    message: `Use reset code ${resetCode} to set a new Vayora Link password. Expires in 15 minutes.`
  });

  return {
    status: 200,
    data: {
      sent: true,
      expiresAt,
      message: 'If an account matches, a password reset code has been sent to your registered email.',
      provider: dispatches[0]?.provider || 'smtp'
    }
  };
}

export function completePasswordReset({ identifier, code, newPassword }) {
  const ident = String(identifier || '').trim().toLowerCase();
  const nextPwd = String(newPassword || '');
  if (!ident || !code || nextPwd.length < 4) {
    return { error: 'Identifier, reset code, and new password (min 4 chars) are required.', status: 400 };
  }

  const store = readStore();
  const idx = store.users.findIndex(
    (u) =>
      String(u.email || '').toLowerCase() === ident ||
      String(u.phone || '').replace(/\s+/g, '').toLowerCase() === ident.replace(/\s+/g, '')
  );
  if (idx === -1) return { error: 'Invalid reset request.', status: 400 };

  const user = store.users[idx];
  const entry = (store.passwordResets || {})[user.id];
  if (!entry || new Date(entry.expiresAt).getTime() < Date.now()) {
    return { error: 'Reset code missing or expired.', status: 400 };
  }
  if (!verifyPassword(String(code).trim().toUpperCase(), entry.codeHash)) {
    return { error: 'Invalid reset code.', status: 400 };
  }

  user.passwordHash = hashPassword(nextPwd);
  user.updatedAt = new Date().toISOString();
  delete store.passwordResets[user.id];
  writeStore(store);

  return { status: 200, data: { reset: true, message: 'Password updated. You may now sign in.' } };
}

export function changeUserPassword(userId, currentPassword, newPassword) {
  if (!newPassword || String(newPassword).length < 4) {
    return { error: 'New password must be at least 4 characters.', status: 400 };
  }
  const store = readStore();
  const idx = store.users.findIndex((u) => u.id === userId);
  if (idx === -1) return { error: 'User not found.', status: 404 };
  const user = store.users[idx];
  if (!verifyPassword(String(currentPassword || ''), user.passwordHash)) {
    return { error: 'Current password is incorrect.', status: 400 };
  }
  user.passwordHash = hashPassword(String(newPassword));
  user.updatedAt = new Date().toISOString();
  writeStore(store);
  return { status: 200, data: { changed: true, message: 'Password changed successfully.' } };
}

export function updateDriverDocuments(userId, docs = {}) {
  const store = readStore();
  const idx = store.users.findIndex((u) => u.id === userId);
  if (idx === -1) return { error: 'User not found.', status: 404 };
  const user = store.users[idx];
  if (user.role !== 'driver') return { error: 'Driver account required.', status: 403 };

  const dlNumber = String(docs.dlNumber || '').trim().toUpperCase();
  const rcNumber = String(docs.rcNumber || '').trim().toUpperCase();
  const insurancePolicy = String(docs.insurancePolicy || '').trim().toUpperCase();
  const commercialPermit = String(docs.commercialPermit || '').trim().toUpperCase();

  if (!dlNumber || !rcNumber) {
    return { error: 'Driving License (DL) and Registration Certificate (RC) numbers are required.', status: 400 };
  }

  user.driverDocuments = {
    dlNumber,
    rcNumber,
    insurancePolicy,
    commercialPermit,
    submittedAt: new Date().toISOString()
  };
  if (user.verificationStatus !== 'APPROVED') {
    user.verificationStatus = 'PENDING_APPROVAL';
  }
  user.updatedAt = new Date().toISOString();
  writeStore(store);
  return { status: 200, fullUser: user, data: { ...sanitizeUser(user), signedIn: true } };
}
