const router = require('express').Router();
const { insertLog, getUserHistory, getWeeklyStats } = require('../models/commuteHistory');
const { getRouteById } = require('../models/route');
const { getRouteAlternatives } = require('../services/googleMapsService');
const { predictETA } = require('../services/etaPredictor');
const { all } = require('../config/database');

function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = deg => (deg * Math.PI) / 180;
  const R = 6371; // km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// POST /api/v1/commute/log — log a completed trip
router.post('/log', (req, res, next) => {
  try {
    const { route_id, departure_time, arrival_time, google_eta_sec, our_eta_sec, weather_condition } = req.body;
    if (!route_id || !departure_time || !arrival_time || google_eta_sec == null) {
      return res.status(400).json({ error: 'route_id, departure_time, arrival_time, google_eta_sec are required' });
    }

    const dep = new Date(departure_time);
    const arr = new Date(arrival_time);
    const actual_duration_sec = Math.round((arr - dep) / 1000);

    if (actual_duration_sec <= 0) {
      return res.status(400).json({ error: 'arrival_time must be after departure_time' });
    }

    const log = insertLog({
      route_id,
      departure_time,
      arrival_time,
      actual_duration_sec,
      google_eta_sec,
      our_eta_sec: our_eta_sec || google_eta_sec,
      day_of_week: dep.getDay(),
      hour_of_day: dep.getHours(),
      weather_condition,
    });

    res.status(201).json({ success: true, logged_duration_min: Math.round(actual_duration_sec / 60) });
  } catch (err) { next(err); }
});

// GET /api/v1/commute/history
router.get('/history', (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const history = getUserHistory(req.query.user_id || 'default_user', page, limit);

    const formatted = history.map(h => ({
      ...h,
      actual_duration_min: Math.round(h.actual_duration_sec / 60),
      google_eta_min: Math.round(h.google_eta_sec / 60),
      our_eta_min: Math.round(h.our_eta_sec / 60),
      google_accuracy_pct: Math.round((1 - Math.abs(h.google_eta_sec - h.actual_duration_sec) / h.actual_duration_sec) * 100),
      our_accuracy_pct: Math.round((1 - Math.abs(h.our_eta_sec - h.actual_duration_sec) / h.actual_duration_sec) * 100),
    }));

    res.json({ history: formatted, page });
  } catch (err) { next(err); }
});

// GET /api/v1/commute/stats — weekly aggregated stats
router.get('/stats', (req, res, next) => {
  try {
    const userId = req.query.user_id || 'default_user';
    const weekly = getWeeklyStats(userId);

    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const formatted = weekly.map(w => ({
      ...w,
      day_name: days[w.day_of_week],
      avg_duration_min: Math.round(w.avg_duration / 60),
      avg_google_min: Math.round(w.avg_google_eta / 60),
      avg_our_min: Math.round(w.avg_our_eta / 60),
      our_vs_google_accuracy: w.avg_google_eta > 0
        ? Math.round(((1 - Math.abs(w.avg_our_eta - w.avg_duration) / w.avg_duration) /
           (1 - Math.abs(w.avg_google_eta - w.avg_duration) / w.avg_duration)) * 100) - 100
        : 0,
    }));

    // Total trips & time saved stats
    const totals = all(
      `SELECT COUNT(*) as total_trips,
              AVG(actual_duration_sec) as avg_overall_sec,
              SUM(CASE WHEN ABS(our_eta_sec - actual_duration_sec) < ABS(google_eta_sec - actual_duration_sec) THEN 1 ELSE 0 END) as our_wins
       FROM commute_logs WHERE user_id = ?`,
      [userId]
    )[0];

    // Daily travel report (today)
    const todayLogs = all(
      `SELECT cl.actual_duration_sec, cl.google_eta_sec,
              sr.origin_lat, sr.origin_lng, sr.dest_lat, sr.dest_lng
       FROM commute_logs cl
       LEFT JOIN saved_routes sr ON cl.route_id = sr.id
       WHERE cl.user_id = ?
         AND date(cl.departure_time) = date('now', 'localtime')`,
      [userId]
    );

    const dailyTimeSec = todayLogs.reduce((sum, row) => sum + (row.actual_duration_sec || 0), 0);
    const dailyTrafficDelaySec = todayLogs.reduce((sum, row) => {
      const actual = row.actual_duration_sec || 0;
      const google = row.google_eta_sec || 0;
      return sum + Math.max(0, actual - google);
    }, 0);
    const dailyDistanceKm = todayLogs.reduce((sum, row) => {
      if (
        row.origin_lat == null || row.origin_lng == null ||
        row.dest_lat == null || row.dest_lng == null
      ) {
        return sum;
      }
      return sum + haversineDistanceKm(
        row.origin_lat,
        row.origin_lng,
        row.dest_lat,
        row.dest_lng
      );
    }, 0);

    res.json({
      weekly: formatted,
      summary: {
        total_trips: totals.total_trips,
        avg_commute_min: Math.round((totals.avg_overall_sec || 0) / 60),
        our_prediction_win_rate: totals.total_trips > 0
          ? Math.round((totals.our_wins / totals.total_trips) * 100)
          : 0,
        daily_report: {
          date: new Date().toISOString().slice(0, 10),
          trips_today: todayLogs.length,
          time_spent_min: Math.round(dailyTimeSec / 60),
          distance_km: Number(dailyDistanceKm.toFixed(1)),
          traffic_delay_min: Math.round(dailyTrafficDelaySec / 60),
        },
      },
    });
  } catch (err) { next(err); }
});

// GET /api/v1/commute/eta — real-time ETA for live trip
router.get('/eta', async (req, res, next) => {
  try {
    const { route_id, origin_lat, origin_lng, dest_lat, dest_lng } = req.query;
    if (!dest_lat || !dest_lng) {
      return res.status(400).json({ error: 'dest_lat and dest_lng are required' });
    }

    let origin = { lat: parseFloat(origin_lat), lng: parseFloat(origin_lng) };
    let dest = { lat: parseFloat(dest_lat), lng: parseFloat(dest_lng) };

    // If route_id is given but no origin, use route's origin
    if (route_id && (!origin_lat || !origin_lng)) {
      const route = getRouteById(route_id);
      if (route) origin = { lat: route.origin_lat, lng: route.origin_lng };
    }

    const now = new Date();
    const [googleAlt] = await getRouteAlternatives(origin, dest, now);
    const googleEta = googleAlt.google_eta_sec;

    const prediction = route_id
      ? predictETA(parseInt(route_id), googleEta, now)
      : { our_eta_sec: googleEta, confidence: 0.5, breakdown: { message: 'No history — using Google estimate' } };

    res.json({
      google_eta_sec: googleEta,
      google_eta_min: Math.round(googleEta / 60),
      our_eta_sec: prediction.our_eta_sec,
      our_eta_min: Math.round(prediction.our_eta_sec / 60),
      confidence: prediction.confidence,
      message: prediction.breakdown.message,
    });
  } catch (err) { next(err); }
});

module.exports = router;
