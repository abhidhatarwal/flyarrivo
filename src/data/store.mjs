import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_DB_PATH = path.resolve(process.cwd(), process.env.DB_PATH || 'data/db.json');

export function hashPassword(password, salt = crypto.randomBytes(8).toString('hex')) {
  const derived = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, hash] = String(storedHash || '').split(':');
  if (!salt || !hash) return false;
  const check = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(check, 'hex'));
}

const SEED_PASS_ADMIN = hashPassword('admin123', 'seedadmin');

function createBootstrapUsers() {
  const now = new Date().toISOString();
  return [
    {
      id: 'usr-admin',
      role: 'admin',
      fullName: 'Arrivo Ops Admin',
      phone: '+91 98000 00001',
      email: 'admin@arrivo.app',
      passwordHash: SEED_PASS_ADMIN,
      gender: 'prefer_not_to_say',
      profileCompleted: true,
      kycVerified: true,
      kycMethod: 'System Administrator',
      womenOnlyPreferred: false,
      emergencyContactName: '',
      emergencyContactPhone: '',
      autoShareNightTrips: true,
      preferredCabCategory: 'sedan',
      maxWaitMinutes: 20,
      defaultSoloFallback: true,
      preferredPaymentMethod: 'upi',
      corporateEmail: '',
      savedPlaces: [],
      createdAt: now,
      updatedAt: now
    }
  ];
}

function createInitialState() {
  return {
    users: createBootstrapUsers(),
    sessions: {},
    bookings: [],
    pools: [],
    customFlights: [],
    airportsCache: {},
    flightDelays: {},
    sosIncidents: [],
    complaints: [],
    corporatePolicies: [],
    b2bDispatches: [],
    poolCandidates: []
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
      users: Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : base.users,
      sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
      bookings: Array.isArray(parsed.bookings) ? parsed.bookings : [],
      pools: Array.isArray(parsed.pools) ? parsed.pools : [],
      customFlights: Array.isArray(parsed.customFlights) ? parsed.customFlights : [],
      airportsCache:
        parsed.airportsCache && typeof parsed.airportsCache === 'object' ? parsed.airportsCache : {},
      flightDelays:
        parsed.flightDelays && typeof parsed.flightDelays === 'object' ? parsed.flightDelays : {},
      sosIncidents: Array.isArray(parsed.sosIncidents) ? parsed.sosIncidents : [],
      complaints: Array.isArray(parsed.complaints) ? parsed.complaints : [],
      corporatePolicies: Array.isArray(parsed.corporatePolicies) ? parsed.corporatePolicies : [],
      b2bDispatches: Array.isArray(parsed.b2bDispatches) ? parsed.b2bDispatches : [],
      poolCandidates: []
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
