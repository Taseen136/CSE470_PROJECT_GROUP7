// Creates, changes and checks login accounts.
const { User } = require('../models');
const { hashPassword, verifyPassword, MIN_LENGTH } = require('./password');
const { badRequest } = require('../services/errors');

const ROLES = ['employee', 'manager', 'admin'];
let dummyHash; // compared when the e-mail is unknown, so both cases take the same time

function checkStrength(password, email = '') {
  const p = String(password || '');
  if (p.length < MIN_LENGTH) throw badRequest(`The password needs at least ${MIN_LENGTH} characters.`);
  if (p.length > 200) throw badRequest('The password can have at most 200 characters.');
  if (new Set(p).size < 5) throw badRequest('The password is too simple. Use more different characters.');
  if (email && p.toLowerCase().includes(email.split('@')[0].toLowerCase()) && email.split('@')[0].length > 3) throw badRequest('The password must not contain your e-mail name.');
}

async function createUser({ name, email, password, role, organizationId = null, departmentId = null, employeeId = null, mustChangePassword = false }, transaction) {
  checkStrength(password, email);
  if (await User.findOne({ where: { email }, transaction })) throw badRequest('This e-mail already has an account.');
  return User.create({ name, email, role, organizationId, departmentId, employeeId, mustChangePassword, passwordHash: await hashPassword(password) }, { transaction });
}

// Returns the user, or null when the e-mail or the password is wrong.
async function authenticate(email, password) {
  const user = await User.findOne({ where: { email } });
  dummyHash = dummyHash || await hashPassword('not-a-real-password');
  const ok = await verifyPassword(password, user ? user.passwordHash : dummyHash);
  if (!user || !ok || !user.active) return null;
  await user.update({ lastLoginAt: new Date() });
  return user;
}

async function setPassword(user, password, { mustChangePassword = false } = {}, transaction) {
  checkStrength(password, user.email);
  return user.update({ passwordHash: await hashPassword(password), mustChangePassword, sessionVersion: user.sessionVersion + 1 }, { transaction });
}

async function changeOwnPassword(user, current, next) {
  if (!(await verifyPassword(current, user.passwordHash))) throw badRequest('Your current password is wrong.');
  if (current === next) throw badRequest('The new password must be different.');
  return setPassword(user, next);
}

module.exports = { ROLES, createUser, authenticate, setPassword, changeOwnPassword, checkStrength };
