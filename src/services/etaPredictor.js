const { getSlotStats, getRecencyRatio, getTrend } = require('./historyAnalyzer');

/**
 * 4-Stage ETA Prediction Engine
 *
 * Combines Google Maps live data with personal historical patterns to produce
 * a more accurate ETA than Google alone.
 *
 * Weights:
 *   Stage 1 — Google live baseline:     35%
 *   Stage 2 — Personal historical:      40%
 *   Stage 3 — Recency correction:       15%
 *   Stage 4 — Trend direction:          10%
 */
function predictETA(routeId, googleLiveEtaSec, departureTime = new Date()) {
  const dayOfWeek = departureTime.getDay();    // 0=Sun, 6=Sat
  const hourOfDay = departureTime.getHours();

  // --- Stage 2: Personal Historical Correction ---
  const slotStats = getSlotStats(routeId, dayOfWeek, hourOfDay);
  const personalRatio = slotStats.avg_ratio;
  const historicalEta = googleLiveEtaSec * personalRatio;

  // --- Stage 3: Recency Correction ---
  const recencyRatio = getRecencyRatio(routeId);
  const recencyEta = googleLiveEtaSec * recencyRatio;

  // --- Stage 4: Trend Direction ---
  const trend = getTrend(routeId, dayOfWeek, hourOfDay);
  // slope * 7 projects one week forward (trips typically run weekly per slot)
  const trendDeltaSec = trend.reliable ? trend.slope * googleLiveEtaSec * 7 : 0;
  const trendEta = historicalEta + trendDeltaSec;

  // --- Weighted Blend ---
  let ourEta;
  if (!slotStats.reliable) {
    // Insufficient data — fall back heavily to Google
    ourEta = googleLiveEtaSec * 0.8 + historicalEta * 0.2;
  } else {
    ourEta = (
      0.35 * googleLiveEtaSec +
      0.40 * historicalEta +
      0.15 * recencyEta +
      0.10 * trendEta
    );
  }

  // Round to nearest second
  ourEta = Math.round(ourEta);

  // --- Confidence Score: 1 - (stddev/mean) clamped [0,1] ---
  let confidence;
  if (slotStats.sample_count < 3) {
    confidence = 0.50;
  } else {
    const cv = slotStats.stddev_ratio / (slotStats.avg_ratio || 1);
    confidence = Math.max(0, Math.min(1, 1 - cv));
  }

  // Build human-readable breakdown
  const diffSec = ourEta - googleLiveEtaSec;
  const breakdown = {
    google_eta_sec: googleLiveEtaSec,
    personal_correction_sec: Math.round(historicalEta - googleLiveEtaSec),
    recency_correction_sec: Math.round(recencyEta - googleLiveEtaSec),
    trend_correction_sec: Math.round(trendDeltaSec),
    sample_count: slotStats.sample_count,
    personal_avg_ratio: Math.round(personalRatio * 100) / 100,
    message: buildMessage(diffSec, slotStats.sample_count, slotStats.avg_ratio),
  };

  return {
    our_eta_sec: ourEta,
    confidence: Math.round(confidence * 100) / 100,
    breakdown,
  };
}

function buildMessage(diffSec, sampleCount, avgRatio) {
  if (sampleCount < 3) return 'Not enough trip history yet — showing Google estimate';
  const diffMin = Math.abs(Math.round(diffSec / 60));
  if (diffSec > 60) {
    return `Your history shows this route takes ~${diffMin} min longer than Google estimates`;
  } else if (diffSec < -60) {
    return `Your history shows this route is typically ~${diffMin} min faster than Google estimates`;
  }
  return 'Your commute history closely matches Google estimates for this route';
}

/**
 * Compute recommendation score for a route alternative (0–100).
 * Higher = more recommended.
 */
function scoreAlternative({ googleEtaSec, ourEtaSec, confidence, distanceM }) {
  // Base: normalize ETA (faster = higher score, relative to typical 30-min commute)
  const etaScore = Math.max(0, 100 - (ourEtaSec / (30 * 60)) * 50);
  // Distance penalty: each extra km costs 5 points
  const distancePenalty = (distanceM / 1000) * 2;
  // Confidence bonus
  const confidenceBonus = confidence * 15;

  return Math.min(100, Math.max(0, Math.round(etaScore - distancePenalty + confidenceBonus)));
}

module.exports = { predictETA, scoreAlternative };
