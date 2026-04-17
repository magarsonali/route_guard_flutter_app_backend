const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const apiRoutes = require('./routes/index');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Security & parsing
app.use(helmet());
// Support comma-separated origins, or '*' for open dev
const _rawOrigin = process.env.CORS_ORIGIN || '*';
const _allowedOrigins = _rawOrigin === '*'
  ? '*'
  : _rawOrigin.split(',').map((o) => o.trim());
app.use(cors({
  origin: _allowedOrigins === '*'
    ? '*'
    : (origin, callback) => {
        // Allow requests with no origin (mobile apps, curl) or matching origins
        if (!origin || _allowedOrigins.includes(origin)) return callback(null, true);
        callback(new Error(`CORS: origin ${origin} not allowed`));
      },
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API routes
app.use('/api/v1', apiRoutes);

// Global error handler (must be last)
app.use(errorHandler);

module.exports = app;
