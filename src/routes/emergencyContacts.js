const router = require('express').Router();
const {
  getContactsByUser,
  getContactById,
  createContact,
  deleteContact,
  registerDeviceToken,
  getDeviceTokensByContact,
  deleteDeviceToken,
} = require('../models/emergencyContact');
const { sendPushToMany } = require('../services/firebasePushService');

// GET /api/v1/emergency-contacts
router.get('/', (req, res, next) => {
  try {
    const contacts = getContactsByUser(req.query.user_id || 'default_user');
    res.json({ contacts });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/emergency-contacts
router.post('/', (req, res, next) => {
  try {
    const { name, phone, relationship } = req.body;
    if (!name || !phone) {
      return res.status(400).json({ error: 'name and phone are required' });
    }

    const contact = createContact({
      name: String(name).trim(),
      phone: String(phone).trim(),
      relationship: relationship == null ? '' : String(relationship).trim(),
    });

    res.status(201).json({ contact });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/emergency-contacts/:id/devices
router.get('/:id/devices', (req, res, next) => {
  try {
    const devices = getDeviceTokensByContact(req.params.id);
    res.json({ devices });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/emergency-contacts/:id/devices
router.post('/:id/devices', (req, res, next) => {
  try {
    const { device_token, device_label, platform } = req.body;
    if (!device_token) {
      return res.status(400).json({ error: 'device_token is required' });
    }

    const contact = getContactById(req.params.id);
    if (!contact) {
      return res.status(404).json({ error: 'Emergency contact not found' });
    }

    const devices = registerDeviceToken({
      contact_id: Number(req.params.id),
      device_token: String(device_token).trim(),
      device_label: device_label == null ? '' : String(device_label).trim(),
      platform: platform == null ? 'android' : String(platform).trim(),
    });

    res.status(201).json({ devices });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/v1/emergency-contacts/:id/devices
router.delete('/:id/devices', (req, res, next) => {
  try {
    const { device_token } = req.body;
    if (!device_token) {
      return res.status(400).json({ error: 'device_token is required' });
    }
    deleteDeviceToken(req.params.id, String(device_token));
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/emergency-contacts/:id/test-push
router.post('/:id/test-push', async (req, res, next) => {
  try {
    const contact = getContactById(req.params.id);
    if (!contact) {
      return res.status(404).json({ error: 'Emergency contact not found' });
    }

    const devices = getDeviceTokensByContact(req.params.id);
    if (devices.length === 0) {
      return res.status(400).json({ error: 'No family device tokens registered for this contact' });
    }

    const title = req.body.title || 'Family Safety Alert';
    const body =
      req.body.body ||
      `Test push for ${contact.name}. This is how family SOS notifications will appear.`;

    const results = await sendPushToMany({
      tokens: devices.map((d) => d.device_token),
      title,
      body,
      data: {
        type: 'family_sos_test',
        contact_id: contact.id,
        contact_name: contact.name,
      },
    });

    res.json({
      success: results.some((r) => r.ok),
      results,
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/v1/emergency-contacts/:id
router.delete('/:id', (req, res, next) => {
  try {
    deleteContact(req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
