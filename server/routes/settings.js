const express = require('express');
const { getSettings, upsertSettings, publicSettings, mergeSettings, getAllGoods, getAllWishlist, pool, goodsToRow, wishToRow, settingsToRow, countTypeReferences, DEFAULT_TYPES } = require('../lib/db');
const { verifyPassword, setPassword, clearPassword, invalidateSettingsCache } = require('../lib/auth');
const { runBackup, getPlan } = require('../lib/backup');
const router = express.Router();
const THEMES = new Set(['pink', 'blue', 'mint', 'sakura', 'midnight', 'dark', 'custom']);
const CARDS = new Set(['total', 'month', 'value', 'types', 'topIp', 'trend', 'wishlist', 'recent']);
const CATEGORIES = new Set(['b', 'a', 'c', 'random']);
/** 合法 hex 颜色：#rgb / #rrggbb（自定义主题色用） */
const HEX_RE = /^#[0-9a-fA-F]{3}$|^#[0-9a-fA-F]{6}$/;
/** 设置写互斥：getSettings→改→upsert 是读改写，并发写会互相覆盖（丢更新）。
 *  用模块级 promise 链串行化所有设置写路由；某次失败不影响后续排队。 */
let settingsWriteLock = Promise.resolve();
function withSettingsLock(fn) {
  const run = settingsWriteLock.then(fn);
  settingsWriteLock = run.catch(() => {});
  return run;
}

function normalizeTypes(value) {
  if (!Array.isArray(value)) return null;
  const types = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const type = item.trim();
    if (!type || types.includes(type)) continue;
    if (type.length > 40) return null;
    types.push(type);
  }
  return types.length && types.length <= 100 ? types : null;
}

router.get('/settings', async (req, res) => res.json(await publicSettings()));
/** 备份计划读写（backupPlan 存于 settings.dashboard JSON 内，随设置接口一并持久化） */
router.get('/settings/backup-plan', async (req, res) => res.json(await getPlan()));
router.put('/settings/backup-plan', async (req, res) => {
  await withSettingsLock(async () => {
    const b = req.body || {};
    const plan = {
      enabled: b.enabled !== false,
      freq: ['daily', 'every3', 'weekly'].includes(b.freq) ? b.freq : 'daily',
      hour: Number.isInteger(b.hour) && b.hour >= 0 && b.hour <= 23 ? b.hour : 3,
      // 保留天数：1-365，非法时回退当前值或环境变量默认
      retentionDays: Number.isInteger(b.retentionDays) && b.retentionDays >= 1 && b.retentionDays <= 365
        ? b.retentionDays
        : (await getPlan()).retentionDays,
    };
    const s = await getSettings();
    s.dashboard = { ...(s.dashboard || {}), backupPlan: plan };
    await upsertSettings(s);
    invalidateSettingsCache();
    res.json(plan);
  });
});
/** 手动立即备份（与自动备份同一逻辑，文件同名覆盖当日） */
router.post('/settings/backup-now', async (req, res) => {
  try { const file = await runBackup(); res.json({ ok: true, file: file.split('/').pop().split('\\').pop() }); }
  catch (e) { res.status(500).json({ error: `备份失败：${e.message}` }); }
});
router.put('/settings', async (req, res) => {
  await withSettingsLock(async () => {
    const s = await getSettings();
    const b = req.body || {};
    if (b.title !== undefined && (typeof b.title !== 'string' || !b.title.trim() || b.title.trim().length > 30)) return res.status(400).json({ error: '标题必须是 1-30 个字符' });
    if (b.theme !== undefined && (typeof b.theme !== 'string' || !THEMES.has(b.theme))) return res.status(400).json({ error: '主题不受支持' });
    // 自定义主题色：仅 theme=custom 时生效，必须是合法 hex
    if (b.customColor !== undefined) {
      if (typeof b.customColor !== 'string' || (b.customColor !== '' && !HEX_RE.test(b.customColor))) return res.status(400).json({ error: '自定义颜色必须是 #RGB 或 #RRGGBB 格式' });
    }
    if (b.types !== undefined) {
      const types = normalizeTypes(b.types);
      if (!types) return res.status(400).json({ error: '类型必须是 1-100 个不重复的字符串，每项不超过 40 个字符' });
      s.types = types;
      s.customTypes = types.filter((type) => !DEFAULT_TYPES.includes(type));
    }
    if (b.customTypes !== undefined) {
      const customTypes = normalizeTypes(b.customTypes);
      if (!customTypes) return res.status(400).json({ error: 'customTypes 必须是 1-100 个不重复的字符串，每项不超过 40 个字符' });
      s.customTypes = customTypes;
      s.types = [...new Set([...s.types.filter((type) => DEFAULT_TYPES.includes(type)), ...customTypes])];
    }
    if (b.onboardingCompleted !== undefined && typeof b.onboardingCompleted !== 'boolean') return res.status(400).json({ error: 'onboardingCompleted 必须是布尔值' });
    if (typeof b.title === 'string') s.title = b.title.trim();
    if (typeof b.theme === 'string') s.theme = b.theme;
    if (b.customColor !== undefined) s.customColor = b.customColor || null;
    if (typeof b.onboardingCompleted === 'boolean') s.onboardingCompleted = b.onboardingCompleted;
    const bd = b.dashboard;
    if (bd !== undefined && (!bd || typeof bd !== 'object' || Array.isArray(bd))) return res.status(400).json({ error: 'dashboard 必须是对象' });
    if (bd) {
      if (bd.cards !== undefined && (!Array.isArray(bd.cards) || !bd.cards.length || bd.cards.some((c) => typeof c !== 'string' || !CARDS.has(c)))) return res.status(400).json({ error: 'dashboard.cards 包含无效卡片' });
      if (bd.wallpaper !== undefined && (typeof bd.wallpaper !== 'string' || bd.wallpaper.length > 500)) return res.status(400).json({ error: '壁纸地址无效' });
      for (const key of ['wallpaperBlur', 'wallpaperMask']) if (bd[key] !== undefined && (bd[key] === '' || !Number.isFinite(Number(bd[key])))) return res.status(400).json({ error: `${key} 必须是数字` });
      if (bd.hitokotoCategory !== undefined) {
      const cats = Array.isArray(bd.hitokotoCategory) ? bd.hitokotoCategory : [bd.hitokotoCategory];
      if (!cats.length || cats.some((c) => !CATEGORIES.has(c))) return res.status(400).json({ error: '一言分类无效' });
    }
      if (bd.cards) s.dashboard.cards = [...new Set(bd.cards)];
      if (bd.wallpaper !== undefined) s.dashboard.wallpaper = bd.wallpaper;
      if (bd.wallpaperBlur !== undefined) s.dashboard.wallpaperBlur = Math.min(30, Math.max(0, Number(bd.wallpaperBlur)));
      if (bd.wallpaperMask !== undefined) s.dashboard.wallpaperMask = Math.min(90, Math.max(0, Number(bd.wallpaperMask)));
      if (bd.hitokotoCategory !== undefined) s.dashboard.hitokotoCategory = Array.isArray(bd.hitokotoCategory) ? [...new Set(bd.hitokotoCategory)] : bd.hitokotoCategory;
    }
    await upsertSettings(s);
    invalidateSettingsCache();
    res.json(await publicSettings());
  });
});
router.post('/settings/types', async (req, res) => {
  await withSettingsLock(async () => {
    const type = typeof (req.body || {}).type === 'string' ? req.body.type.trim() : '';
    if (!type || type.length > 40) return res.status(400).json({ error: '类型名称必须是 1-40 个字符' });
    const s = await getSettings();
    if (s.types.includes(type)) return res.status(409).json({ error: '类型已存在' });
    if (s.types.length >= 100) return res.status(400).json({ error: '类型数量不能超过 100 个' });
    s.types.push(type);
    s.customTypes = s.types.filter((item) => !DEFAULT_TYPES.includes(item));
    await upsertSettings(s);
    invalidateSettingsCache();
    res.status(201).json(await publicSettings());
  });
});
router.delete('/settings/types/:type', async (req, res) => {
  await withSettingsLock(async () => {
    const type = String(req.params.type || '').trim();
    const s = await getSettings();
    if (!s.types.includes(type)) return res.status(404).json({ error: '找不到该类型' });
    const references = await countTypeReferences(type);
    if (references.goods || references.wishlist) return res.status(409).json({ error: `类型“${type}”仍被引用，无法删除（谷子 ${references.goods} 条，想吃清单 ${references.wishlist} 条）`, references });
    s.types = s.types.filter((item) => item !== type);
    s.customTypes = s.types.filter((item) => !DEFAULT_TYPES.includes(item));
    await upsertSettings(s);
    invalidateSettingsCache();
    res.json(await publicSettings());
  });
});

/* ---------- IP 库 / 角色库（kind: 'ip' | 'character'）----------
   与谷子类型同构：settings 表 JSON 列存储，添加/删除 + 引用校验。
   谷子表对应字段：goods.ip / goods.character_name。 */
const LIB_FIELDS = { ip: 'ipLib', character: 'characterLib' };
const LIB_USAGE = { ip: 'ip', character: 'character_name' };

async function countLibReferences(kind, value) {
  const col = LIB_USAGE[kind];
  const [[goods], [wishlist]] = await Promise.all([
    pool.query(`SELECT COUNT(*) AS count FROM goods WHERE deleted_at IS NULL AND ${col}=?`, [value]),
    pool.query(`SELECT COUNT(*) AS count FROM wishlist WHERE ${col}=?`, [value]),
  ]);
  return { goods: Number(goods[0].count), wishlist: Number(wishlist[0].count) };
}

router.post('/settings/lib/:kind', async (req, res) => {
  await withSettingsLock(async () => {
    const kind = req.params.kind;
    if (!LIB_FIELDS[kind]) return res.status(400).json({ error: 'kind 必须是 ip 或 character' });
    const value = typeof (req.body || {}).value === 'string' ? req.body.value.trim() : '';
    if (!value || value.length > 80) return res.status(400).json({ error: '名称必须是 1-80 个字符' });
    const s = await getSettings();
    const lib = s[LIB_FIELDS[kind]];
    if (lib.includes(value)) return res.status(409).json({ error: '已存在' });
    if (lib.length >= 500) return res.status(400).json({ error: '数量不能超过 500 个' });
    lib = [...lib, value]; s[LIB_FIELDS[kind]] = lib;
    await upsertSettings(s);
    invalidateSettingsCache();
    res.status(201).json(await publicSettings());
  });
});
router.delete('/settings/lib/:kind/:value', async (req, res) => {
  await withSettingsLock(async () => {
    const kind = req.params.kind;
    if (!LIB_FIELDS[kind]) return res.status(400).json({ error: 'kind 必须是 ip 或 character' });
    const value = String(req.params.value || '').trim();
    const s = await getSettings();
    const lib = s[LIB_FIELDS[kind]];
    if (!lib.includes(value)) return res.status(404).json({ error: '找不到该条目' });
    const refs = await countLibReferences(kind, value);
    if (refs.goods || refs.wishlist) return res.status(409).json({ error: `“${value}”仍被引用，无法删除（谷子 ${refs.goods} 条，想吃清单 ${refs.wishlist} 条）`, references: refs });
    s[LIB_FIELDS[kind]] = lib.filter((item) => item !== value);
    await upsertSettings(s);
    invalidateSettingsCache();
    res.json(await publicSettings());
  });
});
router.post('/password', async (req, res) => { await withSettingsLock(async () => { const s = await getSettings(); const { current, next } = req.body || {}; if (s.passwordHash && !await verifyPassword(String(current || ''))) return res.status(403).json({ error: '当前密码不正确' }); const n = String(next || ''); if (n) { if (n.length < 4) return res.status(400).json({ error: '密码至少 4 位' }); await setPassword(n); } else await clearPassword(); const after = await getSettings(); res.json({ ok: true, authRequired: !!after.passwordHash }); }); });
router.get('/backup', async (req, res) => { const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, ''); res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`谷仓数据备份_${stamp}.json`)}`); const backupSettings = await getSettings(); delete backupSettings.passwordHash; delete backupSettings.passwordSalt; res.send(JSON.stringify({ goods: await getAllGoods(), wishlist: await getAllWishlist(), settings: backupSettings }, null, 2)); });
router.post('/restore', async (req, res) => { await withSettingsLock(async () => { const b = req.body || {}; if (!Array.isArray(b.goods) || !Array.isArray(b.wishlist)) return res.status(400).json({ error: '备份文件格式不对（缺少 goods/wishlist 数组）' }); const c = await pool.getConnection(); try { await c.beginTransaction(); await c.query('DELETE FROM goods'); await c.query('DELETE FROM wishlist'); for (const g of b.goods) await c.query('INSERT INTO goods SET ?', goodsToRow(g)); for (const w of b.wishlist) await c.query('INSERT INTO wishlist SET ?', wishToRow(w)); if (b.settings) { const settings = mergeSettings(b.settings); if (!b.settings.passwordHash) { const cur = await getSettings(); settings.passwordHash = cur.passwordHash; settings.passwordSalt = cur.passwordSalt; } await c.query('INSERT INTO settings SET ? ON DUPLICATE KEY UPDATE title=VALUES(title),theme=VALUES(theme),custom_color=VALUES(custom_color),types=VALUES(types),custom_types=VALUES(custom_types),ip_lib=VALUES(ip_lib),character_lib=VALUES(character_lib),onboarding_completed=VALUES(onboarding_completed),dashboard=VALUES(dashboard),password_hash=VALUES(password_hash),password_salt=VALUES(password_salt)', settingsToRow(settings)); } await c.commit(); } catch (e) { await c.rollback(); throw e; } finally { c.release(); invalidateSettingsCache(); } res.json({ ok: true, settings: await publicSettings() }); }); });
module.exports = router;
