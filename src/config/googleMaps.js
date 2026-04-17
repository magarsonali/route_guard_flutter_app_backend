const { Client } = require('@googlemaps/google-maps-services-js');

let client;

function clearBrokenLocalProxyEnv() {
  const proxyKeys = [
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'http_proxy',
    'https_proxy',
    'all_proxy',
    'GIT_HTTP_PROXY',
    'GIT_HTTPS_PROXY',
  ];

  for (const key of proxyKeys) {
    const value = process.env[key];
    if (value && value.includes('127.0.0.1:9')) {
      delete process.env[key];
    }
  }
}

function getGoogleMapsClient() {
  if (!client) {
    if (!process.env.GOOGLE_MAPS_API_KEY) {
      throw new Error('GOOGLE_MAPS_API_KEY environment variable is required');
    }
    clearBrokenLocalProxyEnv();
    client = new Client({});
  }
  return client;
}

module.exports = { getGoogleMapsClient, clearBrokenLocalProxyEnv };
