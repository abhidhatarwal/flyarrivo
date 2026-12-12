export const appState = {
  currentPage: 'home',
  postAuthTarget: 1,
  needsProfileSetup: false,
  navigatingToPickup: false,
  adminTab: 'pools',
  adminData: null,
  driverData: null,
  config: {
    googleMapsApiKey: null,
    mapMode: 'leaflet-google-tiles'
  },
  catalog: {
    airports: [],
    places: [],
    vehicleCategories: [],
    luggageWeights: { cabin: 1, checkin: 2, oversized: 3 }
  },
  profile: null,
  bookings: [],
  pools: [],
  activePool: null,
  quote: null,
  form: {
    pnr: null,
    flightNumber: '',
    travelDate: new Date().toISOString().slice(0, 10),
    airportCode: 'DEL',
    terminal: 'T3',
    flightType: 'international',
    scheduledArrivalTime: '22:15',
    destinationId: '',
    destinationLabel: '',
    areaLat: 28.4807,
    areaLng: 77.0802,
    dropPin: {
      lat: 28.4807,
      lng: 77.0802,
      label: '',
      confirmed: false
    },
    customAddressNote: '',
    passengers: 1,
    luggage: {
      cabin: 1,
      checkin: 1,
      oversized: 0
    },
    vehicleCategory: 'sedan',
    womenOnly: false,
    soloFallbackConsent: true
  }
};
