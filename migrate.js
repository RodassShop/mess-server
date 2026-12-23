'use strict';
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false }
});

(async () => {
  const directory = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(directory)
    .filter(name => /^\d{3}_.+\.sql$/.test(name))
    .sort();

  const client = await pool.connect();
  try {
    for (const file of files) {
      console.log('Applying ' + file);
      await client.query(fs.readFileSync(path.join(directory, file), 'utf8'));
      console.log('Applied ' + file);
    }
  } finally {
    client.release();
    await pool.end();
  }
})().catch(error => {
  console.error('Migration failed:', error.message);
  process.exit(1);
});
