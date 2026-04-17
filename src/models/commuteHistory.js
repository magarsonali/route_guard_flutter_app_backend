const { all, get, run } = require('../config/database');

function insertLog(log) {
  const {
    route_id, user_id = 'default_user', departure_time, arrival_time,
    actual_duration_sec, google_eta_sec, our_eta_sec,
    day_of_week, hour_of_day, weather_condition = 'clear', route_taken
  } = log;

  return run(
    `INSERT INTO commute_logs
      (route_id, user_id, departure_time, arrival_time, actual_duration_sec,
       google_eta_sec, our_eta_sec, day_of_week, hour_of_day, weather_condition, route_taken)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [route_id, user_id, departure_time, arrival_time, actual_duration_sec,
     google_eta_sec, our_eta_sec, day_of_week, hour_of_day, weather_condition,
     route_taken ? JSON.stringify(route_taken) : null]
  );
}

function getSlotHistory(routeId, dayOfWeek, hourOfDay, limitDays = 90) {
  return all(
    `SELECT actual_duration_sec, google_eta_sec, our_eta_sec, departure_time
     FROM commute_logs
     WHERE route_id = ?
       AND day_of_week = ?
       AND hour_of_day BETWEEN ? AND ?
       AND created_at > datetime('now', ?)
     ORDER BY created_at DESC`,
    [routeId, dayOfWeek, Math.max(0, hourOfDay - 1), Math.min(23, hourOfDay + 1), `-${limitDays} days`]
  );
}

function getRecentTrips(routeId, limit = 5) {
  return all(
    `SELECT actual_duration_sec, google_eta_sec, created_at
     FROM commute_logs
     WHERE route_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [routeId, limit]
  );
}

function getTrendData(routeId, dayOfWeek, hourOfDay, limit = 30) {
  return all(
    `SELECT actual_duration_sec, google_eta_sec, created_at
     FROM commute_logs
     WHERE route_id = ?
       AND day_of_week = ?
       AND hour_of_day BETWEEN ? AND ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [routeId, dayOfWeek, Math.max(0, hourOfDay - 1), Math.min(23, hourOfDay + 1), limit]
  );
}

function getUserHistory(userId, page = 1, limit = 20) {
  const offset = (page - 1) * limit;
  return all(
    `SELECT cl.*, sr.name as route_name, sr.origin_name, sr.dest_name
     FROM commute_logs cl
     LEFT JOIN saved_routes sr ON cl.route_id = sr.id
     WHERE cl.user_id = ?
     ORDER BY cl.created_at DESC
     LIMIT ? OFFSET ?`,
    [userId, limit, offset]
  );
}

function getWeeklyStats(userId) {
  return all(
    `SELECT day_of_week,
            AVG(actual_duration_sec) as avg_duration,
            AVG(google_eta_sec) as avg_google_eta,
            AVG(our_eta_sec) as avg_our_eta,
            COUNT(*) as trip_count
     FROM commute_logs
     WHERE user_id = ?
       AND created_at > datetime('now', '-90 days')
     GROUP BY day_of_week
     ORDER BY day_of_week`,
    [userId]
  );
}

module.exports = { insertLog, getSlotHistory, getRecentTrips, getTrendData, getUserHistory, getWeeklyStats };
