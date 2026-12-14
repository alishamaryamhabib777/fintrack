require('dotenv').config();
const mysql = require('mysql2/promise');
const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost', port: +(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'fintrack',
  dateStrings: true,          // return DATE/DATETIME as plain strings
  connectionLimit: 10
});
// q() returns the rows (SELECT) or the result header (INSERT/UPDATE/DELETE)
const q = async (sql, params = []) => (await pool.query(sql, params.map(p => p === undefined ? null : p)))[0];
module.exports = { q, pool };
