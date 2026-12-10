// routes/stats.js — sales stats for admin dashboard
const express = require('express');
const db = require('../db');
const { authRequired } = require('../middleware/auth');
const { BAG_COST } = require('../costs');
const { courierCost } = require('../deliveryPricing');

const router = express.Router();

router.get('/', authRequired, (req, res) => {
  const totalOrders = db.prepare('SELECT COUNT(*) AS c FROM orders').get().c;
  const pendingOrders = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status='pending'").get().c;
  const deliveredOrders = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status='delivered'").get().c;
  const totalRevenue = db
    .prepare("SELECT COALESCE(SUM(total),0) AS s FROM orders WHERE status='delivered'")
    .get().s;
  const totalProducts = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;

  // Last 7 days revenue (delivered)
  const dailyRevenue = db
    .prepare(
      `SELECT DATE(created_at) AS day, COALESCE(SUM(total), 0) AS revenue, COUNT(*) AS orders
       FROM orders
       WHERE created_at >= DATE('now', '-7 days')
       GROUP BY DATE(created_at)
       ORDER BY day ASC`
    )
    .all();

  // Top 5 products by quantity sold
  const topProducts = db
    .prepare(
      `SELECT product_name, SUM(quantity) AS qty, SUM(unit_price * quantity) AS revenue
       FROM order_items
       GROUP BY product_name
       ORDER BY qty DESC
       LIMIT 5`
    )
    .all();

  // ---------- Net profit (delivered orders only, like revenue) ----------
  // net profit = revenue - (delivery cost + cost value + sponsoring)
  // cost value per unit = fabric_cost + sewing_cost + BAG_COST

  // Delivery cost: what the store pays the courier. Older orders have no
  // stored delivery_cost, so fall back to the current tariff.
  const deliveredOrderRows = db
    .prepare("SELECT wilaya, delivery_type, delivery_cost FROM orders WHERE status='delivered'")
    .all();
  const deliveryCost = deliveredOrderRows.reduce(
    (s, o) => s + (o.delivery_cost != null ? Number(o.delivery_cost) : courierCost(o.wilaya, o.delivery_type)),
    0
  );

  // Product cost: uses each product's current costs.
  const costRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(oi.quantity * (COALESCE(p.fabric_cost, 0) + COALESCE(p.sewing_cost, 0) + ?)), 0) AS cost,
         COALESCE(SUM(CASE WHEN p.id IS NULL OR (COALESCE(p.fabric_cost, 0) = 0 AND COALESCE(p.sewing_cost, 0) = 0)
                           THEN oi.quantity ELSE 0 END), 0) AS missing
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE o.status = 'delivered'`
    )
    .get(BAG_COST);
  const productCost = costRow.cost;
  // Units sold whose product has no fabric/sewing cost set (or was deleted),
  // so the admin knows the profit figure is overstated.
  const unitsMissingCost = costRow.missing;

  const sponsoringCost = db
    .prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM sponsoring_expenses')
    .get().s;

  const netProfit = totalRevenue - (deliveryCost + productCost + sponsoringCost);

  res.json({
    totalOrders,
    pendingOrders,
    deliveredOrders,
    totalRevenue,
    totalProducts,
    deliveryCost,
    productCost,
    sponsoringCost,
    netProfit,
    unitsMissingCost,
    bagCost: BAG_COST,
    dailyRevenue,
    topProducts,
  });
});

module.exports = router;
