// Feature 12: alerts by webhook and e-mail.
// dispatch() only writes the alert to the database, so a slow receiver never slows down a prompt.
// A background worker sends it, and tries again later when it fails.
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { Op } = require('sequelize');
const { AlertChannel, AlertEvent } = require('../../../core/models');
const { encrypt, decrypt, randomToken } = require('../../../core/services/crypto');
const { assertPublicUrl, safeRequest } = require('../../../core/services/safeRequest');
const { findOr404 } = require('../../../core/services/errors');
const env = require('../../../core/config/env');
const audit = require('../../member1/services/auditService');

const EVENTS = ['incident.critical', 'incident.created', 'circuit.tripped', 'budget.warning', 'budget.exhausted', 'wallet.low', 'hitl.pending'];
const RETRY_AFTER_MS = [30_000, 2 * 60_000, 10 * 60_000, 60 * 60_000]; // wait before try 2, 3, 4 and 5
const MAX_ATTEMPTS = RETRY_AFTER_MS.length + 1;

let transport;
function mailer() {
  const { host, port, user, pass } = env.smtp;
  // Without SMTP settings the e-mail is built and logged, but not sent.
  transport = transport || nodemailer.createTransport(host ? { host, port, auth: user ? { user, pass } : undefined, connectionTimeout: 10_000 } : { jsonTransport: true });
  return transport;
}

// The receiver can check this signature to be sure that the alert is from PromptShield.
const sign = (secret, body) => crypto.createHmac('sha256', secret).update(body).digest('hex');

async function send(channel, row) {
  const body = JSON.stringify(row.payload);
  if (channel.type === 'webhook') {
    const res = await safeRequest(channel.target, {
      body, timeoutMs: 5000, maxBytes: 100_000,
      headers: { 'content-type': 'application/json', 'x-promptshield-event': row.event, 'x-promptshield-delivery': String(row.id), 'x-promptshield-signature': sign(decrypt(channel.encryptedSecret), body) },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { status: 'sent', responseInfo: `HTTP ${res.status}` };
  }
  await mailer().sendMail({ from: env.smtp.from, to: channel.target, subject: `[PromptShield] ${row.event}`, text: JSON.stringify(row.payload, null, 2) });
  return env.smtp.host ? { status: 'sent', responseInfo: 'E-mail sent' } : { status: 'logged', responseInfo: 'Built, not sent (SMTP is not set up)' };
}

// Tries to deliver one alert and saves the result.
async function deliver(row, channel) {
  const attempts = row.attempts + 1;
  try {
    return await row.update({ ...(await send(channel, row)), attempts, nextAttemptAt: null });
  } catch (e) {
    const giveUp = attempts >= MAX_ATTEMPTS;
    return row.update({ status: giveUp ? 'failed' : 'pending', attempts, responseInfo: e.message, nextAttemptAt: giveUp ? null : new Date(Date.now() + RETRY_AFTER_MS[attempts - 1]) });
  }
}

// Background worker: sends everything that is due. Only one run at a time.
let running = null;
function deliverDue() {
  running = running || (async () => {
    const due = await AlertEvent.findAll({ where: { status: 'pending', nextAttemptAt: { [Op.lte]: new Date() } }, include: AlertChannel, order: [['id', 'ASC']], limit: 50 });
    await Promise.all(due.map((row) => deliver(row, row.AlertChannel)));
    return due.length;
  })().finally(() => { running = null; });
  return running;
}

const queue = (channel, event, data) => AlertEvent.create({
  alertChannelId: channel.id, organizationId: channel.organizationId, event, nextAttemptAt: new Date(),
  payload: { event, organizationId: channel.organizationId, timestamp: new Date().toISOString(), data },
});

// Saves the alert for every channel that wants it.
async function dispatch(organizationId, event, data = {}) {
  const channels = await AlertChannel.findAll({ where: { organizationId, active: true } });
  const wanted = channels.filter((c) => c.events.includes(event) && (data.threatScore == null || data.threatScore >= c.minThreatScore));
  return Promise.all(wanted.map((c) => queue(c, event, data)));
}

// ---- used by the Alerts page ----
const find = (organizationId, id) => findOr404(AlertChannel, { id, organizationId });

async function overview(organizationId) {
  return {
    channels: await AlertChannel.findAll({ where: { organizationId }, order: [['name', 'ASC']] }),
    events: await AlertEvent.findAll({ where: { organizationId }, include: AlertChannel, order: [['id', 'DESC']], limit: 50 }),
  };
}

// Returns the signing secret once. After that it is only stored encrypted.
async function createChannel(actor, organizationId, data) {
  const secret = data.type === 'webhook' ? `whsec_${randomToken(24)}` : null;
  const target = data.type === 'webhook' ? await assertPublicUrl(data.target) : data.target;
  const channel = await AlertChannel.create({ ...data, target, encryptedSecret: secret && encrypt(secret), organizationId });
  await audit.record({ actor, action: 'alert.channel_create', entityType: 'AlertChannel', entityId: channel.id, after: channel, organizationId });
  return { channel, secret };
}

async function updateChannel(actor, organizationId, id, data) {
  const c = await find(organizationId, id);
  const before = audit.snapshot(c);
  await c.update(data);
  await audit.record({ actor, action: 'alert.channel_update', entityType: 'AlertChannel', entityId: id, before, after: c, organizationId });
  return c;
}

async function removeChannel(actor, organizationId, id) {
  const c = await find(organizationId, id);
  const before = audit.snapshot(c);
  await c.destroy();
  await audit.record({ actor, action: 'alert.channel_delete', entityType: 'AlertChannel', entityId: id, before, organizationId });
}

// Sends a test alert now and returns the result. It is not repeated when it fails.
async function testChannel(organizationId, id) {
  const c = await find(organizationId, id);
  const row = await AlertEvent.create({
    alertChannelId: c.id, organizationId, event: 'test.ping', attempts: MAX_ATTEMPTS - 1,
    payload: { event: 'test.ping', organizationId, timestamp: new Date().toISOString(), data: { message: 'Test alert from PromptShield' } },
  });
  return deliver(row, c);
}

module.exports = { EVENTS, MAX_ATTEMPTS, sign, dispatch, deliverDue, overview, createChannel, updateChannel, removeChannel, testChannel };
