const router = require('express').Router();
const { getGoogleMapsClient } = require('../config/googleMaps');

// GET /api/v1/places/autocomplete?input=...
router.get('/autocomplete', async (req, res, next) => {
  try {
    const { input } = req.query;
    if (!input || input.trim().length < 2) return res.json({ predictions: [] });

    const client = getGoogleMapsClient();
    const response = await client.placeAutocomplete({
      params: {
        input: input.trim(),
        key: process.env.GOOGLE_MAPS_API_KEY,
      },
    });

    const predictions = response.data.predictions.map((p) => ({
      place_id: p.place_id,
      description: p.description,
    }));

    res.json({ predictions });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/places/details?place_id=...
router.get('/details', async (req, res, next) => {
  try {
    const { place_id } = req.query;
    if (!place_id) return res.status(400).json({ error: 'place_id is required' });

    const client = getGoogleMapsClient();
    const response = await client.placeDetails({
      params: {
        place_id,
        fields: ['geometry', 'formatted_address', 'name'],
        key: process.env.GOOGLE_MAPS_API_KEY,
      },
    });

    const result = response.data.result;
    res.json({
      lat: result.geometry.location.lat,
      lng: result.geometry.location.lng,
      name: result.name,
      address: result.formatted_address,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/places/directions?origin_lat=...&origin_lng=...&dest_lat=...&dest_lng=...
router.get('/directions', async (req, res, next) => {
  try {
    const { origin_lat, origin_lng, dest_lat, dest_lng } = req.query;
    if (
      origin_lat == null ||
      origin_lng == null ||
      dest_lat == null ||
      dest_lng == null
    ) {
      return res.status(400).json({
        error: 'origin_lat, origin_lng, dest_lat and dest_lng are required',
      });
    }

    const client = getGoogleMapsClient();
    const response = await client.directions({
      params: {
        origin: `${Number(origin_lat)},${Number(origin_lng)}`,
        destination: `${Number(dest_lat)},${Number(dest_lng)}`,
        mode: 'driving',
        departure_time: 'now',
        traffic_model: 'best_guess',
        key: process.env.GOOGLE_MAPS_API_KEY,
      },
    });

    if (response.data.status !== 'OK' || !response.data.routes?.length) {
      return res.status(400).json({
        error: `Directions API error: ${response.data.status || 'UNKNOWN'}`,
      });
    }

    const route = response.data.routes[0];
    const leg = route.legs?.[0];

    res.json({
      polyline: route.overview_polyline?.points || '',
      distance_text: leg?.distance?.text || null,
      duration_text: leg?.duration_in_traffic?.text || leg?.duration?.text || null,
      duration_sec: leg?.duration_in_traffic?.value || leg?.duration?.value || null,
    });
  } catch (err) {
    next(err);
  }
});

async function handleAlongRoute(req, res, next) {
  try {
    const input = req.method === 'POST'
      ? { ...req.query, ...(req.body || {}) }
      : req.query;
    const {
      polyline,
      type = 'gas_station',
      keyword,
      radius = 500,
      live_lat,
      live_lng,
      max_results = 8,
    } = input;
    if (!polyline) return res.status(400).json({ error: 'polyline is required' });

    // Decode polyline
    const points = decodePoly(polyline);
    if (!points.length) return res.json({ places: [] });

    // Sample every ~2km (roughly every 20 points for city routes)
    const step = Math.max(1, Math.floor(points.length / 10));
    const samplePoints = [];
    for (let i = 0; i < points.length; i += step) samplePoints.push(points[i]);
    // Always include midpoint
    samplePoints.push(points[Math.floor(points.length / 2)]);

    const client = getGoogleMapsClient();
    const seen = new Set();
    const places = [];

    await Promise.all(samplePoints.map(async (pt) => {
      try {
        const response = await client.placesNearby({
          params: {
            location: `${pt.lat},${pt.lng}`,
            radius: Number(radius),
            type,
            ...(keyword ? { keyword } : {}),
            key: process.env.GOOGLE_MAPS_API_KEY,
          },
        });
        for (const place of response.data.results) {
          if (seen.has(place.place_id)) continue;
          seen.add(place.place_id);
          const location = {
            lat: place.geometry.location.lat,
            lng: place.geometry.location.lng,
          };
          const routeDistanceM = getMinDistanceToRoute(location, points);
          const hasLiveLocation = live_lat != null && live_lng != null;
          const liveDistanceM = hasLiveLocation
            ? haversineDistanceMeters(
                { lat: Number(live_lat), lng: Number(live_lng) },
                location,
              )
            : null;
          places.push({
            place_id: place.place_id,
            name: place.name,
            lat: location.lat,
            lng: location.lng,
            vicinity: place.vicinity,
            rating: place.rating,
            open_now: place.opening_hours?.open_now,
            route_distance_m: Math.round(routeDistanceM),
            route_distance_text: formatDistance(routeDistanceM),
            distance_from_live_location_m: liveDistanceM == null ? null : Math.round(liveDistanceM),
            distance_from_live_location_text: liveDistanceM == null ? null : formatDistance(liveDistanceM),
            is_on_route: routeDistanceM <= Math.max(Number(radius) * 1.5, 800),
          });
        }
      } catch (_) { /* skip failed sample point */ }
    }));

    const sortedPlaces = places
      .sort((a, b) => {
        const aLive = a.distance_from_live_location_m ?? Number.MAX_SAFE_INTEGER;
        const bLive = b.distance_from_live_location_m ?? Number.MAX_SAFE_INTEGER;
        if (aLive !== bLive) return aLive - bLive;
        return a.route_distance_m - b.route_distance_m;
      })
      .slice(0, Number(max_results));

    res.json({ places: sortedPlaces });
  } catch (err) {
    next(err);
  }
}

// GET /api/v1/places/along-route?polyline=...&type=gas_station
// POST /api/v1/places/along-route
// Finds places of a given type along a polyline route (sampled every ~2km)
router.get('/along-route', handleAlongRoute);
router.post('/along-route', handleAlongRoute);

// Decode Google encoded polyline
function decodePoly(encoded) {
  const points = [];
  let index = 0, lat = 0, lng = 0;
  while (index < encoded.length) {
    let b, shift = 0, result = 0;
    do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lat += (result & 1) ? ~(result >> 1) : (result >> 1);
    shift = 0; result = 0;
    do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lng += (result & 1) ? ~(result >> 1) : (result >> 1);
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

function haversineDistanceMeters(a, b) {
  const toRad = (deg) => deg * Math.PI / 180;
  const earthRadiusM = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat
    + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;

  return 2 * earthRadiusM * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function getMinDistanceToRoute(location, routePoints) {
  let minDistance = Number.MAX_SAFE_INTEGER;
  for (const point of routePoints) {
    const distance = haversineDistanceMeters(location, point);
    if (distance < minDistance) minDistance = distance;
  }
  return minDistance;
}

function formatDistance(distanceM) {
  if (distanceM < 1000) return `${Math.round(distanceM)} m`;
  return `${(distanceM / 1000).toFixed(distanceM < 10000 ? 1 : 0)} km`;
}

module.exports = router;
