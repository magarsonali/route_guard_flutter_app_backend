const { getGoogleMapsClient } = require('../config/googleMaps');
const https = require('https');

const API_KEY = () => process.env.GOOGLE_MAPS_API_KEY;

/**
 * Free routing via OSRM public API — used when Google Maps billing is unavailable.
 */
function osrmRoute(origin, dest) {
  return new Promise((resolve, reject) => {
    const url = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${dest.lng},${dest.lat}?overview=false`;
    https.get(url, { headers: { 'User-Agent': 'DynamicCommuteOptimizer/1.0' } }, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.code === 'Ok' && json.routes?.length) {
            resolve(Math.round(json.routes[0].duration)); // seconds
          } else {
            reject(new Error('OSRM no route found'));
          }
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

/**
 * Get route alternatives with traffic-aware ETA from Google Maps Directions API.
 */
async function getRouteAlternatives(origin, dest, departureTime = new Date()) {
  const client = getGoogleMapsClient();

  const response = await client.directions({
    params: {
      origin: `${origin.lat},${origin.lng}`,
      destination: `${dest.lat},${dest.lng}`,
      departure_time: Math.floor(departureTime.getTime() / 1000),
      traffic_model: 'best_guess',
      alternatives: true,
      key: API_KEY(),
    },
  });

  if (response.data.status !== 'OK') {
    throw new Error(`Google Maps API error: ${response.data.status}`);
  }

  return response.data.routes.map((route, index) => {
    const leg = route.legs[0];
    return {
      index,
      summary: route.summary,
      polyline: route.overview_polyline.points,
      distance_m: leg.distance.value,
      distance_text: leg.distance.text,
      google_eta_sec: leg.duration_in_traffic
        ? leg.duration_in_traffic.value
        : leg.duration.value,
      google_eta_text: leg.duration_in_traffic
        ? leg.duration_in_traffic.text
        : leg.duration.text,
      start_address: leg.start_address,
      end_address: leg.end_address,
      steps: leg.steps.length,
    };
  });
}

/**
 * Get single route traffic duration (for alert calculations).
 * Falls back to free OSRM routing if Google Maps billing is unavailable.
 */
async function getTrafficDuration(origin, dest, departureTime = new Date()) {
  try {
    const alternatives = await getRouteAlternatives(origin, dest, departureTime);
    return alternatives[0]?.google_eta_sec || null;
  } catch (err) {
    console.warn('[googleMapsService] Falling back to OSRM:', err.message);
    return osrmRoute(origin, dest);
  }
}

/**
 * Geocode an address string to lat/lng.
 */
async function geocodeAddress(address) {
  const client = getGoogleMapsClient();
  const response = await client.geocode({
    params: { address, key: API_KEY() },
  });

  if (!response.data.results.length) {
    throw new Error(`No geocoding results for: ${address}`);
  }

  const loc = response.data.results[0].geometry.location;
  return {
    lat: loc.lat,
    lng: loc.lng,
    formatted_address: response.data.results[0].formatted_address,
  };
}

module.exports = { getRouteAlternatives, getTrafficDuration, geocodeAddress };
