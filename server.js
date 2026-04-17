require('dotenv').config();
const app = require('./src/app');
const { initDatabase } = require('./src/config/database');
const { clearBrokenLocalProxyEnv } = require('./src/config/googleMaps');
const alertScheduler = require('./src/services/alertScheduler');

const PORT = process.env.PORT || 3000;

async function bootstrap() {
  clearBrokenLocalProxyEnv();

  // Initialize SQLite schema
  initDatabase();
  console.log('✓ Database initialized');

  // Start cron-based departure alert scheduler
  alertScheduler.start();
  console.log('✓ Alert scheduler started');

  app.listen(PORT, () => {
    console.log(`✓ Server running on http://localhost:${PORT}`);
    console.log(`  Environment: ${process.env.NODE_ENV || 'development'}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
