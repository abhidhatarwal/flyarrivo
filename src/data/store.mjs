import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_DB_PATH = path.resolve(process.cwd(), process.env.DB_PATH || 'data/db.json');

function createInitialState() {
  return {
    profile: {
      id: 'usr-primary',
      fullName: 'Aarav Sharma',
      phone: '+91 98100 44210',
      email: 'aarav.sharma@example.com',
      gender: 'prefer_not_to_say',
      kycVerified: true,
      kycMethod: 'DigiLocker + PNR Match',
      womenOnlyPreferred: false,
      emergencyContactName: 'Meera Sharma',
      emergencyContactPhone: '+91 98100 99112',
      autoShareNightTrips: true,
      preferredCabCategory: 'sedan',
      maxWaitMinutes: 20,
      defaultSoloFallback: true,
      preferredPaymentMethod: 'upi',
      corporateEmail: '',
      savedPlaces: [
        { id: 'sp-home', label: 'Home · MG Road, Gurgaon', address: 'MG Road, Gurgaon' },
        { id: 'sp-work', label: 'Work · Cyber City, Gurgaon', address: 'Cyber City, Gurgaon' }
      ],
      updatedAt: new Date().toISOString()
    },
    bookings: []
  };
}

export function getDbPath() {
  return DEFAULT_DB_PATH;
}

export function readStore() {
  const dbPath = getDbPath();
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(dbPath)) {
    const initial = createInitialState();
    writeStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(dbPath, 'utf-8');
    const parsed = JSON.parse(raw);
    const base = createInitialState();
    return {
      ...base,
      ...parsed,
      profile: {
        ...base.profile,
        ...(parsed.profile || {}),
        savedPlaces: Array.isArray(parsed.profile?.savedPlaces)
          ? parsed.profile.savedPlaces
          : base.profile.savedPlaces
      },
      bookings: Array.isArray(parsed.bookings) ? parsed.bookings : []
    };
  } catch {
    const initial = createInitialState();
    writeStore(initial);
    return initial;
  }
}

export function writeStore(state) {
  const dbPath = getDbPath();
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${dbPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmpPath, dbPath);
}

export function resetStore() {
  const initial = createInitialState();
  writeStore(initial);
  return initial;
}
