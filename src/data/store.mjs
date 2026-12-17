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
let lastHydratedState = null;

export function getSupabaseConfig() {
  const url =
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    '';
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    '';
  const trimmedUrl = String(url).trim().replace(/\/+$/, '');
  const trimmedKey = String(key).trim();
  if (!trimmedUrl || !trimmedKey) return null;
  return { url: trimmedUrl, key: trimmedKey };
}

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

export function getStorageMode() {
  if (getSupabaseConfig()) return 'supabase-postgres';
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
    payments: [],
    poolMessages: [],
    otpChallenges: {},
    passwordResets: {},
    notifications: [],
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
    payments: Array.isArray(parsed?.payments) ? parsed.payments : [],
    poolMessages: Array.isArray(parsed?.poolMessages) ? parsed.poolMessages : [],
    otpChallenges:
      parsed?.otpChallenges && typeof parsed.otpChallenges === 'object' ? parsed.otpChallenges : {},
    passwordResets:
      parsed?.passwordResets && typeof parsed.passwordResets === 'object' ? parsed.passwordResets : {},
    notifications: Array.isArray(parsed?.notifications) ? parsed.notifications : [],
    poolCandidates: []
  };
}

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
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

export function buildSupabaseHeaders(key, extra = {}) {
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
    ...extra
  };
  // New opaque sb_secret_ keys must not be sent as JWT in Authorization unless identical;
  // legacy JWT service_role keys require Authorization: Bearer <jwt>.
  if (!String(key).startsWith('sb_')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

async function sbRequest(sb, resourcePath, options = {}) {
  const url = `${sb.url}/rest/v1/${resourcePath}`;
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: buildSupabaseHeaders(sb.key, options.headers || {}),
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Supabase ${options.method || 'GET'} ${resourcePath} failed (${res.status}): ${errText}`);
  }
  if (res.status === 204) return [];
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

function toUserRow(u) {
  return {
    id: u.id,
    role: u.role || 'passenger',
    full_name: u.fullName || '',
    phone: u.phone || '',
    email: u.email || '',
    password_hash: u.passwordHash || '',
    gender: u.gender || 'prefer_not_to_say',
    profile_completed: Boolean(u.profileCompleted),
    kyc_verified: Boolean(u.kycVerified),
    kyc_method: u.kycMethod || '',
    women_only_preferred: Boolean(u.womenOnlyPreferred),
    emergency_contact_name: u.emergencyContactName || '',
    emergency_contact_phone: u.emergencyContactPhone || '',
    auto_share_night_trips: u.autoShareNightTrips !== false,
    preferred_cab_category: u.preferredCabCategory || 'sedan',
    max_wait_minutes: Number(u.maxWaitMinutes || 20),
    default_solo_fallback: u.defaultSoloFallback !== false,
    preferred_payment_method: u.preferredPaymentMethod || 'upi',
    corporate_email: u.corporateEmail || '',
    saved_places: Array.isArray(u.savedPlaces) ? u.savedPlaces : [],
    driver_profile: u.driverProfile || null,
    data: u,
    created_at: u.createdAt || new Date().toISOString(),
    updated_at: u.updatedAt || new Date().toISOString()
  };
}

function fromUserRow(row) {
  if (row?.data && row.data.id) return row.data;
  return {
    id: row.id,
    role: row.role,
    fullName: row.full_name,
    phone: row.phone,
    email: row.email,
    passwordHash: row.password_hash,
    gender: row.gender,
    profileCompleted: Boolean(row.profile_completed),
    kycVerified: Boolean(row.kyc_verified),
    kycMethod: row.kyc_method,
    womenOnlyPreferred: Boolean(row.women_only_preferred),
    emergencyContactName: row.emergency_contact_name,
    emergencyContactPhone: row.emergency_contact_phone,
    autoShareNightTrips: Boolean(row.auto_share_night_trips),
    preferredCabCategory: row.preferred_cab_category,
    maxWaitMinutes: row.max_wait_minutes,
    defaultSoloFallback: Boolean(row.default_solo_fallback),
    preferredPaymentMethod: row.preferred_payment_method,
    corporateEmail: row.corporate_email,
    savedPlaces: row.saved_places || [],
    driverProfile: row.driver_profile || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function toFlightRow(f) {
  return {
    flight_number: f.flightNumber,
    airline: f.airline || '',
    origin: f.origin || '',
    airport_code: f.airportCode || '',
    terminal: f.terminal || 'T1',
    flight_type: f.flightType || 'domestic',
    scheduled_arrival_time: f.scheduledArrivalTime || '',
    data: f,
    updated_at: f.updatedAt || new Date().toISOString()
  };
}

function toBookingRow(b) {
  return {
    id: b.id,
    user_id: b.userId || null,
    pool_id: b.poolId || null,
    flight_number: b.flightNumber || '',
    airport_code: b.airportCode || '',
    travel_date: b.travelDate || '',
    status: b.status || 'BOOKED',
    data: b,
    created_at: b.createdAt || new Date().toISOString(),
    updated_at: b.updatedAt || new Date().toISOString()
  };
}

function toPoolRow(p) {
  return {
    id: p.id,
    primary_booking_id: p.primaryBookingId || null,
    user_id: p.userId || null,
    airport_code: p.airportCode || '',
    terminal: p.terminal || '',
    cab_category: p.cabCategory || 'sedan',
    status: p.status || 'POOL_MATCHED',
    women_only: Boolean(p.womenOnly),
    share_token: p.trip?.shareToken || null,
    data: p,
    created_at: p.createdAt || new Date().toISOString(),
    updated_at: p.updatedAt || new Date().toISOString()
  };
}

function toSosRow(s) {
  return {
    id: s.id,
    pool_id: s.poolId || null,
    user_id: s.userId || null,
    passenger_name: s.passengerName || '',
    emergency_contact: s.emergencyContact || '',
    airport_code: s.airportCode || '',
    status: s.status || 'ACTIVE',
    data: s,
    created_at: s.createdAt || new Date().toISOString(),
    resolved_at: s.resolvedAt || null
  };
}

function toComplaintRow(c) {
  return {
    id: c.id,
    user_id: c.userId || null,
    user_name: c.userName || 'Guest',
    contact_email: c.contactEmail || '',
    category: c.category || 'Ride Experience',
    booking_ref: c.bookingRef || '',
    subject: c.subject || '',
    details: c.details || '',
    status: c.status || 'OPEN',
    data: c,
    created_at: c.createdAt || new Date().toISOString()
  };
}

function toPolicyRow(p) {
  return {
    domain: p.domain,
    id: p.id,
    company_name: p.companyName || '',
    min_cab_category: p.minCabCategory || 'sedan',
    enforce_women_only_at_night: p.enforceWomenOnlyAtNight !== false,
    consolidated_billing: p.consolidatedBilling !== false,
    data: p,
    updated_at: new Date().toISOString()
  };
}

async function upsertRows(sb, table, onConflictCol, rows) {
  if (!rows || rows.length === 0) return;
  await sbRequest(sb, `${table}?on_conflict=${encodeURIComponent(onConflictCol)}`, {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: rows
  });
}

async function deleteByKeys(sb, table, keyCol, keys) {
  if (!keys || keys.length === 0) return;
  const encoded = keys.map((k) => `"${String(k).replace(/"/g, '\\"')}"`).join(',');
  await sbRequest(sb, `${table}?${encodeURIComponent(keyCol)}=in.(${encoded})`, {
    method: 'DELETE',
    headers: { Prefer: 'return=minimal' }
  });
}

function diffCollection(prevArr, nextArr, keyFn, toRowFn) {
  const prevMap = new Map((prevArr || []).map((item) => [keyFn(item), JSON.stringify(item)]));
  const nextMap = new Map((nextArr || []).map((item) => [keyFn(item), item]));

  const upserts = [];
  for (const [key, item] of nextMap.entries()) {
    const serialized = JSON.stringify(item);
    if (prevMap.get(key) !== serialized) {
      upserts.push(toRowFn(item));
    }
  }

  const deletes = [];
  for (const key of prevMap.keys()) {
    if (!nextMap.has(key)) {
      deletes.push(key);
    }
  }
  return { upserts, deletes };
}

async function syncStateToSupabase(sb, prevState, nextState) {
  const prev = prevState || {
    users: [],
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
    payments: [],
    poolMessages: [],
    otpChallenges: {},
    passwordResets: {},
    notifications: []
  };

  // 1. Users first (referenced by sessions, bookings, pools, sos, complaints)
  const usersDiff = diffCollection(prev.users, nextState.users, (u) => u.id, toUserRow);
  await upsertRows(sb, 'users', 'id', usersDiff.upserts);

  // 2. Sessions
  const prevSessions = Object.entries(prev.sessions || {}).map(([token, userId]) => ({ token, userId }));
  const nextSessions = Object.entries(nextState.sessions || {}).map(([token, userId]) => ({ token, userId }));
  const sessionsDiff = diffCollection(
    prevSessions,
    nextSessions,
    (s) => s.token,
    (s) => ({ token: s.token, user_id: s.userId })
  );
  await upsertRows(sb, 'sessions', 'token', sessionsDiff.upserts);
  await deleteByKeys(sb, 'sessions', 'token', sessionsDiff.deletes);

  // 3. Pools (referenced by sos_incidents) & Bookings & Flights
  const flightsDiff = diffCollection(
    prev.customFlights,
    nextState.customFlights,
    (f) => f.flightNumber,
    toFlightRow
  );
  const poolsDiff = diffCollection(prev.pools, nextState.pools, (p) => p.id, toPoolRow);
  const bookingsDiff = diffCollection(prev.bookings, nextState.bookings, (b) => b.id, toBookingRow);

  await Promise.all([
    upsertRows(sb, 'custom_flights', 'flight_number', flightsDiff.upserts),
    upsertRows(sb, 'pools', 'id', poolsDiff.upserts),
    upsertRows(sb, 'bookings', 'id', bookingsDiff.upserts)
  ]);

  // 4. Child & independent records
  const sosDiff = diffCollection(prev.sosIncidents, nextState.sosIncidents, (s) => s.id, toSosRow);
  const cmpDiff = diffCollection(prev.complaints, nextState.complaints, (c) => c.id, toComplaintRow);
  const polDiff = diffCollection(
    prev.corporatePolicies,
    nextState.corporatePolicies,
    (p) => p.domain,
    toPolicyRow
  );
  const b2bDiff = diffCollection(
    prev.b2bDispatches,
    nextState.b2bDispatches,
    (d) => d.id,
    (d) => ({ id: d.id, data: d, created_at: d.createdAt || new Date().toISOString() })
  );

  const kvKeys = [
    ['airportsCache', {}],
    ['flightDelays', {}],
    ['payments', []],
    ['poolMessages', []],
    ['otpChallenges', {}],
    ['passwordResets', {}],
    ['notifications', []]
  ];
  const kvUpserts = [];
  for (const [k, defVal] of kvKeys) {
    const prevVal = prev[k] ?? defVal;
    const nextVal = nextState[k] ?? defVal;
    if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
      kvUpserts.push({
        key: k,
        value: nextVal,
        updated_at: new Date().toISOString()
      });
    }
  }

  await Promise.all([
    upsertRows(sb, 'sos_incidents', 'id', sosDiff.upserts),
    upsertRows(sb, 'complaints', 'id', cmpDiff.upserts),
    upsertRows(sb, 'corporate_policies', 'domain', polDiff.upserts),
    upsertRows(sb, 'b2b_dispatches', 'id', b2bDiff.upserts),
    upsertRows(sb, 'app_kv', 'key', kvUpserts)
  ]);

  // Deletes (reverse dependency order)
  await Promise.all([
    deleteByKeys(sb, 'sos_incidents', 'id', sosDiff.deletes),
    deleteByKeys(sb, 'complaints', 'id', cmpDiff.deletes),
    deleteByKeys(sb, 'bookings', 'id', bookingsDiff.deletes),
    deleteByKeys(sb, 'corporate_policies', 'domain', polDiff.deletes),
    deleteByKeys(sb, 'b2b_dispatches', 'id', b2bDiff.deletes),
    deleteByKeys(sb, 'custom_flights', 'flight_number', flightsDiff.deletes)
  ]);
  await deleteByKeys(sb, 'pools', 'id', poolsDiff.deletes);
  await deleteByKeys(sb, 'users', 'id', usersDiff.deletes);
}

async function hydrateFromSupabase(sb) {
  const [
    usersRows,
    sessionsRows,
    flightsRows,
    bookingsRows,
    poolsRows,
    sosRows,
    complaintsRows,
    policiesRows,
    b2bRows,
    kvRows
  ] = await Promise.all([
    sbRequest(sb, 'users?select=*&order=created_at.asc'),
    sbRequest(sb, 'sessions?select=token,user_id'),
    sbRequest(sb, 'custom_flights?select=data&order=updated_at.desc'),
    sbRequest(sb, 'bookings?select=data&order=created_at.desc'),
    sbRequest(sb, 'pools?select=data&order=created_at.desc'),
    sbRequest(sb, 'sos_incidents?select=data&order=created_at.desc'),
    sbRequest(sb, 'complaints?select=data&order=created_at.desc'),
    sbRequest(sb, 'corporate_policies?select=data'),
    sbRequest(sb, 'b2b_dispatches?select=data&order=created_at.desc'),
    sbRequest(sb, 'app_kv?select=key,value')
  ]);

  const sessions = {};
  for (const row of sessionsRows || []) {
    if (row?.token && row?.user_id) sessions[row.token] = row.user_id;
  }

  const kvMap = {};
  for (const row of kvRows || []) {
    if (row?.key) kvMap[row.key] = row.value || {};
  }

  const hydrated = normalizeParsedState({
    users: (usersRows || []).map(fromUserRow),
    sessions,
    customFlights: (flightsRows || []).map((r) => r.data).filter(Boolean),
    bookings: (bookingsRows || []).map((r) => r.data).filter(Boolean),
    pools: (poolsRows || []).map((r) => r.data).filter(Boolean),
    sosIncidents: (sosRows || []).map((r) => r.data).filter(Boolean),
    complaints: (complaintsRows || []).map((r) => r.data).filter(Boolean),
    corporatePolicies: (policiesRows || []).map((r) => r.data).filter(Boolean),
    b2bDispatches: (b2bRows || []).map((r) => r.data).filter(Boolean),
    airportsCache: kvMap.airportsCache || {},
    flightDelays: kvMap.flightDelays || {},
    payments: Array.isArray(kvMap.payments) ? kvMap.payments : [],
    poolMessages: Array.isArray(kvMap.poolMessages) ? kvMap.poolMessages : [],
    otpChallenges: kvMap.otpChallenges || {},
    passwordResets: kvMap.passwordResets || {},
    notifications: Array.isArray(kvMap.notifications) ? kvMap.notifications : []
  });

  // If the Supabase users table had no rows yet, ensure bootstrap admin user is seeded remotely
  if (!usersRows || usersRows.length === 0) {
    await upsertRows(sb, 'users', 'id', hydrated.users.map(toUserRow));
  }

  lastHydratedState = cloneState(hydrated);
  writeLocalFile(hydrated);
  return hydrated;
}

export async function hydrateRemoteStore() {
  const sb = getSupabaseConfig();
  if (sb) {
    try {
      await hydrateFromSupabase(sb);
    } catch (err) {
      console.error('[vayora-store] Supabase hydrate failed:', err?.message || err);
      if (!fs.existsSync(getDbPath())) {
        writeLocalFile(createInitialState());
      }
    }
    return;
  }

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
  const normalized = normalizeParsedState(state);
  writeLocalFile(normalized);

  const sb = getSupabaseConfig();
  if (sb) {
    const nextSnapshot = cloneState(normalized);
    const prevSnapshot = lastHydratedState ? cloneState(lastHydratedState) : null;
    lastHydratedState = nextSnapshot;
    pendingFlush = pendingFlush
      .then(() => syncStateToSupabase(sb, prevSnapshot, nextSnapshot))
      .catch((err) => {
        console.error('[vayora-store] Supabase flush failed:', err?.message || err);
        return null;
      });
    return;
  }

  const redis = getRedisConfig();
  if (redis) {
    const serialized = JSON.stringify(normalized);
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
