const { all, get, run } = require('../config/database');

function createRoute(route) {
  const { user_id = 'default_user', name, origin_lat, origin_lng, origin_name, dest_lat, dest_lng, dest_name, is_default = 0 } = route;
  const result = run(
    `INSERT INTO saved_routes (user_id, name, origin_lat, origin_lng, origin_name, dest_lat, dest_lng, dest_name, is_default)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [user_id, name, origin_lat, origin_lng, origin_name, dest_lat, dest_lng, dest_name, is_default ? 1 : 0]
  );
  return getRouteById(result.lastInsertRowid);
}

function getRouteById(id) {
  return get('SELECT * FROM saved_routes WHERE id = ?', [id]);
}

function getRoutesByUser(userId = 'default_user') {
  return all('SELECT * FROM saved_routes WHERE user_id = ? ORDER BY is_default DESC, created_at DESC', [userId]);
}

function deleteRoute(id) {
  return run('DELETE FROM saved_routes WHERE id = ?', [id]);
}

function updateRoute(id, route) {
  const existing = getRouteById(id);
  if (!existing) return null;

  const updated = {
    user_id: route.user_id ?? existing.user_id,
    name: route.name ?? existing.name,
    origin_lat: route.origin_lat ?? existing.origin_lat,
    origin_lng: route.origin_lng ?? existing.origin_lng,
    origin_name: route.origin_name ?? existing.origin_name,
    dest_lat: route.dest_lat ?? existing.dest_lat,
    dest_lng: route.dest_lng ?? existing.dest_lng,
    dest_name: route.dest_name ?? existing.dest_name,
    is_default: route.is_default ?? existing.is_default,
  };

  run(
    `UPDATE saved_routes
     SET user_id = ?, name = ?, origin_lat = ?, origin_lng = ?, origin_name = ?,
         dest_lat = ?, dest_lng = ?, dest_name = ?, is_default = ?
     WHERE id = ?`,
    [
      updated.user_id,
      updated.name,
      updated.origin_lat,
      updated.origin_lng,
      updated.origin_name,
      updated.dest_lat,
      updated.dest_lng,
      updated.dest_name,
      updated.is_default ? 1 : 0,
      id,
    ]
  );

  return getRouteById(id);
}

function setDefault(routeId, userId = 'default_user') {
  run('UPDATE saved_routes SET is_default = 0 WHERE user_id = ?', [userId]);
  return run('UPDATE saved_routes SET is_default = 1 WHERE id = ? AND user_id = ?', [routeId, userId]);
}

module.exports = { createRoute, getRouteById, getRoutesByUser, deleteRoute, updateRoute, setDefault };
