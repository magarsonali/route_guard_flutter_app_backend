const router = require('express').Router();
const commuteRoutes = require('./commute');
const routesRoutes = require('./routes');
const alertsRoutes = require('./alerts');
const placesRoutes = require('./places');
const emergencyContactsRoutes = require('./emergencyContacts');

router.use('/commute', commuteRoutes);
router.use('/routes', routesRoutes);
router.use('/alerts', alertsRoutes);
router.use('/places', placesRoutes);
router.use('/emergency-contacts', emergencyContactsRoutes);

module.exports = router;
