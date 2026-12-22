'use strict';
const fs=require('fs');
const path=require('path');
const {Pool}=require('pg');
if(!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.PGSSLMODE==='disable'?false:{rejectUnauthorized:false}});
(async()=>{
  const client=await pool.connect();
  try {
    const sql=fs.readFileSync(path.join(__dirname,'migrations','005_bot_operations.sql'),'utf8');
    await client.query(sql);
    console.log('Migration 005_bot_operations.sql applied.');
  } finally { client.release(); await pool.end(); }
})().catch(e=>{console.error('Migration failed:',e.message);process.exit(1);});
