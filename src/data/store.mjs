import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_DB_PATH = process.env.DB_PATH
  ? path.resolve(process.cwd(), process.env.DB_PATH)
  : process.env.VERCEL
    ? '/tmp/arrivo-db.json'
    : path.resolve(process.cwd(), 'data/db.json');

const REDIS_KEY = process.env.ARRIVO_REDIS_KEY || 'arrivo:store:v1';
let pendingFlush = Promise.resolve();

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

export function getStorageMode() {
  if (getRedisConfig()) return 'upstash-redis';
  if (process.env.VERCEL) return 'ephemeral-tmp';
  return 'local-file';
}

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
      fullName: 'Vayora Link Ops Admin',
      phone: '+91 98000 00001',
      email: 'admin@vayoralink.live',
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

function normalizeParsedState(parsed) {
  const base = createInitialState();
  return {
    ...base,
    ...(parsed && typeof parsed === 'object' ? parsed : {}),
    users: Array.isArray(parsed?.users) && parsed.users.length > 0 ? parsed.users : base.users,
    sessions: parsed?.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
    bookings: Array.isArray(parsed?.bookings) ? parsed.bookings : [],
    pools: Array.isArray(parsed?.pools) ? parsed.pools : [],
    customFlights: Array.isArray(parsed?.customFlights) ? parsed.customFlights : [],
    airportsCache:
      parsed?.airportsCache && typeof parsed.airportsCache === 'object' ? parsed.airportsCache : {},
    flightDelays:
      parsed?.flightDelays && typeof parsed.flightDelays === 'object' ? parsed.flightDelays : {},
    sosIncidents: Array.isArray(parsed?.sosIncidents) ? parsed.sosIncidents : [],
    complaints: Array.isArray(parsed?.complaints) ? parsed.complaints : [],
    corporatePolicies: Array.isArray(parsed?.corporatePolicies) ? parsed.corporatePolicies : [],
    b2bDispatches: Array.isArray(parsed?.b2bDispatches) ? parsed.b2bDispatches : [],
    poolCandidates: []
  };
}

function writeLocalFile(state) {
  const dbPath = getDbPath();
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${dbPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmpPath, dbPath);
}

export async function hydrateRemoteStore() {
  const redis = getRedisConfig();
  if (!redis) return;
  try {
    const res = await fetch(`${redis.url}/get/${encodeURIComponent(REDIS_KEY)}`, {
      headers: { Authorization: `Bearer ${redis.token}` }
    });
    if (!res.ok) return;
    const json = await res.json();
    if (typeof json?.result === 'string' && json.result.length > 0) {
      const normalized = normalizeParsedState(JSON.parse(json.result));
      writeLocalFile(normalized);
    } else if (!fs.existsSync(getDbPath())) {
      const initial = createInitialState();
      writeLocalFile(initial);
    }
  } catch {
    // fallback cleanly to local/tmp file if Redis temporarily unreachable
  }
}

export async function flushRemoteStore() {
  try {
    await pendingFlush;
  } catch {
    // handled per write
  }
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
    return normalizeParsedState(JSON.parse(raw));
  } catch {
    const initial = createInitialState();
    writeStore(initial);
    return initial;
  }
}

export function writeStore(state) {
  writeLocalFile(state);
  const redis = getRedisConfig();
  if (redis) {
    const serialized = JSON.stringify(state);
    pendingFlush = pendingFlush
      .then(() =>
        fetch(redis.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${redis.token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(['SET', REDIS_KEY, serialized])
        })
      )
      .catch(() => null);
  }
}

export function resetStore() {
  const initial = createInitialState();
  writeStore(initial);
  return initial;
}
