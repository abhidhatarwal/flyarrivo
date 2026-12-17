import crypto from 'node:crypto';
import { hashPassword, readStore, verifyPassword, writeStore } from '../data/store.mjs';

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
          tripsCompleted: 0
        }
      : {}),
    fullName,
    phone,
    email,
    passwordHash: hashPassword(password),
    gender,
    profileCompleted: role === 'driver' ? true : false,
    kycVerified: true,
    kycMethod: role === 'driver' ? 'Commercial DL + RC Registered' : 'Phone + Email Verified',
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
