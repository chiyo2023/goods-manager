const express = require('express');
const { pool, getAllGoods, queryGoods, getTrashedGoods, softDeleteGoods, restoreGoods, getGoodsById, getGoodsByBarcode, insertGoods, updateGoods, deleteGoods, rowToGoods } = require('../lib/db');
const { unlinkUpload } = require('../lib/uploads');
const { sanitizeGoods, goodsRequiredError } = require('../lib/normalize');
const { GOODS_STATUS } = require('../config');
const router = express.Router();

// 不带任何筛选参数时保持旧行为（全量数组），带参数则走分页（{ items, total }）
router.get('/', async (req, res) => {
  const hasQuery = ['page', 'size', 'q', 'type', 'status', 'tag', 'dateFrom', 'dateTo', 'priceMin', 'priceMax', 'sort']
    .some((k) => req.query[k] !== undefined);
  if (!hasQuery) {
    // 回收站隐藏：直接在 SQL 层过滤，避免全表回内存后再 filter
    const [rows] = await pool.query("SELECT * FROM goods WHERE deleted_at IS NULL ORDER BY created_at DESC");
    return res.json(rows.map(rowToGoods));
  }
  const r = await queryGoods({ ...req.query, excludeDeleted: true });
  return res.json(r);
});

router.post('/', async (req, res) => { const body = req.body || {}; const invalid = goodsRequiredError(body); if (invalid) return res.status(400).json({ error: invalid }); const g = sanitizeGoods(body); if (!g.name) return res.status(400).json({ error: '无法自动生成谷子名称' }); const dup = await getGoodsByBarcode(g.barcode); if (dup) return res.status(409).json({ error: '条码已被其他谷子使用', conflictId: dup.id, conflictName: dup.name }); await insertGoods(g); res.json(g); });
router.put('/:id', async (req, res) => { const old = await getGoodsById(req.params.id); if (!old) return res.status(404).json({ error: '找不到这条谷子' }); const body = { ...old, ...(req.body || {}) }; const invalid = goodsRequiredError(body, { allowEmptyPurchaseDate: !old.purchaseDate }); if (invalid) return res.status(400).json({ error: invalid }); const g = sanitizeGoods(body, old); if (!g.name) return res.status(400).json({ error: '无法自动生成谷子名称' }); const dup = await getGoodsByBarcode(g.barcode, old.id); if (dup) return res.status(409).json({ error: '条码已被其他谷子使用', conflictId: dup.id, conflictName: dup.name }); await updateGoods(g); old.photos.filter((p) => !g.photos.includes(p)).forEach(unlinkUpload); res.json(g); });
// 删除：默认软删除进回收站，query 参数 ?permanent=1 才物理删除并清理图片
router.delete('/:id', async (req, res) => {
  const old = await getGoodsById(req.params.id);
  if (!old) return res.status(404).json({ error: '找不到这条谷子' });
  if (req.query.permanent === '1' || req.query.permanent === 'true') { await deleteGoods(old.id); old.photos.forEach(unlinkUpload); }
  else await softDeleteGoods(old.id);
  res.json({ ok: true });
});

/* ---------- 回收站 ---------- */
router.get('/trash', async (req, res) => res.json(await getTrashedGoods()));
router.post('/trash/:id/restore', async (req, res) => { const old = await getGoodsById(req.params.id); if (!old) return res.status(404).json({ error: '找不到这条谷子' }); await restoreGoods(old.id); res.json({ ok: true }); });
router.delete('/trash/:id', async (req, res) => { const old = await getGoodsById(req.params.id); if (!old || !old.deletedAt) return res.status(404).json({ error: '回收站里没有这条' }); await deleteGoods(old.id); old.photos.forEach(unlinkUpload); res.json({ ok: true }); });
router.delete('/trash', async (req, res) => { const list = await getTrashedGoods(); for (const g of list) { await deleteGoods(g.id); g.photos.forEach(unlinkUpload); } res.json({ ok: true, deleted: list.length }); });

/* ---------- 条码反查：本地历史复用（同条码的历史记录带出字段，省去重复录入） ---------- */
router.get('/lookup', async (req, res) => {
  const barcode = String(req.query.barcode || '').trim();
  if (!barcode) return res.status(400).json({ error: 'barcode 不能为空' });
  const [rows] = await pool.query('SELECT name,type,ip,character_name,series,price,currency FROM goods WHERE barcode=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1', [barcode]);
  if (!rows.length) return res.json({ found: false });
  const r = rows[0];
  res.json({ found: true, fields: { name: r.name, type: r.type, ip: r.ip, character: r.character_name, series: r.series, price: Number(r.price), currency: r.currency } });
});

/* 单条详情（编辑弹窗从条码冲突跳转用） */
router.get('/:id', async (req, res) => { const g = await getGoodsById(req.params.id); if (!g) return res.status(404).json({ error: '找不到这条谷子' }); res.json(g); });

/**
 * 批量修改：body = { ids: string[], patch: { status?, location?, type?, tags? } }
 * 只允许改这几项，避免绕过单条校验；tags 传数组时整体替换。
 * 返回事务后各 id 的最新数据，前端可增量刷新。
 */
router.post('/batch', async (req, res) => {
  const b = req.body || {};
  const ids = Array.isArray(b.ids) ? b.ids.filter((x) => typeof x === 'string' && x) : [];
  if (!ids.length) return res.status(400).json({ error: 'ids 不能为空' });
  const patch = {};
  if (b.patch) {
    if (b.patch.status !== undefined) { if (!GOODS_STATUS.includes(b.patch.status)) return res.status(400).json({ error: '状态无效' }); patch.status = b.patch.status; }
    if (b.patch.location !== undefined) patch.location = String(b.patch.location || '').trim().slice(0, 80);
    if (b.patch.type !== undefined) { const t = String(b.patch.type || '').trim().slice(0, 40); if (!t) return res.status(400).json({ error: '类型不能为空' }); patch.type = t; }
    if (b.patch.tags !== undefined) { if (!Array.isArray(b.patch.tags)) return res.status(400).json({ error: 'tags 必须是数组' }); patch.tags = JSON.stringify(b.patch.tags.map((t) => String(t).trim()).filter(Boolean)); }
  }
  if (!Object.keys(patch).length) return res.status(400).json({ error: '没有可修改的字段' });
  const c = await pool.getConnection();
  try {
    await c.beginTransaction();
    const updated = [];
    for (const id of ids) {
      const [r] = await c.query('UPDATE goods SET ?, updated_at=? WHERE id=?', [patch, new Date().toISOString(), id]);
      if (r.affectedRows) updated.push(id);
    }
    await c.commit();
    res.json({ ok: true, updated });
  } catch (e) { await c.rollback(); throw e; } finally { c.release(); }
});

/**
 * 批量删除：body = { ids: string[] }
 * 事务内逐条删除，同时清理磁盘图片文件。
 */
router.post('/batch-delete', async (req, res) => {
  const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.filter((x) => typeof x === 'string' && x) : [];
  if (!ids.length) return res.status(400).json({ error: 'ids 不能为空' });
  const c = await pool.getConnection();
  const photos = [];
  try {
    await c.beginTransaction();
    for (const id of ids) {
      const [r] = await c.query('SELECT photos FROM goods WHERE id=?', [id]);
      if (r.length) photos.push(...toArray(r[0].photos));
      await c.query('DELETE FROM goods WHERE id=?', [id]);
    }
    await c.commit();
  } catch (e) { await c.rollback(); throw e; } finally { c.release(); }
  photos.forEach(unlinkUpload);
  res.json({ ok: true, deleted: ids.length });
});

function toArray(v) { if (v == null) return []; if (Array.isArray(v)) return v; try { return JSON.parse(v) || []; } catch (_) { return []; } }

module.exports = router;
