export const appState = {
  currentPage: 'home',
  postAuthTarget: 1,
  pendingBookingConfirm: false,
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
  inspectedFlight: null,
  quote: null,
  form: {
    pnr: null,
    flightNumber: '',
    travelDate: new Date().toISOString().slice(0, 10),
    airportCode: '',
    airportName: '',
    airportCity: '',
    airportLat: null,
    airportLng: null,
    terminal: '',
    flightType: '',
    scheduledArrivalTime: '',
    googleFlightsUrl: '',
    destinationId: '',
    destinationLabel: '',
    areaLat: null,
    areaLng: null,
    dropPin: {
      lat: null,
      lng: null,
      label: '',
      confirmed: false
    },
    customAddressNote: '',
    passengers: 1,
    luggage: {
      cabin: 0,
      checkin: 0,
      oversized: 0
    },
    vehicleCategory: 'sedan',
    womenOnly: false,
    soloFallbackConsent: false
  }
};
