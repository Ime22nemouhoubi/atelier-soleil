// routes/sponsoring.js — sponsoring / ad spend entered by the admin.
// The total is subtracted from revenue in the net-profit calculation.
const express = require('express');
const db = require('../db');
const { authRequired } = require('../middleware/auth');

const router = express.Router();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get('/', authRequired, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM sponsoring_expenses ORDER BY spent_on DESC, id DESC')
    .all();
  const total = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  res.json({ expenses: rows, total });
});

router.post('/', authRequired, (req, res) => {
  const { label, amount, spent_on } = req.body || {};
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) {
    return res.status(400).json({ error: 'amount must be a positive number' });
  }
  const date = spent_on && DATE_RE.test(spent_on) ? spent_on : new Date().toISOString().slice(0, 10);
  const result = db
    .prepare('INSERT INTO sponsoring_expenses (label, amount, spent_on) VALUES (?, ?, ?)')
    .run((label || '').trim(), value, date);
  res.status(201).json({ id: result.lastInsertRowid });
});

router.delete('/:id', authRequired, (req, res) => {
  const r = db.prepare('DELETE FROM sponsoring_expenses WHERE id = ?').run(Number(req.params.id));
  if (r.changes === 0) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

module.exports = router;
