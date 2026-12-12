// Real-world scheduled airport arrival flights database (India + International hubs)
export const SCHEDULED_FLIGHTS_DB = [
  // Delhi (DEL)
  { flightNumber: 'AI-302', airline: 'Air India', origin: 'SIN (Singapore)', airportCode: 'DEL', terminal: 'T3', flightType: 'international', scheduledArrivalTime: '22:15', aircraft: 'B787-8', status: 'On Time' },
  { flightNumber: 'AI-102', airline: 'Air India', origin: 'JFK (New York)', airportCode: 'DEL', terminal: 'T3', flightType: 'international', scheduledArrivalTime: '11:35', aircraft: 'A350-900', status: 'On Time' },
  { flightNumber: 'AI-162', airline: 'Air India', origin: 'LHR (London Heathrow)', airportCode: 'DEL', terminal: 'T3', flightType: 'international', scheduledArrivalTime: '09:40', aircraft: 'B777-300ER', status: 'On Time' },
  { flightNumber: 'AI-505', airline: 'Air India', origin: 'HYD (Hyderabad)', airportCode: 'DEL', terminal: 'T3', flightType: 'domestic', scheduledArrivalTime: '14:20', aircraft: 'A320neo', status: 'On Time' },
  { flightNumber: 'AI-864', airline: 'Air India', origin: 'BOM (Mumbai)', airportCode: 'DEL', terminal: 'T3', flightType: 'domestic', scheduledArrivalTime: '21:10', aircraft: 'A321neo', status: 'On Time' },
  { flightNumber: '6E-214', airline: 'IndiGo', origin: 'BOM (Mumbai)', airportCode: 'DEL', terminal: 'T1', flightType: 'domestic', scheduledArrivalTime: '22:30', aircraft: 'A321neo', status: 'On Time' },
  { flightNumber: '6E-2045', airline: 'IndiGo', origin: 'BLR (Bengaluru)', airportCode: 'DEL', terminal: 'T2', flightType: 'domestic', scheduledArrivalTime: '19:45', aircraft: 'A320neo', status: 'On Time' },
  { flightNumber: '6E-6112', airline: 'IndiGo', origin: 'CCU (Kolkata)', airportCode: 'DEL', terminal: 'T2', flightType: 'domestic', scheduledArrivalTime: '20:30', aircraft: 'A320neo', status: 'On Time' },
  { flightNumber: '6E-1402', airline: 'IndiGo', origin: 'DXB (Dubai)', airportCode: 'DEL', terminal: 'T3', flightType: 'international', scheduledArrivalTime: '23:05', aircraft: 'A321neo', status: 'On Time' },
  { flightNumber: 'UK-835', airline: 'Air India Express', origin: 'BLR (Bengaluru)', airportCode: 'DEL', terminal: 'T3', flightType: 'domestic', scheduledArrivalTime: '22:40', aircraft: 'A320neo', status: 'On Time' },
  { flightNumber: 'QP-1124', airline: 'Akasa Air', origin: 'BOM (Mumbai)', airportCode: 'DEL', terminal: 'T1', flightType: 'domestic', scheduledArrivalTime: '18:15', aircraft: 'B737 MAX', status: 'On Time' },
  { flightNumber: 'SG-8194', airline: 'SpiceJet', origin: 'GOI (Goa)', airportCode: 'DEL', terminal: 'T3', flightType: 'domestic', scheduledArrivalTime: '21:55', aircraft: 'B737-800', status: 'On Time' },
  { flightNumber: 'EK-512', airline: 'Emirates', origin: 'DXB (Dubai)', airportCode: 'DEL', terminal: 'T3', flightType: 'international', scheduledArrivalTime: '21:35', aircraft: 'B777-300ER', status: 'On Time' },
  { flightNumber: 'SQ-406', airline: 'Singapore Airlines', origin: 'SIN (Singapore)', airportCode: 'DEL', terminal: 'T3', flightType: 'international', scheduledArrivalTime: '20:10', aircraft: 'A350-900', status: 'On Time' },
  { flightNumber: 'LH-760', airline: 'Lufthansa', origin: 'FRA (Frankfurt)', airportCode: 'DEL', terminal: 'T3', flightType: 'international', scheduledArrivalTime: '01:15', aircraft: 'B747-8', status: 'On Time' },
  { flightNumber: 'BA-257', airline: 'British Airways', origin: 'LHR (London Heathrow)', airportCode: 'DEL', terminal: 'T3', flightType: 'international', scheduledArrivalTime: '01:55', aircraft: 'B787-9', status: 'On Time' },
  { flightNumber: 'QR-578', airline: 'Qatar Airways', origin: 'DOH (Doha)', airportCode: 'DEL', terminal: 'T3', flightType: 'international', scheduledArrivalTime: '02:20', aircraft: 'B787-8', status: 'On Time' },

  // Mumbai (BOM)
  { flightNumber: 'AI-804', airline: 'Air India', origin: 'DXB (Dubai)', airportCode: 'BOM', terminal: 'T2', flightType: 'international', scheduledArrivalTime: '21:50', aircraft: 'A321neo', status: 'On Time' },
  { flightNumber: 'AI-665', airline: 'Air India', origin: 'DEL (Delhi)', airportCode: 'BOM', terminal: 'T2', flightType: 'domestic', scheduledArrivalTime: '20:05', aircraft: 'A320neo', status: 'On Time' },
  { flightNumber: '6E-5312', airline: 'IndiGo', origin: 'BLR (Bengaluru)', airportCode: 'BOM', terminal: 'T2', flightType: 'domestic', scheduledArrivalTime: '21:25', aircraft: 'A320neo', status: 'On Time' },
  { flightNumber: '6E-674', airline: 'IndiGo', origin: 'MAA (Chennai)', airportCode: 'BOM', terminal: 'T1', flightType: 'domestic', scheduledArrivalTime: '17:50', aircraft: 'A320', status: 'On Time' },
  { flightNumber: 'QP-1302', airline: 'Akasa Air', origin: 'GOI (Goa)', airportCode: 'BOM', terminal: 'T1', flightType: 'domestic', scheduledArrivalTime: '22:10', aircraft: 'B737 MAX', status: 'On Time' },
  { flightNumber: 'EK-500', airline: 'Emirates', origin: 'DXB (Dubai)', airportCode: 'BOM', terminal: 'T2', flightType: 'international', scheduledArrivalTime: '02:30', aircraft: 'A380-800', status: 'On Time' },
  { flightNumber: 'EY-206', airline: 'Etihad Airways', origin: 'AUH (Abu Dhabi)', airportCode: 'BOM', terminal: 'T2', flightType: 'international', scheduledArrivalTime: '03:15', aircraft: 'B787-9', status: 'On Time' },
  { flightNumber: 'SQ-424', airline: 'Singapore Airlines', origin: 'SIN (Singapore)', airportCode: 'BOM', terminal: 'T2', flightType: 'international', scheduledArrivalTime: '22:40', aircraft: 'A350-900', status: 'On Time' },

  // Bengaluru (BLR)
  { flightNumber: '6E-512', airline: 'IndiGo', origin: 'DEL (Delhi)', airportCode: 'BLR', terminal: 'T1', flightType: 'domestic', scheduledArrivalTime: '23:10', aircraft: 'A321neo', status: 'On Time' },
  { flightNumber: 'AI-504', airline: 'Air India', origin: 'DEL (Delhi)', airportCode: 'BLR', terminal: 'T2', flightType: 'domestic', scheduledArrivalTime: '22:05', aircraft: 'A320neo', status: 'On Time' },
  { flightNumber: 'IX-1842', airline: 'Air India Express', origin: 'HYD (Hyderabad)', airportCode: 'BLR', terminal: 'T2', flightType: 'domestic', scheduledArrivalTime: '19:20', aircraft: 'B737 MAX', status: 'On Time' },
  { flightNumber: 'QP-1519', airline: 'Akasa Air', origin: 'BOM (Mumbai)', airportCode: 'BLR', terminal: 'T1', flightType: 'domestic', scheduledArrivalTime: '21:40', aircraft: 'B737 MAX', status: 'On Time' },
  { flightNumber: 'EK-568', airline: 'Emirates', origin: 'DXB (Dubai)', airportCode: 'BLR', terminal: 'T2', flightType: 'international', scheduledArrivalTime: '02:50', aircraft: 'B777-300ER', status: 'On Time' },
  { flightNumber: 'LH-754', airline: 'Lufthansa', origin: 'FRA (Frankfurt)', airportCode: 'BLR', terminal: 'T2', flightType: 'international', scheduledArrivalTime: '01:40', aircraft: 'B747-8', status: 'On Time' },

  // Hyderabad (HYD), Chennai (MAA), Kolkata (CCU), Goa (GOI)
  { flightNumber: '6E-714', airline: 'IndiGo', origin: 'DEL (Delhi)', airportCode: 'HYD', terminal: 'T1', flightType: 'domestic', scheduledArrivalTime: '21:30', aircraft: 'A320neo', status: 'On Time' },
  { flightNumber: 'AI-542', airline: 'Air India', origin: 'BOM (Mumbai)', airportCode: 'HYD', terminal: 'T1', flightType: 'domestic', scheduledArrivalTime: '20:15', aircraft: 'A320neo', status: 'On Time' },
  { flightNumber: '6E-803', airline: 'IndiGo', origin: 'BLR (Bengaluru)', airportCode: 'MAA', terminal: 'T1', flightType: 'domestic', scheduledArrivalTime: '21:00', aircraft: 'A320neo', status: 'On Time' },
  { flightNumber: 'EK-544', airline: 'Emirates', origin: 'DXB (Dubai)', airportCode: 'MAA', terminal: 'T2', flightType: 'international', scheduledArrivalTime: '02:45', aircraft: 'B777-300ER', status: 'On Time' },
  { flightNumber: '6E-632', airline: 'IndiGo', origin: 'DEL (Delhi)', airportCode: 'CCU', terminal: 'T2', flightType: 'domestic', scheduledArrivalTime: '22:15', aircraft: 'A321neo', status: 'On Time' },
  { flightNumber: 'QP-1409', airline: 'Akasa Air', origin: 'BOM (Mumbai)', airportCode: 'GOI', terminal: 'T1', flightType: 'domestic', scheduledArrivalTime: '18:30', aircraft: 'B737 MAX', status: 'On Time' }
];

export const FLEET_DRIVERS = [
  {
    id: 'DRV-101',
    name: 'Rajesh Kumar',
    phoneMasked: '+91 98*** **412',
    rating: 4.92,
    tripsCompleted: 1840,
    airportCode: 'DEL',
    vehicleCategory: 'sedan',
    vehicleModel: 'Maruti Dzire Tour S (White)',
    licensePlate: 'DL 1Z C 4821',
    verified: true
  },
  {
    id: 'DRV-102',
    name: 'Vikram Singh',
    phoneMasked: '+91 98*** **789',
    rating: 4.95,
    tripsCompleted: 2310,
    airportCode: 'DEL',
    vehicleCategory: 'suv',
    vehicleModel: 'Toyota Innova Crysta (Silver)',
    licensePlate: 'DL 1Z D 9042',
    verified: true
  },
  {
    id: 'DRV-103',
    name: 'Sunita Devi',
    phoneMasked: '+91 97*** **318',
    rating: 4.97,
    tripsCompleted: 960,
    airportCode: 'DEL',
    vehicleCategory: 'sedan',
    vehicleModel: 'Honda Amaze (Pearl White)',
    licensePlate: 'DL 1Z E 3319',
    verified: true,
    femaleDriver: true
  },
  {
    id: 'DRV-104',
    name: 'Manoj Tiwari',
    phoneMasked: '+91 99*** **604',
    rating: 4.86,
    tripsCompleted: 1420,
    airportCode: 'DEL',
    vehicleCategory: 'economy',
    vehicleModel: 'Tata Tiago EV (Teal)',
    licensePlate: 'DL 1Z A 7710',
    verified: true
  },
  {
    id: 'DRV-105',
    name: 'Arvind Kapoor',
    phoneMasked: '+91 98*** **115',
    rating: 4.98,
    tripsCompleted: 890,
    airportCode: 'DEL',
    vehicleCategory: 'luxury',
    vehicleModel: 'Toyota Camry Hybrid (Obsidian)',
    licensePlate: 'DL 1Z L 0091',
    verified: true
  },
  {
    id: 'DRV-201',
    name: 'Suresh Sawant',
    phoneMasked: '+91 98*** **550',
    rating: 4.9,
    tripsCompleted: 1590,
    airportCode: 'BOM',
    vehicleCategory: 'sedan',
    vehicleModel: 'Maruti Ciaz (Silver)',
    licensePlate: 'MH 01 DR 4418',
    verified: true
  },
  {
    id: 'DRV-301',
    name: 'Karthik Gowda',
    phoneMasked: '+91 99*** **821',
    rating: 4.93,
    tripsCompleted: 1710,
    airportCode: 'BLR',
    vehicleCategory: 'sedan',
    vehicleModel: 'Hyundai Aura (White)',
    licensePlate: 'KA 01 AK 5529',
    verified: true
  }
];
