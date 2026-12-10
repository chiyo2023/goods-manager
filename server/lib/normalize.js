/**
 * 数据规范化工具：把外部输入（表单 / Excel）清洗成可安全落库的结构。
 */
const crypto = require('crypto');
const { GOODS_STATUS } = require('../config');

function genId(prefix) {
  return prefix + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

/** 兼容 Date 对象与 `2024-05-01` / `2024/5/1` / `2024年5月1日` 等写法，统一成 YYYY-MM-DD */
function normDate(v) {
  if (!v) return '';
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  const m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  const d = new Date(s);
  return isNaN(d) ? '' : d.toISOString().slice(0, 10);
}

function normNum(v, def = 0) {
  const n = Number(v);
  return isFinite(n) && n >= 0 ? n : def;
}

function normTags(v) {
  if (Array.isArray(v)) return v.map((t) => String(t).trim()).filter(Boolean);
  return String(v || '').split(/[,，、/|]+/).map((t) => t.trim()).filter(Boolean);
}

/** 只保留站内上传路径与 http(s) 外链，最多 12 张 */
function normPhotos(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/[\s,，]+/);
  return arr.map((s) => String(s).trim())
    .filter((s) => /^\/uploads\//.test(s) || /^https?:\/\//.test(s))
    .slice(0, 12);
}

function sanitizeGoods(body, existing) {
  const g = existing ? { ...existing } : {
    id: genId('g'),
    createdAt: new Date().toISOString(),
  };
  g.type = String(body.type || '').trim().slice(0, 40) || '其他';
  g.ip = String(body.ip || '').trim().slice(0, 80);
  g.character = String(body.character || '').trim().slice(0, 80);
  g.series = String(body.series || '').trim().slice(0, 120);
  g.name = String(body.name || '').trim().slice(0, 120)
    || [g.character, g.series, g.type].filter(Boolean).join('-').slice(0, 120);
  g.purchaseDate = normDate(body.purchaseDate);
  g.price = normNum(body.price, 0);
  const q = parseInt(body.quantity, 10);
  g.quantity = isFinite(q) && q > 0 ? q : 1;
  g.status = GOODS_STATUS.includes(body.status) ? body.status : '在库';
  g.location = String(body.location || '').trim().slice(0, 80);
  g.barcode = String(body.barcode || '').trim().slice(0, 120);
  g.tags = normTags(body.tags);
  g.note = String(body.note || '').trim().slice(0, 2000);
  g.photos = normPhotos(body.photos);
  // 新增：币种 / 已出售价 / 预定到货 / 柜子落位（body 未传时保留 existing 值）
  if (body.currency !== undefined) g.currency = String(body.currency || 'CNY').trim().slice(0, 8) || 'CNY';
  else if (!g.currency) g.currency = 'CNY';
  g.soldPrice = body.soldPrice === '' || body.soldPrice === null || body.soldPrice === undefined ? null : normNum(body.soldPrice, 0);
  g.soldDate = normDate(body.soldDate);
  g.soldPlatform = String(body.soldPlatform || '').trim().slice(0, 80);
  g.expectedDate = normDate(body.expectedDate);
  if (body.cabinetSlot === null) g.cabinetSlot = null;
  else if (body.cabinetSlot !== undefined) { const cs = Number(body.cabinetSlot); g.cabinetSlot = Number.isInteger(cs) && cs >= 0 ? cs : null; }
  else if (g.cabinetSlot === undefined) g.cabinetSlot = null;
  // deletedAt 由回收站路由单独管理，sanitize 不碰
  g.updatedAt = new Date().toISOString();
  return g;
}

function sanitizeWish(body, existing) {
  const w = existing ? { ...existing } : { id: genId('w'), createdAt: new Date().toISOString() };
  w.name = String(body.name || '').trim().slice(0, 120);
  w.type = String(body.type || '').trim().slice(0, 40) || '其他';
  w.ip = String(body.ip || '').trim().slice(0, 80);
  w.character = String(body.character || '').trim().slice(0, 80);
  w.price = normNum(body.price, 0);
  w.link = String(body.link || '').trim().slice(0, 500);
  w.targetPrice = body.targetPrice === '' || body.targetPrice === null || body.targetPrice === undefined ? (w.targetPrice ?? null) : normNum(body.targetPrice, 0);
  w.releaseDate = normDate(body.releaseDate || w.releaseDate);
  const p = parseInt(body.priority, 10);
  w.priority = Number.isFinite(p) && p >= 0 && p <= 5 ? p : (w.priority || 0);
  w.note = String(body.note || '').trim().slice(0, 2000);
  return w;
}

/** 表单/接口校验：这几项是谷子记录的必填项 */
function goodsRequiredError(body, { allowEmptyPurchaseDate = false } = {}) {
  if (!String(body.type || '').trim() || !String(body.ip || '').trim()
    || !String(body.character || '').trim()
    || (!allowEmptyPurchaseDate && !normDate(body.purchaseDate))) {
    return '谷子类型、IP、角色和购买日期均不能为空';
  }
  return '';
}

module.exports = {
  genId,
  normDate,
  normNum,
  normTags,
  normPhotos,
  sanitizeGoods,
  sanitizeWish,
  goodsRequiredError,
};
