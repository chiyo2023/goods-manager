/** 晒柜 2.0：柜子定义的增删改查 + 落位（goods.cabinet_slot） */
const express = require('express');
const { pool, getAllCabinets, getCabinetById, insertCabinet, updateCabinet, deleteCabinet, countUsedSlots } = require('../lib/db');
const router = express.Router();

router.get('/', async (req, res) => res.json(await getAllCabinets()));
router.get('/:id', async (req, res) => { const c = await getCabinetById(req.params.id); if (!c) return res.status(404).json({ error: '找不到这个柜子' }); res.json(c); });
router.post('/', async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 60);
  if (!name) return res.status(400).json({ error: '柜子名称不能为空' });
  const rows = Math.min(12, Math.max(1, parseInt(b.rows, 10) || 3));
  const cols = Math.min(20, Math.max(1, parseInt(b.cols, 10) || 6));
  const layout = Array.isArray(b.layout) ? b.layout : null; // [{name, color}]，长度 = rows*cols
  const photo = String(b.photo || '').trim().slice(0, 500);
  const now = new Date().toISOString();
  const id = (Date.now().toString(36) + require('crypto').randomBytes(3).toString('hex'));
  const cab = { id, name, rows, cols, layout, photo, createdAt: now, updatedAt: now };
  await insertCabinet(cab);
  res.json(cab);
});
router.put('/:id', async (req, res) => {
  const old = await getCabinetById(req.params.id);
  if (!old) return res.status(404).json({ error: '找不到这个柜子' });
  const b = req.body || {};
  const cab = { ...old, ...b, id: old.id, updatedAt: new Date().toISOString() };
  cab.name = String(cab.name || '').trim().slice(0, 60);
  cab.rows = Math.min(12, Math.max(1, parseInt(cab.rows, 10) || 3));
  cab.cols = Math.min(20, Math.max(1, parseInt(cab.cols, 10) || 6));
  cab.photo = String(cab.photo || '').trim().slice(0, 500);
  if (b.layout !== undefined) cab.layout = Array.isArray(b.layout) ? b.layout : null;
  await updateCabinet(cab);
  res.json(cab);
});
router.delete('/:id', async (req, res) => { if (!await getCabinetById(req.params.id)) return res.status(404).json({ error: '找不到这个柜子' }); await deleteCabinet(req.params.id); res.json({ ok: true, usedSlots: await countUsedSlots() }); });

module.exports = router;
