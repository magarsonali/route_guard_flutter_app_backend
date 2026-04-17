const cron = require('node-cron');
const { getAllActiveAlerts, markFired } = require('../models/alertConfig');
const { getTrafficDuration } = require('./googleMapsService');
const { predictETA } = require('./etaPredictor');
const { run } = require('../config/database');

/**
 * Runs every 5 minutes.
 * For each active alert, computes whether the user should leave soon
 * and queues a pending notification if so.
 */
const FALLBACK_ETA_SEC = 20 * 60; // 20 min fallback if both APIs fail

async function checkAndQueueAlerts() {
  const now = new Date();
  const todayDow = now.getDay();
  const todayDate = now.toISOString().split('T')[0];

  let alerts;
  try {
    alerts = getAllActiveAlerts();
  } catch (err) {
    console.error('[AlertScheduler] Failed to load alerts:', err.message);
    return;
  }

  console.log(`[AlertScheduler] Checking ${alerts.length} active alert(s) at ${now.toLocaleTimeString()}`);

  for (const alert of alerts) {
    try {
      // Skip if not active today
      if (!alert.active_days.includes(todayDow)) {
        console.log(`[AlertScheduler] Alert ${alert.id} skipped — not active on day ${todayDow}`);
        continue;
      }

      // Skip if already fired today
      if (alert.last_fired_date === todayDate) {
        console.log(`[AlertScheduler] Alert ${alert.id} skipped — already fired today`);
        continue;
      }

      // Parse target arrival time (HH:MM)
      const [hours, minutes] = alert.target_arrival.split(':').map(Number);
      const targetArrival = new Date(now);
      targetArrival.setHours(hours, minutes, 0, 0);

      // Skip if target arrival already passed
      if (targetArrival <= now) {
        console.log(`[AlertScheduler] Alert ${alert.id} skipped — arrival time ${alert.target_arrival} already passed`);
        continue;
      }

      // Get live ETA, fall back to fixed value so alert still fires
      const origin = { lat: alert.origin_lat, lng: alert.origin_lng };
      const dest = { lat: alert.dest_lat, lng: alert.dest_lng };
      let rawEtaSec;
      try {
        rawEtaSec = await getTrafficDuration(origin, dest, now);
      } catch (_) {}

      if (!rawEtaSec) {
        console.warn(`[AlertScheduler] Alert ${alert.id} — ETA fetch failed, using fallback ${FALLBACK_ETA_SEC / 60} min`);
        rawEtaSec = FALLBACK_ETA_SEC;
      }

      const { our_eta_sec } = predictETA(alert.route_id, rawEtaSec, now);

      // Compute when the user should leave
      const bufferSec = alert.buffer_minutes * 60;
      const departureTime = new Date(targetArrival.getTime() - (our_eta_sec + bufferSec) * 1000);

      const minutesUntilDepart = (departureTime - now) / 1000 / 60;
      const minutesUntilArrival = (targetArrival - now) / 1000 / 60;
      const shouldFire = minutesUntilDepart <= 10 && minutesUntilArrival > 0;

      console.log(`[AlertScheduler] Alert ${alert.id} (${alert.target_arrival}): depart in ${minutesUntilDepart.toFixed(1)} min, arrive in ${minutesUntilArrival.toFixed(1)} min → shouldFire=${shouldFire}`);

      if (shouldFire) {
        const etaMin = Math.round(our_eta_sec / 60);
        const message = minutesUntilDepart <= 0
          ? `Leave now for "${alert.route_name}"! ETA: ${etaMin} min`
          : `Leave in ${Math.round(minutesUntilDepart)} min for "${alert.route_name}". ETA: ${etaMin} min`;

        run(
          `INSERT INTO pending_notifications (user_id, route_id, message, eta_sec, fire_at)
           VALUES (?, ?, ?, ?, ?)`,
          [alert.user_id, alert.route_id, message, our_eta_sec, departureTime.toISOString()]
        );

        markFired(alert.id, todayDate);
        console.log(`[AlertScheduler] ✓ Queued alert for user ${alert.user_id}: ${message}`);
      }
    } catch (err) {
      console.error(`[AlertScheduler] Error processing alert ${alert.id}:`, err.message);
    }
  }
}

function start() {
  // Run every 5 minutes
  cron.schedule('*/5 * * * *', () => {
    checkAndQueueAlerts().catch(err => console.error('[AlertScheduler] Unhandled error:', err));
  });
  console.log('[AlertScheduler] Cron job scheduled (every 5 min)');
}

module.exports = { start, checkAndQueueAlerts };
