const router = require('express').Router();
const {
  createRoute,
  getRoutesByUser,
  deleteRoute,
  getRouteById,
  updateRoute,
} = require('../models/route');
const { getRouteAlternatives } = require('../services/googleMapsService');
const { predictETA, scoreAlternative } = require('../services/etaPredictor');
const { getSlotStats } = require('../services/historyAnalyzer');

// GET /api/v1/routes — list all saved routes
router.get('/', (req, res, next) => {
  try {
    const routes = getRoutesByUser(req.query.user_id || 'default_user');
    res.json({ routes });
  } catch (err) { next(err); }
});

// POST /api/v1/routes — save a new named route
router.post('/', (req, res, next) => {
  try {
    const { user_id, name, origin_lat, origin_lng, origin_name, dest_lat, dest_lng, dest_name, is_default } = req.body;
    if (!name || origin_lat == null || origin_lng == null || dest_lat == null || dest_lng == null) {
      return res.status(400).json({ error: 'name, origin_lat/lng, dest_lat/lng are required' });
    }
    const route = createRoute({ user_id, name, origin_lat, origin_lng, origin_name, dest_lat, dest_lng, dest_name, is_default });
    res.status(201).json({ route });
  } catch (err) { next(err); }
});

// DELETE /api/v1/routes/:id
router.delete('/:id', (req, res, next) => {
  try {
    deleteRoute(req.params.id);
    res.json({ success: true });
  } catch (err) { next(err); }
});

// PUT /api/v1/routes/:id
router.put('/:id', (req, res, next) => {
  try {
    const {
      user_id,
      name,
      origin_lat,
      origin_lng,
      origin_name,
      dest_lat,
      dest_lng,
      dest_name,
      is_default,
    } = req.body;

    const updated = updateRoute(req.params.id, {
      user_id,
      name,
      origin_lat,
      origin_lng,
      origin_name,
      dest_lat,
      dest_lng,
      dest_name,
      is_default,
    });

    if (!updated) return res.status(404).json({ error: 'Route not found' });
    res.json({ route: updated });
  } catch (err) { next(err); }
});

// GET /api/v1/routes/:id/compare — compare route alternatives with smart ETA
router.get('/:id/compare', async (req, res, next) => {
  try {
    const route = getRouteById(req.params.id);
    if (!route) return res.status(404).json({ error: 'Route not found' });

    const departureTime = req.query.departure_time
      ? new Date(req.query.departure_time)
      : new Date();

    const origin = { lat: route.origin_lat, lng: route.origin_lng };
    const dest = { lat: route.dest_lat, lng: route.dest_lng };

    // Fetch alternatives from Google Maps
    const alternatives = await getRouteAlternatives(origin, dest, departureTime);

    // Augment each alternative with our smart ETA
    const augmented = alternatives.map(alt => {
      const prediction = predictETA(route.id, alt.google_eta_sec, departureTime);
      const score = scoreAlternative({
        googleEtaSec: alt.google_eta_sec,
        ourEtaSec: prediction.our_eta_sec,
        confidence: prediction.confidence,
        distanceM: alt.distance_m,
      });

      return {
        ...alt,
        our_eta_sec: prediction.our_eta_sec,
        our_eta_min: Math.round(prediction.our_eta_sec / 60),
        google_eta_min: Math.round(alt.google_eta_sec / 60),
        confidence: prediction.confidence,
        breakdown: prediction.breakdown,
        recommendation_score: score,
      };
    });

    // Sort by recommendation score
    augmented.sort((a, b) => b.recommendation_score - a.recommendation_score);

    // Get slot stats for context message
    const slotStats = getSlotStats(route.id, departureTime.getDay(), departureTime.getHours());

    res.json({
      route_id: route.id,
      route_name: route.name,
      requested_departure: departureTime.toISOString(),
      alternatives: augmented,
      recommended_index: 0,
      context: {
        sample_count: slotStats.sample_count,
        data_quality: slotStats.reliable ? 'high' : slotStats.sample_count >= 3 ? 'medium' : 'low',
      },
    });
  } catch (err) { next(err); }
});

module.exports = router;
