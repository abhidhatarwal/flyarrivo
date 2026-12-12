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

const SEED_PASS_USER = hashPassword('arrivo123', 'seeduser1');
const SEED_PASS_ADMIN = hashPassword('admin123', 'seedadmin');
const SEED_PASS_DRIVER = hashPassword('driver123', 'seeddriver');

function createSeedUsers() {
  const now = new Date().toISOString();
  return [
    {
      id: 'usr-primary',
      role: 'passenger',
      fullName: 'Aarav Sharma',
      phone: '+91 98100 44210',
      email: 'aarav.sharma@example.com',
      passwordHash: SEED_PASS_USER,
      gender: 'prefer_not_to_say',
      profileCompleted: true,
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
      createdAt: now,
      updatedAt: now
    },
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
      kycMethod: 'Internal Admin Verified',
      womenOnlyPreferred: false,
      emergencyContactName: 'Arrivo Safety Desk',
      emergencyContactPhone: '+91 1800 112 911',
      autoShareNightTrips: true,
      preferredCabCategory: 'sedan',
      maxWaitMinutes: 20,
      defaultSoloFallback: true,
      preferredPaymentMethod: 'corporate',
      corporateEmail: 'ops@arrivo.app',
      savedPlaces: [],
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'usr-driver',
      role: 'driver',
      driverId: 'DRV-101',
      fullName: 'Rajesh Kumar',
      phone: '+91 98100 77412',
      email: 'driver@arrivo.app',
      passwordHash: SEED_PASS_DRIVER,
      gender: 'male',
      profileCompleted: true,
      kycVerified: true,
      kycMethod: 'Commercial DL + Police Verified',
      womenOnlyPreferred: false,
      emergencyContactName: 'Fleet Dispatch',
      emergencyContactPhone: '+91 1800 112 911',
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

function createSeedCandidates() {
  return [
    {
      id: 'CAND-ROHAN-AI302',
      isCandidate: true,
      passenger: { id: 'usr-c1', fullName: 'Rohan Verma', kycVerified: true, gender: 'male' },
      flightNumber: 'AI-302',
      flightStatus: 'Landed · Baggage Belt 4',
      flightType: 'international',
      airportCode: 'DEL',
      terminal: 'T3',
      scheduledArrivalTime: '22:15',
      delayMinutes: 0,
      curbsideReadyTime: '22:58',
      destinationLabel: 'Cyber City, Gurgaon',
      corridorId: 'gurgaon',
      dropPin: { lat: 28.495, lng: 77.089, label: 'Cyber City, Gurgaon', confirmed: true },
      passengers: 1,
      luggage: { cabin: 1, checkin: 1, oversized: 0 },
      totalLuggageScore: 3,
      vehicleCategory: 'sedan',
      maxWaitMinutes: 25,
      womenOnly: false
    },
    {
      id: 'CAND-ANANYA-AI302',
      isCandidate: true,
      passenger: { id: 'usr-c2', fullName: 'Ananya Kapoor', kycVerified: true, gender: 'female' },
      flightNumber: 'AI-302',
      flightStatus: 'Landed · Walking to Exit',
      flightType: 'international',
      airportCode: 'DEL',
      terminal: 'T3',
      scheduledArrivalTime: '22:15',
      delayMinutes: 0,
      curbsideReadyTime: '22:40',
      destinationLabel: 'Golf Course Road, Gurgaon',
      corridorId: 'gurgaon',
      dropPin: { lat: 28.4595, lng: 77.099, label: 'Golf Course Road, Gurgaon', confirmed: true },
      passengers: 1,
      luggage: { cabin: 1, checkin: 0, oversized: 0 },
      totalLuggageScore: 1,
      vehicleCategory: 'sedan',
      maxWaitMinutes: 25,
      womenOnly: false
    },
    {
      id: 'CAND-NEHA-AI302-W',
      isCandidate: true,
      passenger: { id: 'usr-c3', fullName: 'Neha Singh', kycVerified: true, gender: 'female' },
      flightNumber: 'AI-302',
      flightStatus: 'Landed · Baggage Belt 4',
      flightType: 'international',
      airportCode: 'DEL',
      terminal: 'T3',
      scheduledArrivalTime: '22:15',
      delayMinutes: 0,
      curbsideReadyTime: '22:58',
      destinationLabel: 'Cyber City, Gurgaon',
      corridorId: 'gurgaon',
      dropPin: { lat: 28.494, lng: 77.088, label: 'DLF CyberHub, Gurgaon', confirmed: true },
      passengers: 1,
      luggage: { cabin: 1, checkin: 1, oversized: 0 },
      totalLuggageScore: 3,
      vehicleCategory: 'sedan',
      maxWaitMinutes: 25,
      womenOnly: true
    },
    {
      id: 'CAND-MEERA-6E214-W',
      isCandidate: true,
      passenger: { id: 'usr-c4', fullName: 'Meera Joshi', kycVerified: true, gender: 'female' },
      flightNumber: '6E-214',
      flightStatus: 'On Approach · On Time',
      flightType: 'domestic',
      airportCode: 'DEL',
      terminal: 'T1',
      scheduledArrivalTime: '22:30',
      delayMinutes: 0,
      curbsideReadyTime: '22:58',
      destinationLabel: 'Golf Course Road, Gurgaon',
      corridorId: 'gurgaon',
      dropPin: { lat: 28.461, lng: 77.097, label: 'Golf Course Road, Gurgaon', confirmed: true },
      passengers: 1,
      luggage: { cabin: 1, checkin: 1, oversized: 0 },
      totalLuggageScore: 3,
      vehicleCategory: 'sedan',
      maxWaitMinutes: 30,
      womenOnly: true
    },
    {
      id: 'CAND-KABIR-UK835',
      isCandidate: true,
      passenger: { id: 'usr-c5', fullName: 'Kabir Malhotra', kycVerified: true, gender: 'male' },
      flightNumber: 'UK-835',
      flightStatus: 'In Flight · On Time',
      flightType: 'domestic',
      airportCode: 'DEL',
      terminal: 'T3',
      scheduledArrivalTime: '22:40',
      delayMinutes: 0,
      curbsideReadyTime: '22:50',
      destinationLabel: 'MG Road, Gurgaon',
      corridorId: 'gurgaon',
      dropPin: { lat: 28.4807, lng: 77.0802, label: 'MG Road, Gurgaon', confirmed: true },
      passengers: 1,
      luggage: { cabin: 1, checkin: 0, oversized: 0 },
      totalLuggageScore: 1,
      vehicleCategory: 'sedan',
      maxWaitMinutes: 25,
      womenOnly: false
    },
    {
      id: 'CAND-DEV-AI804',
      isCandidate: true,
      passenger: { id: 'usr-c6', fullName: 'Dev Patel', kycVerified: true, gender: 'male' },
      flightNumber: 'AI-804',
      flightStatus: 'Landed · Immigration',
      flightType: 'international',
      airportCode: 'BOM',
      terminal: 'T2',
      scheduledArrivalTime: '21:50',
      delayMinutes: 0,
      curbsideReadyTime: '22:33',
      destinationLabel: 'Bandra Kurla Complex (BKC)',
      corridorId: 'bandra-south',
      dropPin: { lat: 19.0652, lng: 72.8686, label: 'BKC, Mumbai', confirmed: true },
      passengers: 1,
      luggage: { cabin: 1, checkin: 1, oversized: 0 },
      totalLuggageScore: 3,
      vehicleCategory: 'sedan',
      maxWaitMinutes: 25,
      womenOnly: false
    }
  ];
}

function createInitialState() {
  return {
    users: createSeedUsers(),
    sessions: {},
    bookings: [],
    pools: [],
    customFlights: [],
    flightDelays: {},
    sosIncidents: [],
    complaints: [],
    corporatePolicies: [
      {
        id: 'corp-acme',
        companyName: 'Acme Corp India',
        domain: 'acme.com',
        minCabCategory: 'sedan',
        enforceWomenOnlyAtNight: true,
        consolidatedBilling: true
      }
    ],
    b2bDispatches: [],
    poolCandidates: createSeedCandidates()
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
      flightDelays: parsed.flightDelays && typeof parsed.flightDelays === 'object' ? parsed.flightDelays : {},
      sosIncidents: Array.isArray(parsed.sosIncidents) ? parsed.sosIncidents : [],
      complaints: Array.isArray(parsed.complaints) ? parsed.complaints : [],
      corporatePolicies: Array.isArray(parsed.corporatePolicies)
        ? parsed.corporatePolicies
        : base.corporatePolicies,
      b2bDispatches: Array.isArray(parsed.b2bDispatches) ? parsed.b2bDispatches : [],
      poolCandidates:
        Array.isArray(parsed.poolCandidates) && parsed.poolCandidates.length > 0
          ? parsed.poolCandidates
          : base.poolCandidates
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
