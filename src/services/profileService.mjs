import crypto from 'node:crypto';
import { readStore, writeStore } from '../data/store.mjs';

const ALLOWED_GENDERS = new Set(['female', 'male', 'non_binary', 'prefer_not_to_say']);
const ALLOWED_CABS = new Set(['economy', 'sedan', 'suv', 'luxury']);
const ALLOWED_PAYMENTS = new Set(['upi', 'card', 'corporate', 'wallet']);

export function getProfile() {
  const store = readStore();
  return store.profile;
}

export function updateProfile(payload = {}) {
  const store = readStore();
  const current = store.profile;

  const fullName = typeof payload.fullName === 'string' ? payload.fullName.trim() : current.fullName;
  const phone = typeof payload.phone === 'string' ? payload.phone.trim() : current.phone;
  const email = typeof payload.email === 'string' ? payload.email.trim() : current.email;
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

  store.profile = updated;
  writeStore(store);
  return { data: updated, status: 200 };
}
