// Feature 12: webhook + SMTP escalation alerts.
// Webhooks get a JSON POST signed with HMAC-SHA256 (header X-PromptShield-Signature).
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { AlertChannel, AlertEvent } = require('../models');

const EVENTS = ['incident.critical', 'incident.created', 'circuit.tripped', 'budget.warning', 'budget.exhausted', 'wallet.low', 'hitl.pending'];

let transport;
function mailer() {
  if (transport) return transport;
  transport = process.env.SMTP_HOST
    ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined })
    : nodemailer.createTransport({ jsonTransport: true }); // no SMTP configured: build the mail but don't send it
  return transport;
}

async function deliver(channel, event, payload) {
  const body = { event, organizationId: channel.organizationId, timestamp: new Date().toISOString(), data: payload };
  try {
    if (channel.type === 'webhook') {
      const json = JSON.stringify(body);
      const sig = crypto.createHmac('sha256', channel.secret || '').update(json).digest('hex');
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 5000);
      const res = await fetch(channel.target, { method: 'POST', headers: { 'content-type': 'application/json', 'x-promptshield-event': event, 'x-promptshield-signature': sig }, body: json, signal: ctl.signal }).finally(() => clearTimeout(t));
      return AlertEvent.create({ alertChannelId: channel.id, organizationId: channel.organizationId, event, payload: body, status: res.ok ? 'sent' : 'failed', responseInfo: `HTTP ${res.status}` });
    }
    const info = await mailer().sendMail({
      from: process.env.SMTP_FROM || 'alerts@promptshield.local', to: channel.target,
      subject: `[PromptShield] ${event}`, text: JSON.stringify(body, null, 2),
    });
    return AlertEvent.create({ alertChannelId: channel.id, organizationId: channel.organizationId, event, payload: body, status: process.env.SMTP_HOST ? 'sent' : 'logged', responseInfo: info.messageId || 'built (SMTP not configured)' });
  } catch (e) {
    return AlertEvent.create({ alertChannelId: channel.id, organizationId: channel.organizationId, event, payload: body, status: 'failed', responseInfo: e.message });
  }
}

// Fire-and-forget dispatch to every matching channel of the org
async function dispatch(organizationId, event, payload = {}) {
  const channels = await AlertChannel.findAll({ where: { organizationId, active: true } });
  const matching = channels.filter((c) => (c.events || []).includes(event)
    && (payload.threatScore == null || payload.threatScore >= (c.minThreatScore || 0)));
  return Promise.all(matching.map((c) => deliver(c, event, payload)));
}

module.exports = { dispatch, deliver, EVENTS };
