function errorHandler(err, req, res, next) {
  console.error(`[Error] ${req.method} ${req.path}:`, err.message);

  if (err.message?.includes('GOOGLE_MAPS_API_KEY')) {
    return res.status(503).json({ error: 'Maps service not configured', detail: err.message });
  }

  if (err.message?.startsWith('Google Maps API error:')) {
    return res.status(502).json({ error: 'Maps API error', detail: err.message });
  }

  const status = err.status || err.statusCode || 500;
  res.status(status).json({
    error: status >= 500 ? 'Internal server error' : err.message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
}

module.exports = errorHandler;
