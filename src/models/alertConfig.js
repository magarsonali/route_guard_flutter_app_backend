const { all, get, run } = require('../config/database');

function createAlert(alert) {
  const { route_id, user_id = 'default_user', target_arrival, active_days = [1,2,3,4,5], buffer_minutes = 10 } = alert;
  const result = run(
    `INSERT INTO alert_configs (route_id, user_id, target_arrival, active_days, buffer_minutes)
     VALUES (?, ?, ?, ?, ?)`,
    [route_id, user_id, target_arrival, JSON.stringify(active_days), buffer_minutes]
  );
  return getAlertById(result.lastInsertRowid);
}

function getAlertById(id) {
  const row = get('SELECT * FROM alert_configs WHERE id = ?', [id]);
  return row ? { ...row, active_days: JSON.parse(row.active_days) } : null;
}

function getAlertsByUser(userId = 'default_user') {
  const rows = all('SELECT ac.*, sr.name as route_name FROM alert_configs ac LEFT JOIN saved_routes sr ON ac.route_id = sr.id WHERE ac.user_id = ? ORDER BY ac.target_arrival', [userId]);
  return rows.map(r => ({ ...r, active_days: JSON.parse(r.active_days) }));
}

function getAllActiveAlerts() {
  const rows = all(`
    SELECT ac.*, sr.origin_lat, sr.origin_lng, sr.dest_lat, sr.dest_lng, sr.name as route_name
    FROM alert_configs ac
    JOIN saved_routes sr ON ac.route_id = sr.id
    WHERE ac.is_active = 1
  `);
  return rows.map(r => ({ ...r, active_days: JSON.parse(r.active_days) }));
}

function updateAlert(id, updates) {
  const { target_arrival, active_days, buffer_minutes, is_active } = updates;
  if (active_days) updates.active_days = JSON.stringify(active_days);
  const fields = Object.keys(updates).filter(k => k !== 'id' && updates[k] !== undefined);
  const sql = `UPDATE alert_configs SET ${fields.map(f => `${f} = ?`).join(', ')} WHERE id = ?`;
  run(sql, [...fields.map(f => updates[f]), id]);
  return getAlertById(id);
}

function deleteAlert(id) {
  return run('DELETE FROM alert_configs WHERE id = ?', [id]);
}

function markFired(id, date) {
  return run('UPDATE alert_configs SET last_fired_date = ? WHERE id = ?', [date, id]);
}

module.exports = { createAlert, getAlertById, getAlertsByUser, getAllActiveAlerts, updateAlert, deleteAlert, markFired };
