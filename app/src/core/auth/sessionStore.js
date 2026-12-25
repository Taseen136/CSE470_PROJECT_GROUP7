// Keeps express-session data in our own database table.
const { Op } = require('sequelize');
const session = require('express-session');
const { Session } = require('../models');
const env = require('../config/env');

const expiry = (sess) => (sess.cookie?.expires ? new Date(sess.cookie.expires) : new Date(Date.now() + env.sessionHours * 3600e3));
const reply = (promise, cb = () => {}) => promise.then((v) => cb(null, v), (e) => cb(e));

class SessionStore extends session.Store {
  get(sid, cb) {
    reply(Session.findByPk(sid).then((row) => (row && row.expiresAt > new Date() ? JSON.parse(row.data) : null)), cb);
  }
  set(sid, sess, cb) {
    reply(Session.upsert({ sid, data: JSON.stringify(sess), expiresAt: expiry(sess) }).then(() => undefined), cb);
  }
  touch(sid, sess, cb) {
    reply(Session.update({ expiresAt: expiry(sess) }, { where: { sid } }).then(() => undefined), cb);
  }
  destroy(sid, cb) {
    reply(Session.destroy({ where: { sid } }).then(() => undefined), cb);
  }
  static purgeExpired() {
    return Session.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } });
  }
}

module.exports = SessionStore;
