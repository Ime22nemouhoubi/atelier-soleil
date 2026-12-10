// routes/orders.js
const express = require('express');
const db = require('../db');
const { authRequired } = require('../middleware/auth');
const { computeDeliveryFee, courierCost, DELIVERY_PRICES, FREE_DELIVERY_THRESHOLD } = require('../deliveryPricing');

const router = express.Router();

const VALID_STATUSES = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];
const VALID_DELIVERY_TYPES = ['home', 'stopdesk'];

// PUBLIC — expose pricing table to frontend
router.get('/delivery-pricing', (req, res) => {
  res.json({
    prices: DELIVERY_PRICES,
    freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
  });
});

// PUBLIC — submit a new order
router.post('/', (req, res) => {
  const { customer_name, customer_phone, wilaya, address, notes, items, delivery_type } = req.body || {};
  if (!customer_name || !customer_phone || !wilaya || !address) {
    return res.status(400).json({ error: 'Customer name, phone, wilaya and address are required' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Order must contain at least one item' });
  }
  const deliveryType = VALID_DELIVERY_TYPES.includes(delivery_type) ? delivery_type : 'stopdesk';

  // Recompute subtotal server-side from current product prices
  const productStmt = db.prepare('SELECT id, name_fr, price, stock, is_active FROM products WHERE id = ?');
  const variantStmt = db.prepare('SELECT * FROM product_variants WHERE id = ? AND product_id = ?');
  const productHasVariantsStmt = db.prepare('SELECT COUNT(*) AS n FROM product_variants WHERE product_id = ?');

  const validated = [];
  let subtotal = 0;
  for (const it of items) {
    const p = productStmt.get(Number(it.product_id));
    if (!p || !p.is_active) {
      return res.status(400).json({ error: `Product ${it.product_id} unavailable` });
    }
    const qty = Math.max(1, Number(it.quantity || 1));
    const line = { product_id: p.id, name: p.name_fr, price: p.price, quantity: qty };

    // Variant enforcement: if the product has any variants, the client MUST pick one
    const variantCount = productHasVariantsStmt.get(p.id).n;
    if (variantCount > 0) {
      const variantId = it.variant_id ? Number(it.variant_id) : null;
      if (!variantId) {
        return res.status(400).json({ error: `Veuillez choisir une taille et une couleur pour "${p.name_fr}"` });
      }
      const variant = variantStmt.get(variantId, p.id);
      if (!variant) {
        return res.status(400).json({ error: `Variante indisponible pour "${p.name_fr}"` });
      }
      if (variant.stock < qty) {
        return res.status(400).json({
          error: `Stock insuffisant pour "${p.name_fr}" (${variant.size} / ${variant.color_name}) — reste ${variant.stock}`,
        });
      }
      line.variant_id = variant.id;
      line.size = variant.size;
      line.color_name = variant.color_name;
      line.color_hex = variant.color_hex;
    }

    validated.push(line);
    subtotal += p.price * qty;
  }

  // Server-side delivery fee (prevents client tampering)
  const { fee: deliveryFee, available } = computeDeliveryFee(wilaya, deliveryType, subtotal);
  if (!available) {
    return res.status(400).json({ error: `Livraison ${deliveryType === 'home' ? 'à domicile' : 'stop desk'} indisponible pour ${wilaya}` });
  }
  const total = subtotal + deliveryFee;
  const deliveryCost = courierCost(wilaya, deliveryType);

  const insertOrder = db.prepare(
    `INSERT INTO orders (customer_name, customer_phone, wilaya, address, notes,
                         delivery_type, delivery_fee, delivery_cost, subtotal, total)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertItem = db.prepare(
    `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, variant_id, size, color_name, color_hex)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const decrementVariantStock = db.prepare(
    'UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?'
  );

  const tx = db.transaction(() => {
    const result = insertOrder.run(
      customer_name.trim(),
      customer_phone.trim(),
      wilaya.trim(),
      address.trim(),
      (notes || '').trim(),
      deliveryType,
      deliveryFee,
      deliveryCost,
      subtotal,
      total
    );
    const orderId = result.lastInsertRowid;
    for (const v of validated) {
      insertItem.run(
        orderId, v.product_id, v.name, v.price, v.quantity,
        v.variant_id || null, v.size || null, v.color_name || null, v.color_hex || null
      );
      if (v.variant_id) {
        // Atomic decrement — if two orders race for the last item, the second one fails cleanly.
        const r = decrementVariantStock.run(v.quantity, v.variant_id, v.quantity);
        if (r.changes === 0) {
          throw new Error(`Stock épuisé pendant la commande pour "${v.name}"`);
        }
      }
    }
    return orderId;
  });

  let orderId;
  try {
    orderId = tx();
  } catch (err) {
    return res.status(409).json({ error: err.message });
  }
  res.status(201).json({ id: orderId, subtotal, delivery_fee: deliveryFee, total });
});

// ADMIN — list orders with items
router.get('/', authRequired, (req, res) => {
  const { status } = req.query;
  let sql = 'SELECT * FROM orders';
  const params = [];
  if (status && VALID_STATUSES.includes(status)) {
    sql += ' WHERE status = ?';
    params.push(status);
  }
  sql += ' ORDER BY created_at DESC';
  const orders = db.prepare(sql).all(...params);
  const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  const enriched = orders.map((o) => ({ ...o, items: itemStmt.all(o.id) }));
  res.json(enriched);
});

router.get('/:id', authRequired, (req, res) => {
  const id = Number(req.params.id);
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  if (!order) return res.status(404).json({ error: 'Not found' });
  order.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(id);
  res.json(order);
});

router.patch('/:id/status', authRequired, (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  if (!VALID_STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of ${VALID_STATUSES.join(', ')}` });
  }
  const r = db.prepare('UPDATE orders SET status=? WHERE id=?').run(status, id);
  if (r.changes === 0) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

router.delete('/:id', authRequired, (req, res) => {
  const id = Number(req.params.id);
  const r = db.prepare('DELETE FROM orders WHERE id=?').run(id);
  if (r.changes === 0) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

module.exports = router;
