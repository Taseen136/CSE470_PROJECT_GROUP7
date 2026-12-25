// Loads the models of core and of every member module, then links them.
const fs = require('fs');
const path = require('path');
const { DataTypes } = require('sequelize');
const { sequelize, inTransaction } = require('../config/database');

const db = {};
const load = (dir) => {
  for (const file of fs.readdirSync(dir).filter((f) => /^[A-Z].*\.js$/.test(f))) {
    db[path.basename(file, '.js')] = require(path.join(dir, file))(sequelize, DataTypes);
  }
};
load(__dirname);
for (const member of ['member1', 'member2', 'member3', 'member4']) load(path.join(__dirname, '../../modules', member, 'models'));
require('./associations')(db);

module.exports = { ...db, sequelize, inTransaction };
