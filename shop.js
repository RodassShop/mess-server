const crypto = require('crypto');

const PAYMENT_METHODS = new Set([
  'telegram_stars',
  'gram',
  'sbp'
]);

// Точная арифметика для NUMERIC(20,6): все вычисления в миллионных долях.
function toMicros(value) {
  const match = /^(\d{1,14})(?:\.(\d{1,6}))?$/.exec(String(value));
  if (!match) throw new Error('Некорректная стоимость товара.');

  return BigInt(match[1]) * 1000000n +
    BigInt((match[2] || '').padEnd(6, '0'));
}

function fromMicros(value) {
  const whole = value / 1000000n;
  const fraction = (value % 1000000n)
    .toString()
    .padStart(6, '0')
    .replace(/0+$/, '');

  return fraction ? `${whole}.${fraction}` : String(whole);
}

async function releaseExpired(client) {
  const result = await client.query(`
    SELECT id, items
    FROM orders
    WHERE status = 'pending'
      AND expires_at <= NOW()
      AND reservation_released = FALSE
    FOR UPDATE
  `);

  for (const order of result.rows) {
    for (const item of order.items || []) {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) continue;

      await client.query(`
        UPDATE catalog_items
        SET quantity_available = quantity_available + $1
        WHERE code = $2
          AND quantity_available IS NOT NULL
      `, [item.quantity, item.code]);
    }

    await client.query(`
      UPDATE orders
      SET status = 'expired',
          reservation_released = TRUE,
          updated_at = NOW()
      WHERE id = $1
    `, [order.id]);
  }
}

function sameRequest(order, code, quantity, method) {
  const items = Array.isArray(order.items) ? order.items : [];

  return order.payment_method === method &&
    items.length === 1 &&
    items[0].code === code &&
    Number(items[0].quantity) === quantity;
}

async function createOrder(pool, userId, body) {
  const code = String(body.code || '').trim();
  const quantity = Number(body.quantity || 1);
  const method = String(body.payment_method || '');
  const key = String(body.idempotency_key || '');
  const idempotencyKey = String(userId) + ':' + key;

  if (!code || code.length > 100)
    throw new Error('Некорректный товар.');

  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100)
    throw new Error('Некорректное количество.');

  if (!PAYMENT_METHODS.has(method))
    throw new Error('Неизвестный способ оплаты.');

  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(key))
    throw new Error('Некорректный ключ заказа.');

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Сериализуем запросы с одинаковым ключом заказа.
    await client.query(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [idempotencyKey]
    );

    const old = await client.query(
      'SELECT * FROM orders WHERE idempotency_key = $1',
      [idempotencyKey]
    );

    if (old.rowCount) {
      const existing = old.rows[0];

      if (String(existing.user_id) !== String(userId))
        throw new Error('Конфликт ключа заказа.');

      if (!sameRequest(existing, code, quantity, method))
        throw new Error('Ключ заказа уже использован с другими параметрами.');

      await client.query('COMMIT');
      return existing;
    }

    await releaseExpired(client);

    const found = await client.query(`
      SELECT *
      FROM catalog_items
      WHERE code = $1 AND active = TRUE
      FOR UPDATE
    `, [code]);

    if (!found.rowCount)
      throw new Error('Товар не найден или недоступен.');

    const item = found.rows[0];

    if (item.price == null || !item.currency)
      throw new Error('У товара не настроена цена.');

    if (item.quantity_available !== null &&
        item.quantity_available < quantity)
      throw new Error('Недостаточно товара на складе.');

    const unitPriceMicros = toMicros(item.price);
    const totalMicros = unitPriceMicros * BigInt(quantity);

    if (unitPriceMicros <= 0n || totalMicros <= 0n)
      throw new Error('Некорректная стоимость товара.');

    const unitPrice = fromMicros(unitPriceMicros);
    const total = fromMicros(totalMicros);

    if (item.quantity_available !== null) {
      await client.query(`
        UPDATE catalog_items
        SET quantity_available = quantity_available - $1
        WHERE id = $2
      `, [quantity, item.id]);
    }

    const orderId = crypto.randomUUID();

    const result = await client.query(`
      INSERT INTO orders (
        id, user_id, status, total, currency,
        payment_method, idempotency_key, items, expires_at
      )
      VALUES (
        $1, $2, 'pending', $3, $4, $5, $6, $7::jsonb,
        NOW() + INTERVAL '15 minutes'
      )
      RETURNING *
    `, [
      orderId,
      String(userId),
      total,
      item.currency,
      method,
      idempotencyKey,
      JSON.stringify([{
        code: item.code,
        title: item.title,
        item_type: item.item_type,
        metadata: item.metadata || {},
        quantity,
        unit_price: unitPrice
      }])
    ]);

    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function listOrders(pool, userId) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await releaseExpired(client);

    const result = await client.query(`
      SELECT id, status, total, currency, payment_method,
             items, created_at, updated_at, expires_at
      FROM orders
      WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT 100
    `, [String(userId)]);

    await client.query('COMMIT');
    return result.rows;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function getOrder(pool, userId, orderId) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await releaseExpired(client);

    const result = await client.query(`
      SELECT id, status, total, currency, payment_method,
             items, created_at, updated_at, expires_at
      FROM orders
      WHERE id = $1 AND user_id = $2
    `, [orderId, String(userId)]);

    await client.query('COMMIT');
    return result.rows[0] || null;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}


// Создание платёжной записи для существующего заказа.
async function createPayment(pool, userId, orderId, provider) {
  if (!PAYMENT_METHODS.has(provider)) {
    throw new Error('Неподдерживаемый способ оплаты.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const result = await client.query(`
      SELECT id, status, total, currency, payment_method, expires_at
      FROM orders
      WHERE id = $1 AND user_id = $2
      FOR UPDATE
    `, [orderId, String(userId)]);

    const order = result.rows[0];
    if (!order) throw new Error('Заказ не найден.');
    if (order.status !== 'pending') throw new Error('Заказ уже не ожидает оплаты.');
    if (order.payment_method !== provider) {
      throw new Error('Способ оплаты не совпадает с заказом.');
    }
    if (order.expires_at && new Date(order.expires_at) <= new Date()) {
      await releaseExpired(client);
      throw new Error('Срок оплаты заказа истёк.');
    }

    const existing = await client.query(`
      SELECT id, provider, provider_payment_id, status, amount, currency
      FROM payments
      WHERE order_id = $1 AND provider = $2
      ORDER BY id DESC LIMIT 1
    `, [orderId, provider]);

    if (existing.rows.length) {
      await client.query('COMMIT');
      return existing.rows[0];
    }

    const payment = await client.query(`
      INSERT INTO payments
        (order_id, provider, status, amount, currency, metadata)
      VALUES ($1, $2, 'pending', $3, $4, '{}')
      RETURNING id, order_id, provider, provider_payment_id,
                status, amount, currency, created_at
    `, [orderId, provider, order.total, order.currency]);

    await client.query('COMMIT');
    return payment.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Привязка идентификатора, полученного от платёжного провайдера.
async function attachProviderPaymentId(pool, userId, paymentId, providerPaymentId) {
  const externalId = String(providerPaymentId || '').trim();
  if (!externalId || externalId.length > 255) {
    throw new Error('Некорректный ID платежа провайдера.');
  }

  const result = await pool.query(`
    UPDATE payments p
    SET provider_payment_id = $1, updated_at = NOW()
    FROM orders o
    WHERE p.id = $2
      AND p.order_id = o.id
      AND o.user_id = $3
      AND p.status = 'pending'
      AND (p.provider_payment_id IS NULL OR p.provider_payment_id = $1)
    RETURNING p.id, p.provider, p.provider_payment_id, p.status
  `, [externalId, paymentId, String(userId)]);

  if (!result.rows.length) {
    throw new Error('Платёж не найден или уже привязан.');
  }
  return result.rows[0];
}

// Вызывать ТОЛЬКО после проверки подписи/подлинности события провайдера.
async function confirmPayment(pool, data) {
  const provider = String(data.provider || '');
  const eventId = String(data.eventId || '').trim();
  const externalId = String(data.providerPaymentId || '').trim();
  const currency = String(data.currency || '').trim().toUpperCase();

  if (!PAYMENT_METHODS.has(provider) || !eventId || !externalId) {
    throw new Error('Некорректные данные платёжного события.');
  }
  if (eventId.length > 255 || externalId.length > 255) {
    throw new Error('Слишком длинный идентификатор события.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const event = await client.query(`
      INSERT INTO payment_events
        (provider, provider_event_id, event_type, status, payload)
      VALUES ($1, $2, 'payment_succeeded', 'received', '{}')
      ON CONFLICT (provider, provider_event_id) DO NOTHING
      RETURNING id
    `, [provider, eventId]);

    if (!event.rows.length) {
      await client.query('COMMIT');
      return { duplicate: true };
    }

    const paymentResult = await client.query(`
      SELECT p.*, o.status AS order_status, o.expires_at,
             o.user_id, o.currency AS order_currency
      FROM payments p
      JOIN orders o ON o.id = p.order_id
      WHERE p.provider = $1 AND p.provider_payment_id = $2
      FOR UPDATE OF p, o
    `, [provider, externalId]);

    const payment = paymentResult.rows[0];

    if (!payment) {
      await client.query(`
        UPDATE payment_events
        SET status = 'rejected',
            error_message = 'Payment not found',
            processed_at = NOW()
        WHERE id = $1
      `, [event.rows[0].id]);
      await client.query('COMMIT');
      return { accepted: false, reason: 'payment_not_found' };
    }

    const receivedAmount = toMicros(data.amount);
    const expectedAmount = toMicros(payment.amount);

    if (
      receivedAmount !== expectedAmount ||
      currency !== String(payment.currency).toUpperCase() ||
      currency !== String(payment.order_currency).toUpperCase()
    ) {
      await client.query(`
        UPDATE payment_events
        SET status = 'rejected',
            error_message = 'Amount or currency mismatch',
            processed_at = NOW()
        WHERE id = $1
      `, [event.rows[0].id]);
      await client.query('COMMIT');
      return { accepted: false, reason: 'amount_or_currency_mismatch' };
    }

    if (payment.status === 'succeeded') {
      await client.query(`
        UPDATE payment_events
        SET status = 'processed', payment_id = $1, processed_at = NOW()
        WHERE id = $2
      `, [payment.id, event.rows[0].id]);
      await client.query('COMMIT');
      return { accepted: true, alreadyPaid: true };
    }

    if (payment.status !== 'pending') {
      await client.query(`
        UPDATE payment_events
        SET status = 'review', payment_id = $1,
            error_message = 'Payment is not pending',
            processed_at = NOW()
        WHERE id = $2
      `, [payment.id, event.rows[0].id]);
      await client.query('COMMIT');
      return { accepted: false, reason: 'payment_not_pending' };
    }

    if (
      payment.order_status !== 'pending' ||
      (payment.expires_at && new Date(payment.expires_at) <= new Date())
    ) {
      await client.query(`
        UPDATE payments SET status = 'late_success', updated_at = NOW()
        WHERE id = $1
      `, [payment.id]);

      await client.query(`
        UPDATE payment_events
        SET status = 'review', payment_id = $1,
            error_message = 'Late payment; manual review required',
            processed_at = NOW()
        WHERE id = $2
      `, [payment.id, event.rows[0].id]);

      await client.query('COMMIT');
      return { accepted: true, late: true, fulfillment: false };
    }

    await client.query(`
      UPDATE payments
      SET status = 'succeeded', confirmed_at = NOW(), updated_at = NOW()
      WHERE id = $1
    `, [payment.id]);

    await client.query(`
      UPDATE orders
      SET status = 'paid', paid_at = NOW(), updated_at = NOW()
      WHERE id = $1 AND status = 'pending'
    `, [payment.order_id]);

    await client.query(`
      INSERT INTO order_fulfillments
        (order_id, status, idempotency_key)
      VALUES ($1, 'pending', $2)
      ON CONFLICT (order_id) DO NOTHING
    `, [payment.order_id, 'order:' + payment.order_id]);

    await client.query(`
      UPDATE payment_events
      SET status = 'processed', payment_id = $1, processed_at = NOW()
      WHERE id = $2
    `, [payment.id, event.rows[0].id]);

    await client.query('COMMIT');
    return { accepted: true, paid: true, fulfillment: 'queued' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}


// Выдача оплаченного заказа. Вызывается только доверенным обработчиком.
async function fulfillOrder(pool, orderId, onStarsCredit = () => {}) {
  return inTransaction(pool, onStarsCredit, (client, credit) =>
    fulfillWithClient(client, orderId, credit));
}

// Одна транзакция; при откате начисления в памяти тоже отменяются.
async function inTransaction(pool, onStarsCredit, work) {
  const client = await pool.connect();
  const appliedCredits = [];
  const credit = (userId, amount) => {
    onStarsCredit(userId, amount);
    appliedCredits.push([userId, amount]);
  };

  try {
    await client.query('BEGIN');
    const result = await work(client, credit);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    for (const [userId, amount] of appliedCredits) {
      try { onStarsCredit(userId, -amount); } catch {}
    }
    throw error;
  } finally {
    client.release();
  }
}

async function fulfillWithClient(client, orderId, onStarsCredit) {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('veygram_state_sync'))"
    );

    const found = await client.query(`
      SELECT id, user_id, status, items
      FROM orders
      WHERE id = $1
      FOR UPDATE
    `, [orderId]);

    const order = found.rows[0];
    if (!order) throw new Error('Заказ не найден.');
    if (order.status === 'completed') {
      return { completed: true, duplicate: true };
    }
    if (order.status !== 'paid') {
      throw new Error('Заказ ещё не оплачен.');
    }

    const fulfillment = await client.query(`
      SELECT status
      FROM order_fulfillments
      WHERE order_id = $1
      FOR UPDATE
    `, [orderId]);

    if (!fulfillment.rows.length) {
      throw new Error('Задание выдачи не найдено.');
    }
    if (fulfillment.rows[0].status === 'completed') {
      return { completed: true, duplicate: true };
    }

    const items = Array.isArray(order.items) ? order.items : [];
    if (!items.length) throw new Error('В заказе нет товаров.');

    const results = [];

    for (const item of items) {
      const type = String(item.item_type || '');
      const metadata = item.metadata && typeof item.metadata === 'object'
        ? item.metadata : {};
      const quantity = Number(item.quantity);

      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) {
        throw new Error('Некорректное количество товара в заказе.');
      }

      if (type === 'stars') {
        const amount = Number(metadata.stars ?? metadata.amount);

        if (!Number.isSafeInteger(amount) || amount < 1 ||
            amount > 100000000) {
          throw new Error('Для товара Stars не задано корректное количество.');
        }

        const credit = await client.query(`
          INSERT INTO shop_star_credits (user_id, order_id, amount)
          VALUES ($1, $2, $3)
          ON CONFLICT (order_id) DO NOTHING
          RETURNING id
        `, [String(order.user_id), order.id, amount * quantity]);

        if (credit.rowCount) {
          const updated = await client.query(`
            UPDATE veygram_state
            SET data = jsonb_set(
              data,
              ARRAY['users', $1, 'stars'],
              to_jsonb(
                COALESCE(
                  NULLIF(data #>> ARRAY['users', $1, 'stars'], '')::bigint,
                  0
                ) + $2::bigint
              ),
              TRUE
            ),
            updated_at = NOW()
            WHERE id = 1
              AND data #> ARRAY['users', $1] IS NOT NULL
            RETURNING id
          `, [String(order.user_id), amount * quantity]);

          if (!updated.rowCount) {
            throw new Error('Пользователь не найден в состоянии Veygram.');
          }
          await client.query('UPDATE users SET stars=stars+$2, updated_at=NOW() WHERE id=$1',
            [String(order.user_id), amount * quantity]);
          onStarsCredit(String(order.user_id), amount * quantity);
        }

        results.push({ type, amount: amount * quantity });
        continue;
      }

      const assetTypes = new Set([
        'veygram_username',
        'phone_number',
        'profile_decoration'
      ]);

      if (!assetTypes.has(type)) {
        throw new Error('Неизвестный тип товара: ' + type);
      }

      const assetCode = String(
        metadata.username || metadata.number || metadata.decoration ||
        item.code || ''
      ).trim();

      if (!assetCode || assetCode.length > 255) {
        throw new Error('Некорректный код купленного актива.');
      }

      // Номер и имя нельзя выдать, если они чужие или в чужой открытой заявке
      if (type === 'phone_number' || type === 'veygram_username') {
        const reserved = await client.query(
          `SELECT 1 FROM bot_purchase_requests WHERE user_id<>$1 AND status IN ('contact_pending','processing')
             AND lower(ltrim(product_title,'@'))=lower(ltrim($2,'@'))`,
          [String(order.user_id), assetCode]);
        if (reserved.rowCount) throw new Error('Товар зарезервирован заявкой другого пользователя.');
      }
      if (type === 'phone_number') {
        const owner = await client.query('SELECT user_id FROM user_phones WHERE phone=$1 FOR UPDATE', [assetCode]);
        if (owner.rowCount && String(owner.rows[0].user_id) !== String(order.user_id))
          throw new Error('Номер уже принадлежит другому аккаунту Veygram.');
        await client.query(
          "UPDATE bot_products SET quantity_available=0,updated_at=NOW() WHERE product_type='anonymous_number' AND title=$1",
          [assetCode]);
      }

      await client.query(`
        INSERT INTO shop_user_assets
          (user_id, asset_type, asset_code, title, metadata, source_order_id)
        VALUES ($1, $2, $3, $4, $5::jsonb, $6)
        ON CONFLICT (source_order_id, asset_type, asset_code) DO NOTHING
      `, [
        String(order.user_id),
        type,
        assetCode,
        String(item.title || '').slice(0, 255),
        JSON.stringify(metadata),
        order.id
      ]);

      if (type === 'phone_number') {
        await client.query(
          'INSERT INTO user_phones(user_id,phone,is_primary) VALUES($1,$2,FALSE) ON CONFLICT(phone) DO NOTHING',
          [String(order.user_id), assetCode]
        );
      }
      if (type === 'veygram_username') {
        const normalized = assetCode.replace(/^@/, '').toLowerCase();
        const language = /[а-яё]/i.test(normalized) ? 'cyrillic' : 'latin';
        const taken = await client.query('SELECT user_id FROM usernames WHERE normalized_username=$1 AND user_id IS NOT NULL AND user_id<>$2 FOR UPDATE', [normalized, String(order.user_id)]);
        if (taken.rowCount) throw new Error('Имя уже принадлежит другому аккаунту Veygram.');
        await client.query(
          "INSERT INTO usernames(username,normalized_username,user_id,language,source,status,purchased_at) VALUES($1,$2,$3,$4,'veygram_marketplace','owned',NOW()) ON CONFLICT(normalized_username) DO UPDATE SET user_id=EXCLUDED.user_id,language=EXCLUDED.language,source=EXCLUDED.source,status='owned',purchased_at=NOW()",
          [assetCode.replace(/^@/, ''), normalized, String(order.user_id), language]
        );
        await client.query(
          'UPDATE bot_usernames SET owner_user_id=$1,active=FALSE,purchased_at=NOW(),reserved_request_id=NULL WHERE normalized_username=$2',
          [String(order.user_id), normalized]);
      }
      results.push({ type, code: assetCode });
    }

    await client.query(`
      UPDATE order_fulfillments
      SET status = 'completed',
          attempts = attempts + 1,
          result = $2::jsonb,
          completed_at = NOW(),
          updated_at = NOW(),
          error_message = NULL
      WHERE order_id = $1
    `, [order.id, JSON.stringify(results)]);

    await client.query(`
      UPDATE orders
      SET status = 'completed',
          completed_at = NOW(),
          updated_at = NOW()
      WHERE id = $1 AND status = 'paid'
    `, [order.id]);

    return { completed: true, duplicate: false, items: results };
}

module.exports = {
  createOrder,
  listOrders,
  getOrder,
  createPayment,
  attachProviderPaymentId,
  confirmPayment,
  fulfillOrder,
  inTransaction,
  fulfillWithClient
};
