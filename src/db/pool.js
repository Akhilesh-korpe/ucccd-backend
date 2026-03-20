require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
    host    : process.env.DB_HOST,
    port    : parseInt(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME,
    user    : process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl     : { rejectUnauthorized: false },
    max     : 10,
});

pool.on('error', (err) => console.error('DB pool error:', err.message));

pool.query('SELECT NOW()')
    .then(() => console.log('🗄️  PostgreSQL connected'))
    .catch(err => console.error('❌  PostgreSQL connection failed:', err.message));

module.exports = pool;