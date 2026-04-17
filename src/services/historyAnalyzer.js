const { getSlotHistory, getRecentTrips, getTrendData } = require('../models/commuteHistory');

/**
 * Compute personal correction ratio for a given route + time slot.
 * ratio = actual_duration / google_eta — if > 1, Google underestimates.
 */
function getSlotStats(routeId, dayOfWeek, hourOfDay) {
  const rows = getSlotHistory(routeId, dayOfWeek, hourOfDay);

  if (rows.length < 3) {
    return { avg_ratio: 1.0, stddev_ratio: 0, sample_count: rows.length, reliable: false };
  }

  const ratios = rows
    .filter(r => r.google_eta_sec > 0)
    .map(r => r.actual_duration_sec / r.google_eta_sec);

  const avg = ratios.reduce((a, b) => a + b, 0) / ratios.length;
  const variance = ratios.reduce((sum, r) => sum + Math.pow(r - avg, 2), 0) / ratios.length;
  const stddev = Math.sqrt(variance);

  return {
    avg_ratio: avg,
    stddev_ratio: stddev,
    sample_count: ratios.length,
    reliable: ratios.length >= 5,
  };
}

/**
 * Compute recency ratio from the 5 most recent trips on this route.
 */
function getRecencyRatio(routeId) {
  const rows = getRecentTrips(routeId, 5);
  if (rows.length < 2) return 1.0;

  const ratios = rows
    .filter(r => r.google_eta_sec > 0)
    .map(r => r.actual_duration_sec / r.google_eta_sec);

  return ratios.reduce((a, b) => a + b, 0) / ratios.length;
}

/**
 * Simple linear regression to detect worsening/improving trend.
 * Returns slope in (ratio_change per trip) — positive means getting worse.
 */
function getTrend(routeId, dayOfWeek, hourOfDay) {
  const rows = getTrendData(routeId, dayOfWeek, hourOfDay, 30);
  if (rows.length < 5) return { slope: 0, reliable: false };

  const ratios = rows
    .filter(r => r.google_eta_sec > 0)
    .map(r => r.actual_duration_sec / r.google_eta_sec)
    .reverse(); // oldest first for regression

  const n = ratios.length;
  const xMean = (n - 1) / 2;
  const yMean = ratios.reduce((a, b) => a + b, 0) / n;

  let numerator = 0;
  let denominator = 0;
  ratios.forEach((y, x) => {
    numerator += (x - xMean) * (y - yMean);
    denominator += Math.pow(x - xMean, 2);
  });

  const slope = denominator !== 0 ? numerator / denominator : 0;
  return { slope, reliable: n >= 10 };
}

module.exports = { getSlotStats, getRecencyRatio, getTrend };
