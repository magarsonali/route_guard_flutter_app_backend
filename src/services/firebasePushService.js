const fs = require('fs');
const path = require('path');

const serviceAccountPath =
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH ||
  path.join(__dirname, '../../firebase-service-account.json');
const projectId =
  process.env.FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECTID;

let cachedAccessToken = null;
let cachedAccessTokenExpiryMs = 0;

function base64UrlEncode(value) {
  return Buffer.from(value)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function getServiceAccount() {
  if (!fs.existsSync(serviceAccountPath)) {
    throw new Error(
      `Firebase service account file not found at ${serviceAccountPath}`
    );
  }
  return JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'));
}

async function getAccessToken() {
  if (cachedAccessToken && Date.now() < cachedAccessTokenExpiryMs) {
    return cachedAccessToken;
  }

  const serviceAccount = getServiceAccount();
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: serviceAccount.client_email,
    sub: serviceAccount.client_email,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
  };

  const unsignedToken = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(
    JSON.stringify(payload)
  )}`;

  const signer = require('crypto').createSign('RSA-SHA256');
  signer.update(unsignedToken);
  const signature = signer.sign(serviceAccount.private_key, 'base64');
  const jwt = `${unsignedToken}.${signature
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')}`;

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  const data = await response.json();
  if (!response.ok || !data.access_token) {
    throw new Error(`Unable to get Firebase access token: ${JSON.stringify(data)}`);
  }

  cachedAccessToken = data.access_token;
  cachedAccessTokenExpiryMs = Date.now() + (Number(data.expires_in || 3600) - 60) * 1000;
  return cachedAccessToken;
}

async function sendPushToToken({
  token,
  title,
  body,
  data = {},
}) {
  const serviceAccount = getServiceAccount();
  const resolvedProjectId = projectId || serviceAccount.project_id;
  const accessToken = await getAccessToken();

  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${resolvedProjectId}/messages:send`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token,
          notification: { title, body },
          data: Object.fromEntries(
            Object.entries(data).map(([key, value]) => [key, String(value)])
          ),
          android: {
            priority: 'HIGH',
            notification: {
              sound: 'default',
              channel_id: 'safety_alerts_v3',
            },
          },
        },
      }),
    }
  );

  const result = await response.json();
  if (!response.ok) {
    throw new Error(`Firebase push failed: ${JSON.stringify(result)}`);
  }

  return result;
}

async function sendPushToMany({ tokens, title, body, data = {} }) {
  const results = [];
  for (const token of tokens) {
    try {
      const result = await sendPushToToken({ token, title, body, data });
      results.push({ token, ok: true, result });
    } catch (error) {
      results.push({ token, ok: false, error: error.message });
    }
  }
  return results;
}

module.exports = {
  sendPushToToken,
  sendPushToMany,
};
