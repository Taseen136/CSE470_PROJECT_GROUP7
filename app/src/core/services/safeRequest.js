// Safe outgoing HTTP for webhooks (Feature 12) and AI providers (Features 2 and 4).
// It refuses addresses inside the server's own network, so nobody can use PromptShield to reach internal systems.
// The address is checked again at connection time, because a DNS name can change after we saved it.
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const env = require('../config/env');
const { badRequest } = require('./errors');

const blocked = new net.BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(ip, bits, 'ipv4');

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) return blocked.check(ip, 'ipv4');
  if (!net.isIPv6(ip)) return true;
  // Only normal public IPv6 (2000::/3) is allowed. Tunnel ranges can hide an IPv4 address, so they are refused too.
  const [a, b] = ip.split(':');
  const first = parseInt(a || '0', 16);
  if (first < 0x2000 || first > 0x3fff) return true;
  return first === 0x2002 || (first === 0x2001 && ['', '0', '0000', 'db8', '0db8'].includes(b));
}

const isAllowlisted = (url) => env.outboundAllowed.includes(url.host.toLowerCase());

// Checks the shape of a URL. Throws a 400 error when it is not acceptable.
function parseUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw badRequest('The URL is not valid.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw badRequest('The URL must start with http:// or https://.');
  if (url.username || url.password) throw badRequest('The URL must not contain a user name or password.');
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!isAllowlisted(url)) {
    if (net.isIP(host) ? isPrivateAddress(host) : !host.includes('.') || /(^|\.)(localhost|local|internal|lan|home|corp|localdomain)$/i.test(host)) {
      throw badRequest('This address is inside a private network, so it is not allowed.');
    }
  }
  return url;
}

// DNS lookup that fails when the name points to a private address.
function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, list) => {
    if (err) return callback(err);
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
      return callback(Object.assign(new Error('This address is inside a private network, so it is not allowed.'), { code: 'EPRIVATE' }));
    }
    return options.all ? callback(null, list) : callback(null, list[0].address, list[0].family);
  });
}

// Used when a form is saved. A name that does not resolve yet is fine: it is checked again when we connect.
async function assertPublicUrl(raw) {
  const url = parseUrl(raw);
  if (isAllowlisted(url) || net.isIP(url.hostname.replace(/^\[|\]$/g, ''))) return url.href;
  await new Promise((resolve, reject) => {
    safeLookup(url.hostname, {}, (err) => (err?.code === 'EPRIVATE' ? reject(badRequest(err.message)) : resolve()));
  });
  return url.href;
}

// Sends one request. Redirects are not followed, because they could lead to a private address.
async function safeRequest(raw, { method = 'POST', headers = {}, body, timeoutMs = 5000, maxBytes = 2_000_000 } = {}) {
  const url = parseUrl(raw);
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(url, {
      method, agent: false, signal: AbortSignal.timeout(timeoutMs),
      headers: { ...headers, ...(body ? { 'content-length': Buffer.byteLength(body) } : {}) },
      ...(isAllowlisted(url) ? {} : { lookup: safeLookup }),
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) req.destroy(new Error('The answer is too large.'));
        else chunks.push(c);
      });
      res.on('end', () => resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', (e) => reject(e.name === 'AbortError' || e.name === 'TimeoutError' ? new Error(`No answer within ${timeoutMs} ms`) : e));
    req.end(body);
  });
}

module.exports = { assertPublicUrl, safeRequest, isPrivateAddress, parseUrl };
