'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const shop = require('../shop');

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const userId = 'veygram-smoke-user';
  let credited = 0;
  try {
    await pool.query('CREATE TABLE IF NOT EXISTS veygram_state (id INTEGER PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    await pool.query(
      "INSERT INTO veygram_state(id,data) VALUES(1,$1::jsonb) ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data",
      [JSON.stringify({users:{[userId]:{id:userId,stars:0}}})]
    );
    await pool.query(
      "INSERT INTO users(id,name,stars,data) VALUES($1,'Smoke Test',0,$2::jsonb) ON CONFLICT(id) DO UPDATE SET stars=0,data=EXCLUDED.data",
      [userId,JSON.stringify({id:userId,stars:0})]
    );

    async function fulfill(item, key) {
      const id = crypto.randomUUID();
      await pool.query(
        "INSERT INTO orders(id,user_id,status,total,currency,idempotency_key,items,paid_at) VALUES($1,$2,'paid',0,'MANUAL',$3,$4::jsonb,NOW())",
        [id,userId,'smoke:'+key,JSON.stringify([item])]
      );
      await pool.query(
        "INSERT INTO order_fulfillments(order_id,status,idempotency_key) VALUES($1,'pending',$2)",
        [id,'smoke:'+key]
      );
      const result = await shop.fulfillOrder(pool,id,(_user,amount)=>{credited+=amount;});
      assert.equal(result.completed,true);
      return id;
    }

    const phone = '+88810000001';
    const phoneOrder = await fulfill(
      {code:'smoke-phone',title:phone,item_type:'phone_number',metadata:{number:phone},quantity:1},
      'phone'
    );
    const phoneRow = await pool.query('SELECT user_id FROM user_phones WHERE phone=$1',[phone]);
    assert.equal(phoneRow.rows[0]?.user_id,userId);
    const phoneAsset = await pool.query('SELECT 1 FROM shop_user_assets WHERE source_order_id=$1',[phoneOrder]);
    assert.equal(phoneAsset.rowCount,1);

    const usernameOrder = await fulfill(
      {code:'smoke-name',title:'@smokenick',item_type:'veygram_username',metadata:{username:'@smokenick'},quantity:1},
      'username'
    );
    const usernameRow = await pool.query("SELECT user_id FROM usernames WHERE normalized_username='smokenick'");
    assert.equal(usernameRow.rows[0]?.user_id,userId);
    const nameAsset = await pool.query('SELECT 1 FROM shop_user_assets WHERE source_order_id=$1',[usernameOrder]);
    assert.equal(nameAsset.rowCount,1);

    const starsOrder = await fulfill(
      {code:'stars_500',title:'500 Stars',item_type:'stars',metadata:{stars:500},quantity:1},
      'stars'
    );
    const state = await pool.query("SELECT data #>> '{users,veygram-smoke-user,stars}' AS stars FROM veygram_state WHERE id=1");
    assert.equal(Number(state.rows[0].stars),500);
    const relational = await pool.query('SELECT stars FROM users WHERE id=$1',[userId]);
    assert.equal(Number(relational.rows[0].stars),500);
    assert.equal(credited,500);

    const duplicate = await shop.fulfillOrder(pool,starsOrder,()=>{throw new Error('duplicate callback');});
    assert.equal(duplicate.duplicate,true);
    assert.equal(credited,500);
    console.log('Veygram commerce smoke test passed: phone, username, Stars and idempotent fulfillment.');
  } finally {
    await pool.query("DELETE FROM users WHERE id=$1",[userId]).catch(()=>{});
    await pool.query("DELETE FROM veygram_state WHERE id=1").catch(()=>{});
    await pool.end();
  }
}

main().catch(error=>{console.error(error);process.exit(1);});
