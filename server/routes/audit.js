/**
 * 数据体检：扫描重复候选、缺价格、缺日期、缺图、重复条码等常见录入问题。
 * 只读端点，修复动作复用现有 goods 路由（PUT/DELETE），不在本文件内做写操作。
 */
const express = require('express');
const { pool } = require('../lib/db');
const router = express.Router();

function toArray(v) { if (!v) return []; if (Array.isArray(v)) return v; try { return JSON.parse(v) || []; } catch (_) { return []; } }

/** 标签候选列表（含使用次数），给筛选器与录入时的建议用 */
router.get('/tags', async (req, res) => {
  const [rows] = await pool.query("SELECT tags FROM goods WHERE deleted_at IS NULL AND tags IS NOT NULL AND tags<>'[]'");
  const count = new Map();
  for (const r of rows) for (const t of toArray(r.tags)) count.set(t, (count.get(t) || 0) + 1);
  res.json([...count.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value));
});

router.get('/', async (req, res) => {
  const [rows] = await pool.query('SELECT id,name,type,ip,character_name,series,price,quantity,status,barcode,purchase_date,photos,note FROM goods WHERE deleted_at IS NULL');

  // 重复候选：同名 + 同角色 + 同类型 视为疑似重复（数量不同的多件套装不算）
  const seen = new Map();
  const duplicates = [];
  for (const r of rows) {
    const key = [r.name, r.character_name, r.type].join(' ');
    if (!seen.has(key)) seen.set(key, []);
    seen.get(key).push(r);
  }
  for (const group of seen.values()) {
    if (group.length > 1) {
      duplicates.push({ reason: '同名同角色同类型', items: group.map(rowLite) });
    }
  }

  const issues = [];
  for (const r of rows) {
    if (!r.purchase_date) issues.push({ ...rowLite(r), problem: '缺少入手日期' });
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(r.purchase_date)) issues.push({ ...rowLite(r), problem: '日期格式异常' });
    if (!(Number(r.price) > 0)) issues.push({ ...rowLite(r), problem: '缺少价格' });
    if (!toArray(r.photos).length) issues.push({ ...rowLite(r), problem: '没有图片' });
  }

  // 重复条码（业务上唯一，直接查出来）
  const [barcodeDups] = await pool.query("SELECT barcode, COUNT(*) AS c FROM goods WHERE deleted_at IS NULL AND barcode<>'' GROUP BY barcode HAVING c>1");
  for (const b of barcodeDups) {
    const [items] = await pool.query('SELECT id,name,type,ip,character_name,series,price,quantity,status,barcode,purchase_date FROM goods WHERE deleted_at IS NULL AND barcode=?', [b.barcode]);
    duplicates.push({ reason: '条码 ' + b.barcode + ' 重复', items: items.map(rowLite) });
  }

  res.json({
    total: rows.length,
    duplicateGroups: duplicates,
    issueCount: issues.length,
    issues: issues.slice(0, 200),
  });
});

function rowLite(r) {
  return {
    id: r.id, name: r.name, type: r.type, ip: r.ip, character: r.character_name,
    series: r.series, price: Number(r.price), quantity: r.quantity, status: r.status,
    barcode: r.barcode || '', purchaseDate: r.purchase_date || '',
  };
}

module.exports = router;
