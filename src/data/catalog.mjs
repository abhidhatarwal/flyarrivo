export const LUGGAGE_WEIGHTS = {
  cabin: 1,
  checkin: 2,
  oversized: 3
};

export const AIRPORT_ACCESS_FEE = 80;

export const VEHICLE_CATEGORIES = [
  { id: 'economy', name: 'Economy', maxSeats: 3, maxLuggageScore: 4, fareMultiplier: 1.0 },
  { id: 'sedan', name: 'Sedan', maxSeats: 3, maxLuggageScore: 6, fareMultiplier: 1.22 },
  { id: 'suv', name: 'SUV', maxSeats: 5, maxLuggageScore: 10, fareMultiplier: 1.52 },
  { id: 'luxury', name: 'Luxury', maxSeats: 3, maxLuggageScore: 7, fareMultiplier: 2.15 }
];

export const AIRPORTS = [
  {
    code: 'DEL',
    name: 'Indira Gandhi International Airport',
    city: 'Delhi NCR',
    terminals: ['T3', 'T2', 'T1'],
    lat: 28.5562,
    lng: 77.1
  },
  {
    code: 'BOM',
    name: 'Chhatrapati Shivaji Maharaj International Airport',
    city: 'Mumbai',
    terminals: ['T2', 'T1'],
    lat: 19.0896,
    lng: 72.8656
  },
  {
    code: 'BLR',
    name: 'Kempegowda International Airport',
    city: 'Bengaluru',
    terminals: ['T1', 'T2'],
    lat: 13.1986,
    lng: 77.7066
  }
];

export const FLIGHTS = [
  {
    flightNumber: 'AI-302',
    airline: 'Air India',
    origin: 'SIN',
    airportCode: 'DEL',
    terminal: 'T3',
    flightType: 'international',
    scheduledArrivalTime: '22:15',
    status: 'On Time'
  },
  {
    flightNumber: '6E-214',
    airline: 'IndiGo',
    origin: 'BOM',
    airportCode: 'DEL',
    terminal: 'T1',
    flightType: 'domestic',
    scheduledArrivalTime: '22:30',
    status: 'On Time'
  },
  {
    flightNumber: 'UK-835',
    airline: 'Air India Express',
    origin: 'BLR',
    airportCode: 'DEL',
    terminal: 'T3',
    flightType: 'domestic',
    scheduledArrivalTime: '22:40',
    status: 'On Time'
  },
  {
    flightNumber: 'AI-505',
    airline: 'Air India',
    origin: 'HYD',
    airportCode: 'DEL',
    terminal: 'T3',
    flightType: 'domestic',
    scheduledArrivalTime: '14:20',
    status: 'On Time'
  },
  {
    flightNumber: 'AI-804',
    airline: 'Air India',
    origin: 'DXB',
    airportCode: 'BOM',
    terminal: 'T2',
    flightType: 'international',
    scheduledArrivalTime: '21:50',
    status: 'On Time'
  },
  {
    flightNumber: '6E-512',
    airline: 'IndiGo',
    origin: 'DEL',
    airportCode: 'BLR',
    terminal: 'T1',
    flightType: 'domestic',
    scheduledArrivalTime: '23:10',
    status: 'On Time'
  }
];

export const PNR_REGISTRY = {
  PNR8842AI: {
    pnr: 'PNR8842AI',
    flightNumber: 'AI-302',
    passengerName: 'Aarav Sharma'
  },
  PNR4419AI: {
    pnr: 'PNR4419AI',
    flightNumber: 'AI-302',
    passengerName: 'Priya Nair'
  },
  PNR99216E: {
    pnr: 'PNR99216E',
    flightNumber: '6E-214',
    passengerName: 'Rohan Mehta'
  },
  PNR7710UK: {
    pnr: 'PNR7710UK',
    flightNumber: 'UK-835',
    passengerName: 'Ananya Verma'
  }
};

export const KNOWN_PLACES = [
  { id: 'del-gurgaon-cyber', airportCode: 'DEL', corridorId: 'gurgaon', label: 'Cyber City, Gurgaon', area: 'Gurugram, Haryana', lat: 28.495, lng: 77.089 },
  { id: 'del-gurgaon-mg', airportCode: 'DEL', corridorId: 'gurgaon', label: 'MG Road, Gurgaon', area: 'Gurugram, Haryana', lat: 28.4807, lng: 77.0802 },
  { id: 'del-gurgaon-golf', airportCode: 'DEL', corridorId: 'gurgaon', label: 'Golf Course Road, Gurgaon', area: 'Gurugram, Haryana', lat: 28.4595, lng: 77.099 },
  { id: 'del-gurgaon-sohna', airportCode: 'DEL', corridorId: 'gurgaon', label: 'Sohna Road, Gurgaon', area: 'Gurugram, Haryana', lat: 28.418, lng: 77.042 },
  { id: 'del-south-vasant', airportCode: 'DEL', corridorId: 'south-delhi', label: 'Vasant Kunj, New Delhi', area: 'South West Delhi', lat: 28.5245, lng: 77.155 },
  { id: 'del-south-hauz', airportCode: 'DEL', corridorId: 'south-delhi', label: 'Hauz Khas, New Delhi', area: 'South Delhi', lat: 28.5494, lng: 77.2001 },
  { id: 'del-south-saket', airportCode: 'DEL', corridorId: 'south-delhi', label: 'Saket, New Delhi', area: 'South Delhi', lat: 28.5244, lng: 77.2066 },
  { id: 'del-central-cp', airportCode: 'DEL', corridorId: 'central-delhi', label: 'Connaught Place, New Delhi', area: 'Central Delhi', lat: 28.6315, lng: 77.2167 },
  { id: 'del-noida-18', airportCode: 'DEL', corridorId: 'noida', label: 'Sector 18, Noida', area: 'Noida, Uttar Pradesh', lat: 28.5708, lng: 77.3261 },
  { id: 'del-noida-62', airportCode: 'DEL', corridorId: 'noida', label: 'Sector 62, Noida', area: 'Noida, Uttar Pradesh', lat: 28.6279, lng: 77.3649 },
  { id: 'del-aerocity', airportCode: 'DEL', corridorId: 'aerocity', label: 'Aerocity Hospitality District', area: 'New Delhi', lat: 28.5504, lng: 77.1211 },
  { id: 'bom-bkc', airportCode: 'BOM', corridorId: 'bandra-south', label: 'Bandra Kurla Complex (BKC)', area: 'Mumbai, Maharashtra', lat: 19.0652, lng: 72.8686 },
  { id: 'bom-bandra-west', airportCode: 'BOM', corridorId: 'bandra-south', label: 'Bandra West, Pali Hill', area: 'Mumbai, Maharashtra', lat: 19.0607, lng: 72.8295 },
  { id: 'bom-worli', airportCode: 'BOM', corridorId: 'bandra-south', label: 'Worli Sea Face, South Mumbai', area: 'Mumbai, Maharashtra', lat: 19.0096, lng: 72.8157 },
  { id: 'bom-powai', airportCode: 'BOM', corridorId: 'powai', label: 'Hiranandani Gardens, Powai', area: 'Mumbai, Maharashtra', lat: 19.1197, lng: 72.9051 },
  { id: 'bom-colaba', airportCode: 'BOM', corridorId: 'bandra-south', label: 'Colaba, South Mumbai', area: 'Mumbai, Maharashtra', lat: 18.9067, lng: 72.8147 },
  { id: 'blr-indiranagar', airportCode: 'BLR', corridorId: 'east-cbd', label: 'Indiranagar 100ft Road', area: 'Bengaluru, Karnataka', lat: 12.9784, lng: 77.6408 },
  { id: 'blr-koramangala', airportCode: 'BLR', corridorId: 'east-cbd', label: 'Koramangala 4th Block', area: 'Bengaluru, Karnataka', lat: 12.9352, lng: 77.6245 },
  { id: 'blr-hsr', airportCode: 'BLR', corridorId: 'east-cbd', label: 'HSR Layout Sector 2', area: 'Bengaluru, Karnataka', lat: 12.9121, lng: 77.6446 },
  { id: 'blr-whitefield', airportCode: 'BLR', corridorId: 'whitefield', label: 'ITPL, Whitefield', area: 'Bengaluru, Karnataka', lat: 12.985, lng: 77.736 },
  { id: 'blr-mg-road', airportCode: 'BLR', corridorId: 'central-cbd', label: 'MG Road, Bengaluru', area: 'Bengaluru, Karnataka', lat: 12.9756, lng: 77.6066 }
];
