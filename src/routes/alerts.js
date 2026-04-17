const router = require('express').Router();
const { createAlert, getAlertsByUser, getAlertById, updateAlert, deleteAlert } = require('../models/alertConfig');
const { all, run } = require('../config/database');

// GET /api/v1/alerts
router.get('/', (req, res, next) => {
  try {
    const alerts = getAlertsByUser(req.query.user_id || 'default_user');
    res.json({ alerts });
  } catch (err) { next(err); }
});

// POST /api/v1/alerts
router.post('/', (req, res, next) => {
  try {
    const { user_id, route_id, target_arrival, active_days, buffer_minutes } = req.body;
    if (!route_id || !target_arrival) {
      return res.status(400).json({ error: 'route_id and target_arrival are required' });
    }
    // Validate HH:MM format
    if (!/^\d{2}:\d{2}$/.test(target_arrival)) {
      return res.status(400).json({ error: 'target_arrival must be in HH:MM format (e.g. "09:00")' });
    }
    const alert = createAlert({ user_id, route_id, target_arrival, active_days, buffer_minutes });
    res.status(201).json({ alert });
  } catch (err) { next(err); }
});

// PUT /api/v1/alerts/:id
router.put('/:id', (req, res, next) => {
  try {
    const { target_arrival, active_days, buffer_minutes, is_active } = req.body;
    const updated = updateAlert(req.params.id, { target_arrival, active_days, buffer_minutes, is_active });
    if (!updated) return res.status(404).json({ error: 'Alert not found' });
    res.json({ alert: updated });
  } catch (err) { next(err); }
});

// DELETE /api/v1/alerts/:id
router.delete('/:id', (req, res, next) => {
  try {
    deleteAlert(req.params.id);
    res.json({ success: true });
  } catch (err) { next(err); }
});

// GET /api/v1/alerts/pending — Flutter app polls this for departure notifications
router.get('/pending', (req, res, next) => {
  try {
    const userId = req.query.user_id || 'default_user';
    const notifications = all(
      `SELECT * FROM pending_notifications
       WHERE user_id = ? AND is_read = 0
       ORDER BY fire_at ASC`,
      [userId]
    );

    if (notifications.length > 0) {
      // Mark as read
      run(
        `UPDATE pending_notifications SET is_read = 1
         WHERE user_id = ? AND is_read = 0`,
        [userId]
      );
    }

    res.json({ notifications });
  } catch (err) { next(err); }
});

// POST /api/v1/alerts/:id/test — trigger a test alert
router.post('/:id/test', (req, res, next) => {
  try {
    const alert = getAlertById(req.params.id);
    if (!alert) return res.status(404).json({ error: 'Alert not found' });

    run(
      `INSERT INTO pending_notifications (user_id, route_id, message, fire_at)
       VALUES (?, ?, ?, datetime('now'))`,
      [alert.user_id, alert.route_id, `Test alert: Leave for your ${alert.target_arrival} arrival`, ]
    );

    res.json({ success: true, message: 'Test notification queued' });
  } catch (err) { next(err); }
});

module.exports = router;
