const { all, get, run } = require('../config/database');

function getContactsByUser(userId = 'default_user') {
  return all(
    `SELECT * FROM emergency_contacts
     WHERE user_id = ?
     ORDER BY created_at DESC, id DESC`,
    [userId]
  );
}

function getContactById(id) {
  return get('SELECT * FROM emergency_contacts WHERE id = ?', [id]);
}

function createContact(contact) {
  const {
    user_id = 'default_user',
    name,
    phone,
    relationship = '',
  } = contact;

  const result = run(
    `INSERT INTO emergency_contacts (user_id, name, phone, relationship)
     VALUES (?, ?, ?, ?)`,
    [user_id, name, phone, relationship]
  );

  return getContactById(result.lastInsertRowid);
}

function deleteContact(id) {
  return run('DELETE FROM emergency_contacts WHERE id = ?', [id]);
}

function registerDeviceToken({
  contact_id,
  user_id = 'default_user',
  device_token,
  device_label = '',
  platform = 'android',
}) {
  run(
    `INSERT INTO emergency_contact_devices (contact_id, user_id, device_token, device_label, platform)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(contact_id, device_token) DO UPDATE SET
       device_label = excluded.device_label,
       platform = excluded.platform,
       last_seen_at = datetime('now')`,
    [contact_id, user_id, device_token, device_label, platform]
  );
  return getDeviceTokensByContact(contact_id);
}

function getDeviceTokensByContact(contactId) {
  return all(
    `SELECT * FROM emergency_contact_devices
     WHERE contact_id = ?
     ORDER BY last_seen_at DESC, id DESC`,
    [contactId]
  );
}

function deleteDeviceToken(contactId, token) {
  return run(
    `DELETE FROM emergency_contact_devices
     WHERE contact_id = ? AND device_token = ?`,
    [contactId, token]
  );
}

module.exports = {
  getContactsByUser,
  getContactById,
  createContact,
  deleteContact,
  registerDeviceToken,
  getDeviceTokensByContact,
  deleteDeviceToken,
};
