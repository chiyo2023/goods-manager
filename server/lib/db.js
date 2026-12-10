const fs = require('fs');
const mysql = require('mysql2/promise');
const { DB_CONFIG, DB_FILE } = require('../config');

const pool = mysql.createPool({ ...DB_CONFIG, waitForConnections: true, connectionLimit: 10, decimalNumbers: true, charset: 'utf8mb4', maxIdle: 10, idleTimeout: 60000, enableKeepAlive: true, keepAliveInitialDelay: 0 });

const DEFAULT_TYPES = ['吧唧', '立牌', '色纸', '拍立得', '挂件', '玩偶', '手办', '卡类', '服装', '文具', '其他'];
function defaultSettings() {
  return { title: '我的谷仓', theme: 'pink', customColor: null, types: [...DEFAULT_TYPES], customTypes: [], ipLib: [], characterLib: [], onboardingCompleted: false, dashboard: { cards: ['total', 'month', 'value', 'types', 'topIp', 'trend', 'wishlist', 'recent'], wallpaper: '', wallpaperBlur: 0, wallpaperMask: 35, hitokotoCategory: 'random' }, passwordHash: null, passwordSalt: null };
}
// toArray: JSON 列解析。空值/空数组/空串直接返回常量，避免无谓 JSON.parse（热路径）
// toArray 空分支必须返回新数组：调用方（lib CRUD）可能原地 push，
// 共享常量会造成跨列/跨行污染（实测：老库 NULL 列加一个 IP 会写进两个库）。
function toArray(v) {
  if (v == null) return [];
  if (Array.isArray(v)) return v;
  if (v === '[]' || v === '') return [];
  try { return JSON.parse(v) || []; } catch (_) { return []; }
}
const EMPTY_OBJ = {};
function toObject(v) { if (!v) return EMPTY_OBJ; if (typeof v === 'object') return v; try { return JSON.parse(v) || EMPTY_OBJ; } catch (_) { return EMPTY_OBJ; } }
function goodsToRow(g) { return { id: g.id, type: g.type, ip: g.ip, character_name: g.character, series: g.series, name: g.name, purchase_date: g.purchaseDate, price: g.price, quantity: g.quantity, status: g.status, location: g.location, barcode: g.barcode, tags: JSON.stringify(g.tags || []), note: g.note || '', photos: JSON.stringify(g.photos || []), currency: g.currency || 'CNY', sold_price: g.soldPrice == null ? null : g.soldPrice, sold_date: g.soldDate || '', sold_platform: g.soldPlatform || '', expected_date: g.expectedDate || '', deleted_at: g.deletedAt || null, cabinet_slot: g.cabinetSlot == null ? null : g.cabinetSlot, created_at: g.createdAt, updated_at: g.updatedAt }; }
function rowToGoods(r) { return { id: r.id, createdAt: r.created_at, type: r.type, ip: r.ip, character: r.character_name, series: r.series, name: r.name, purchaseDate: r.purchase_date, price: Number(r.price), quantity: r.quantity, status: r.status, location: r.location, barcode: r.barcode, tags: toArray(r.tags), note: r.note || '', photos: toArray(r.photos), currency: r.currency || 'CNY', soldPrice: r.sold_price == null ? null : Number(r.sold_price), soldDate: r.sold_date || '', soldPlatform: r.sold_platform || '', expectedDate: r.expected_date || '', deletedAt: r.deleted_at || null, cabinetSlot: r.cabinet_slot == null ? null : r.cabinet_slot, updatedAt: r.updated_at }; }
function wishToRow(w) { return { id: w.id, name: w.name, type: w.type, ip: w.ip, character_name: w.character, price: w.price, link: w.link, target_price: w.targetPrice == null ? null : w.targetPrice, release_date: w.releaseDate || '', priority: w.priority == null ? 0 : w.priority, note: w.note || '', created_at: w.createdAt }; }
function rowToWish(r) { return { id: r.id, createdAt: r.created_at, name: r.name, type: r.type, ip: r.ip, character: r.character_name, price: Number(r.price), link: r.link, targetPrice: r.target_price == null ? null : Number(r.target_price), releaseDate: r.release_date || '', priority: r.priority == null ? 0 : r.priority, note: r.note || '' }; }
function settingsToRow(s) { return { id: 1, title: s.title, theme: s.theme, custom_color: s.customColor || null, types: JSON.stringify(s.types || DEFAULT_TYPES), custom_types: JSON.stringify(s.customTypes || []), ip_lib: JSON.stringify(s.ipLib || []), character_lib: JSON.stringify(s.characterLib || []), onboarding_completed: s.onboardingCompleted ? 1 : 0, dashboard: JSON.stringify(s.dashboard || {}), password_hash: s.passwordHash ?? null, password_salt: s.passwordSalt ?? null }; }
// rowToSettings: 解析 settings 行。toArray 只对非空才 parse，故先取再判空，避免重复解析
function rowToSettings(r) { const d = defaultSettings(); const typesRaw = toArray(r.types); const customRaw = toArray(r.custom_types); const types = typesRaw.length ? typesRaw : [...DEFAULT_TYPES]; const customTypes = customRaw.length ? customRaw : types.filter((type) => !DEFAULT_TYPES.includes(type)); return { ...d, title: r.title, theme: r.theme, customColor: r.custom_color || null, types, customTypes, ipLib: toArray(r.ip_lib), characterLib: toArray(r.character_lib), onboardingCompleted: Boolean(r.onboarding_completed), dashboard: { ...d.dashboard, ...toObject(r.dashboard) }, passwordHash: r.password_hash, passwordSalt: r.password_salt }; }
const DDL = [
  `CREATE TABLE IF NOT EXISTS goods (id VARCHAR(32) NOT NULL,type VARCHAR(40) NOT NULL DEFAULT '其他',ip VARCHAR(80) NOT NULL DEFAULT '',character_name VARCHAR(80) NOT NULL DEFAULT '',series VARCHAR(120) NOT NULL DEFAULT '',name VARCHAR(120) NOT NULL DEFAULT '',purchase_date VARCHAR(10) NOT NULL DEFAULT '',price DECIMAL(10,2) NOT NULL DEFAULT 0,quantity INT NOT NULL DEFAULT 1,status VARCHAR(8) NOT NULL DEFAULT '在库',location VARCHAR(80) NOT NULL DEFAULT '',barcode VARCHAR(120) NOT NULL DEFAULT '',tags JSON NULL,note TEXT NULL,photos JSON NULL,currency VARCHAR(8) NOT NULL DEFAULT 'CNY',sold_price DECIMAL(10,2) NULL,sold_date VARCHAR(10) NOT NULL DEFAULT '',sold_platform VARCHAR(80) NOT NULL DEFAULT '',expected_date VARCHAR(10) NOT NULL DEFAULT '',deleted_at VARCHAR(30) NULL,cabinet_slot INT NULL,created_at VARCHAR(30) NOT NULL,updated_at VARCHAR(30) NOT NULL,PRIMARY KEY (id),KEY idx_goods_barcode (barcode),KEY idx_goods_status (status),KEY idx_goods_ip (ip),KEY idx_goods_purchase_date (purchase_date),KEY idx_goods_deleted (deleted_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS wishlist (id VARCHAR(32) NOT NULL,name VARCHAR(120) NOT NULL DEFAULT '',type VARCHAR(40) NOT NULL DEFAULT '其他',ip VARCHAR(80) NOT NULL DEFAULT '',character_name VARCHAR(80) NOT NULL DEFAULT '',price DECIMAL(10,2) NOT NULL DEFAULT 0,link VARCHAR(500) NOT NULL DEFAULT '',target_price DECIMAL(10,2) NULL,release_date VARCHAR(10) NOT NULL DEFAULT '',priority TINYINT NOT NULL DEFAULT 0,note TEXT NULL,created_at VARCHAR(30) NOT NULL,PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS settings (id TINYINT NOT NULL,title VARCHAR(30) NOT NULL DEFAULT '我的谷仓',theme VARCHAR(10) NOT NULL DEFAULT 'pink',types JSON NULL,custom_types JSON NULL,onboarding_completed TINYINT(1) NOT NULL DEFAULT 0,dashboard JSON NULL,password_hash VARCHAR(128) NULL,password_salt VARCHAR(32) NULL,PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS cabinets (id VARCHAR(32) NOT NULL,name VARCHAR(60) NOT NULL,\`rows\` INT NOT NULL DEFAULT 3,\`cols\` INT NOT NULL DEFAULT 6,layout JSON NULL,photo VARCHAR(500) NOT NULL DEFAULT '',created_at VARCHAR(30) NOT NULL,updated_at VARCHAR(30) NOT NULL,PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS sessions (token VARCHAR(64) NOT NULL,expires_at BIGINT NOT NULL,PRIMARY KEY (token),KEY idx_sessions_expires (expires_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];
async function ensureDatabase() { const c = await mysql.createConnection({ host: DB_CONFIG.host, port: DB_CONFIG.port, user: DB_CONFIG.user, password: DB_CONFIG.password }); await c.query(`CREATE DATABASE IF NOT EXISTS \`${DB_CONFIG.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`); await c.end(); }
async function getSettings() { const [r] = await pool.query('SELECT * FROM settings WHERE id=1'); return r[0] ? rowToSettings(r[0]) : defaultSettings(); }
async function upsertSettings(s, conn = pool) { await conn.query('INSERT INTO settings SET ? ON DUPLICATE KEY UPDATE title=VALUES(title),theme=VALUES(theme),custom_color=VALUES(custom_color),types=VALUES(types),custom_types=VALUES(custom_types),ip_lib=VALUES(ip_lib),character_lib=VALUES(character_lib),onboarding_completed=VALUES(onboarding_completed),dashboard=VALUES(dashboard),password_hash=VALUES(password_hash),password_salt=VALUES(password_salt)', settingsToRow(s)); }
async function getAllGoods() { const [r] = await pool.query('SELECT * FROM goods ORDER BY created_at DESC'); return r.map(rowToGoods); }
/**
 * 分页 + 服务端筛选。q 匹配名称/角色/IP/系列/条码/备注/标签（LIKE 前后通配）。
 * 排序白名单与前端 SORTS 对齐。返回 { items, total }。
 */
async function queryGoods({ page = 1, size = 20, q = '', type = '', status = '', tag = '', dateFrom = '', dateTo = '', priceMin = null, priceMax = null, sort = 'new', excludeDeleted = false } = {}) {
  const where = [];
  const params = [];
  if (excludeDeleted) where.push('deleted_at IS NULL');
  if (q) { const like = `%${q}%`; where.push('(name LIKE ? OR character_name LIKE ? OR ip LIKE ? OR series LIKE ? OR barcode LIKE ? OR note LIKE ? OR tags LIKE ?)'); params.push(like, like, like, like, like, like, like); }
  if (type) { where.push('type=?'); params.push(type); }
  if (status) { where.push('status=?'); params.push(status); }
  if (tag) { where.push('tags LIKE ?'); params.push(`%"${tag.replace(/"/g, '')}"%`); }
  if (dateFrom) { where.push('purchase_date>=?'); params.push(dateFrom); }
  if (dateTo) { where.push('purchase_date<=?'); params.push(dateTo); }
  if (priceMin != null && Number.isFinite(Number(priceMin))) { where.push('price>=?'); params.push(Number(priceMin)); }
  if (priceMax != null && Number.isFinite(Number(priceMax))) { where.push('price<=?'); params.push(Number(priceMax)); }
  const SORTS = { new: 'created_at DESC', priceDesc: 'price*quantity DESC', priceAsc: 'price*quantity ASC', name: 'name ASC' };
  const orderBy = SORTS[sort] || SORTS.new;
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const p = Math.max(1, parseInt(page, 10) || 1);
  const s = Math.min(100, Math.max(1, parseInt(size, 10) || 20));
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM goods ${whereSql}`, params);
  const [rows] = await pool.query(`SELECT * FROM goods ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`, [...params, s, (p - 1) * s]);
  return { items: rows.map(rowToGoods), total: Number(total) };
}
/** 回收站：列出所有软删除的记录（按删除时间倒序） */
async function getTrashedGoods() { const [r] = await pool.query('SELECT * FROM goods WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC'); return r.map(rowToGoods); }
async function softDeleteGoods(id) { await pool.query("UPDATE goods SET deleted_at=?, updated_at=? WHERE id=? AND deleted_at IS NULL", [new Date().toISOString(), new Date().toISOString(), id]); }
async function restoreGoods(id) { await pool.query('UPDATE goods SET deleted_at=NULL, updated_at=? WHERE id=?', [new Date().toISOString(), id]); }
async function purgeOldTrash(days = 30) { const cutoff = new Date(Date.now() - days * 86400000).toISOString(); const [r] = await pool.query('SELECT id,photos FROM goods WHERE deleted_at IS NOT NULL AND deleted_at<?', [cutoff]); const [d] = await pool.query('DELETE FROM goods WHERE deleted_at IS NOT NULL AND deleted_at<?', [cutoff]); if (d.affectedRows) { const { unlinkUpload } = require('../lib/uploads'); for (const g of r) { let arr = []; if (g.photos) { try { arr = JSON.parse(g.photos) || []; } catch (_) {} } for (const p of arr) unlinkUpload(p); } } return d.affectedRows; }
async function getGoodsById(id) { const [r] = await pool.query('SELECT * FROM goods WHERE id=?', [id]); return r[0] ? rowToGoods(r[0]) : null; }
async function getGoodsByBarcode(barcode, excludeId) { if (!barcode) return null; const [r] = await pool.query('SELECT * FROM goods WHERE barcode=? AND id<>? LIMIT 1', [barcode, excludeId || '']); return r[0] ? rowToGoods(r[0]) : null; }
async function insertGoods(g, conn = pool) { await conn.query('INSERT INTO goods SET ?', goodsToRow(g)); }
async function updateGoods(g, conn = pool) { await conn.query('UPDATE goods SET ? WHERE id=?', [goodsToRow(g), g.id]); }
async function deleteGoods(id, conn = pool) { await conn.query('DELETE FROM goods WHERE id=?', [id]); }
async function getAllWishlist() { const [r] = await pool.query('SELECT * FROM wishlist ORDER BY created_at DESC'); return r.map(rowToWish); }
async function countTypeReferences(type) { const [[goods], [wishlist]] = await Promise.all([pool.query('SELECT COUNT(*) AS count FROM goods WHERE deleted_at IS NULL AND type=?', [type]), pool.query('SELECT COUNT(*) AS count FROM wishlist WHERE type=?', [type])]); return { goods: Number(goods[0].count), wishlist: Number(wishlist[0].count) }; }
async function getWishlistById(id) { const [r] = await pool.query('SELECT * FROM wishlist WHERE id=?', [id]); return r[0] ? rowToWish(r[0]) : null; }
async function insertWish(w, conn = pool) { await conn.query('INSERT INTO wishlist SET ?', wishToRow(w)); }
async function updateWish(w, conn = pool) { await conn.query('UPDATE wishlist SET ? WHERE id=?', [wishToRow(w), w.id]); }
async function deleteWish(id, conn = pool) { await conn.query('DELETE FROM wishlist WHERE id=?', [id]); }

/* ---------- 晒柜 2.0：柜子定义 CRUD（goods.cabinet_slot 记录每件谷子落在第几格） ---------- */
function cabToRow(c) { return { id: c.id, name: c.name, rows: c.rows, cols: c.cols, layout: JSON.stringify(c.layout || null), photo: c.photo || '', created_at: c.createdAt, updated_at: c.updatedAt }; }
function rowToCab(r) { let layout = null; try { layout = r.layout ? JSON.parse(r.layout) : null; } catch (_) { layout = null; } return { id: r.id, name: r.name, rows: r.rows, cols: r.cols, layout, photo: r.photo || '', createdAt: r.created_at, updatedAt: r.updated_at }; }
async function getAllCabinets() { const [r] = await pool.query('SELECT * FROM cabinets ORDER BY created_at DESC'); return r.map(rowToCab); }
async function getCabinetById(id) { const [r] = await pool.query('SELECT * FROM cabinets WHERE id=?', [id]); return r[0] ? rowToCab(r[0]) : null; }
async function insertCabinet(c) { await pool.query('INSERT INTO cabinets (id,name,`rows`,`cols`,layout,photo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)', [c.id, c.name, c.rows, c.cols, JSON.stringify(c.layout || null), c.photo || '', c.createdAt, c.updatedAt]); }
async function updateCabinet(c) { await pool.query('UPDATE cabinets SET name=?,`rows`=?,`cols`=?,layout=?,photo=?,updated_at=? WHERE id=?', [c.name, c.rows, c.cols, JSON.stringify(c.layout || null), c.photo || '', c.updatedAt, c.id]); }
// 删除柜子仅删柜子行，不清 goods.cabinet_slot（goods 无 cabinet_id，无法区分归属；
// 原实现误清会连带清掉所有柜子的落位）。slot 留着：重建柜子后可重新分配，界面有未落位兜底。
async function deleteCabinet(id) { const c = await pool.getConnection(); try { await c.beginTransaction(); await c.query('DELETE FROM cabinets WHERE id=?', [id]); await c.commit(); } catch (e) { await c.rollback(); throw e; } finally { c.release(); } }
async function countUsedSlots() { const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM goods WHERE cabinet_slot IS NOT NULL'); return Number(r.n); }
async function publicSettings() { const s = await getSettings(); delete s.passwordHash; delete s.passwordSalt; return s; }
function mergeSettings(incoming) { const d = defaultSettings(); const next = { ...d, ...(incoming || {}), dashboard: { ...d.dashboard, ...((incoming || {}).dashboard || {}) } }; if (!Array.isArray(next.types) || !next.types.length) next.types = [...DEFAULT_TYPES]; next.customTypes = next.types.filter((type) => !DEFAULT_TYPES.includes(type)); next.onboardingCompleted = Boolean(next.onboardingCompleted); return next; }
async function migrateFromJsonIfNeeded() {
  const [count] = await pool.query('SELECT COUNT(*) c FROM goods'); if (count[0].c > 0 || !fs.existsSync(DB_FILE)) return;
  let old; try { old = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (_) { return; }
  if (!old || typeof old !== 'object') return;
  const goods = Array.isArray(old.goods) ? old.goods : [];
  const wishlist = Array.isArray(old.wishlist) ? old.wishlist : [];
  const conn = await pool.getConnection(); try { await conn.beginTransaction(); for (const g of goods) await insertGoods(g, conn); for (const w of wishlist) await insertWish(w, conn); const migratedSettings = mergeSettings(old.settings); if (!old.settings || typeof old.settings.onboardingCompleted !== 'boolean') migratedSettings.onboardingCompleted = true; await upsertSettings(migratedSettings, conn); await conn.commit(); } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
  fs.renameSync(DB_FILE, `${DB_FILE}.migrated-${Date.now()}.bak`); console.log(`[migrate] 已导入 ${goods.length} 条谷子、${wishlist.length} 条想吃清单`);
}
// 库种子：首次使用（ip_lib 与 character_lib 都为空）时，把 goods/wishlist 里已录入的
// IP / 角色回填进库管理，方便复用。触发条件用「两库都为空」保证幂等：只要任一库非空
// （说明用户已管理过库），就整体跳过，手动删掉的条目重启后不会被塞回来。
const LIB_SEED_LIMIT = 500;
async function seedLibsIfNeeded() {
  try {
    const cur = await getSettings();
    if (cur.dashboard?.seedLibsDone) { console.log('[migrate] IP/角色库种子: 已完成过（标记存在），跳过'); return; }
  } catch (_) { /* 读取失败则继续走正常判断 */ }
  const s = await getSettings();
  if ((s.ipLib && s.ipLib.length) || (s.characterLib && s.characterLib.length)) { console.log('[migrate] IP/角色库种子: 跳过（库已非空，视为用户已管理）'); return; }
  const collect = async (sql) => { const [rows] = await pool.query(sql); return rows.map((r) => String(r.v == null ? '' : r.v).trim()).filter(Boolean); };
  const uniqSorted = (arr) => [...new Set(arr)].sort((a, b) => a.localeCompare(b, 'zh')).slice(0, LIB_SEED_LIMIT);
  const ips = uniqSorted([...await collect("SELECT DISTINCT ip AS v FROM goods WHERE deleted_at IS NULL AND ip <> ''"), ...await collect("SELECT DISTINCT ip AS v FROM wishlist WHERE ip <> ''")]);
  const chars = uniqSorted([...await collect("SELECT DISTINCT character_name AS v FROM goods WHERE deleted_at IS NULL AND character_name <> ''"), ...await collect("SELECT DISTINCT character_name AS v FROM wishlist WHERE character_name <> ''")]);
  if (!ips.length && !chars.length) return;
  await upsertSettings({ ...s, ipLib: ips, characterLib: chars });
    const done = await getSettings();
    done.dashboard = { ...(done.dashboard || {}), seedLibsDone: true };
    await upsertSettings(done);
  console.log(`[migrate] IP 库种子: ${ips.length} 条，角色库种子: ${chars.length} 条`);
}
async function initDB() {
  await ensureDatabase();
  for (const sql of DDL) await pool.query(sql);
  // 老库增量补列（MySQL 8 不支持 ADD COLUMN IF NOT EXISTS，先查 information_schema 再按需补）
  const migrateCols = async (table, wanted) => {
    const [cols] = await pool.query('SELECT COLUMN_NAME AS col FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=?', [DB_CONFIG.database, table]);
    const existing = new Set(cols.map((r) => r.col));
    const missing = wanted.filter(([name]) => !existing.has(name));
    if (missing.length) {
      await pool.query(`ALTER TABLE ${table} ${missing.map(([, sql]) => sql).join(', ')}`);
      console.log(`[migrate] ${table} 补列: ${missing.map(([name]) => name).join(', ')}`);
    }
    return existing;
  };
  // 索引迁移：ADD KEY 前必须先查 information_schema.STATISTICS，否则已存在索引会报 1061
  const migrateIndex = async (table, indexName, sql) => {
    const [rows] = await pool.query('SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND INDEX_NAME=? GROUP BY INDEX_NAME', [DB_CONFIG.database, table, indexName]);
    if (!rows.length) {
      await pool.query(`ALTER TABLE ${table} ${sql}`);
      console.log(`[migrate] ${table} 补索引: ${indexName}`);
    }
  };
  // settings 老库补列 + onboarding 标记 + 自定义主题色
  const settingsCols = await migrateCols('settings', [
    ['types', 'ADD COLUMN types JSON NULL'],
    ['custom_types', 'ADD COLUMN custom_types JSON NULL'],
    ['onboarding_completed', "ADD COLUMN onboarding_completed TINYINT(1) NOT NULL DEFAULT 0"],
    ['custom_color', "ADD COLUMN custom_color VARCHAR(9) NULL"],
    ['ip_lib', 'ADD COLUMN ip_lib JSON NULL'],
    ['character_lib', 'ADD COLUMN character_lib JSON NULL'],
  ]);
  if (!settingsCols.has('onboarding_completed')) {
    const [existingSettings] = await pool.query('SELECT id FROM settings WHERE id=1');
    if (existingSettings.length) await pool.query('UPDATE settings SET onboarding_completed=1 WHERE id=1');
  }
  // goods 新功能列（回血 / 回收站 / 预定到货 / 币种 / 晒柜落位）
  await migrateCols('goods', [
    ['currency', "ADD COLUMN currency VARCHAR(8) NOT NULL DEFAULT 'CNY'"],
    ['sold_price', 'ADD COLUMN sold_price DECIMAL(10,2) NULL'],
    ['sold_date', "ADD COLUMN sold_date VARCHAR(10) NOT NULL DEFAULT ''"],
    ['sold_platform', "ADD COLUMN sold_platform VARCHAR(80) NOT NULL DEFAULT ''"],
    ['expected_date', "ADD COLUMN expected_date VARCHAR(10) NOT NULL DEFAULT ''"],
    ['deleted_at', 'ADD COLUMN deleted_at VARCHAR(30) NULL'],
    ['cabinet_slot', 'ADD COLUMN cabinet_slot INT NULL'],
  ]);
  // idx_goods_deleted 单独走索引迁移（不能混在列迁移里，否则会误判为缺失）
  await migrateIndex('goods', 'idx_goods_deleted', 'ADD KEY idx_goods_deleted (deleted_at)');
  // wishlist 新功能列（目标价 / 发售日 / 优先级）
  await migrateCols('wishlist', [
    ['target_price', 'ADD COLUMN target_price DECIMAL(10,2) NULL'],
    ['release_date', "ADD COLUMN release_date VARCHAR(10) NOT NULL DEFAULT ''"],
    ['priority', 'ADD COLUMN priority TINYINT NOT NULL DEFAULT 0'],
  ]);
  const [existingSettings2] = await pool.query('SELECT id FROM settings WHERE id=1');
  if (!existingSettings2.length) await upsertSettings(defaultSettings());
  await migrateFromJsonIfNeeded();
  // 一次性种子：把已录入的 IP / 角色回填进库管理。种子失败只记日志，不阻断启动。
  try { await seedLibsIfNeeded(); } catch (e) { console.warn('[migrate] IP/角色库种子失败（不影响启动）:', e.message); }
}
module.exports = { pool, initDB, getSettings, upsertSettings, getAllGoods, queryGoods, getTrashedGoods, softDeleteGoods, restoreGoods, purgeOldTrash, getGoodsById, getGoodsByBarcode, insertGoods, updateGoods, deleteGoods, getAllWishlist, getWishlistById, insertWish, updateWish, deleteWish, countTypeReferences, getAllCabinets, getCabinetById, insertCabinet, updateCabinet, deleteCabinet, countUsedSlots, DEFAULT_TYPES, defaultSettings, publicSettings, mergeSettings, goodsToRow, rowToGoods, wishToRow, rowToWish, settingsToRow };
