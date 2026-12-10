/**
 * 看板统计：在库数量、价值、近 12 个月趋势、类型 / IP / 角色分布、最近入手、回血、在途预定。
 * 全部聚合下推到 SQL（用已有索引 idx_goods_status / idx_goods_ip / idx_goods_purchase_date），
 * 不再整表拉回内存过滤。各聚合查询无依赖关系，用 Promise.all 并行下发，省往返。
 */
const { pool, getAllWishlist } = require('./db');

/** 本地 YYYY-MM（补零）。原实现用 UTC toISOString，月初月末会算错月份 */
const localYM = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

async function computeStats() {
  const wishlist = await getAllWishlist();
  const now = new Date();
  const thisMonthPrefix = `${localYM(now)}%`;
  // 近 12 个月起点
  const first = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const trendFrom = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}-01`;
  const trendTo = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  // 9 条聚合互相独立，并行下发；连接池上限 10，留 1 个余量
  // pool.query 返回 [rows, fields]；Promise.all 后统一 .map(r => r[0]) 解出 rows。
  // 注意：单行聚合的 rows 是 [rowObj]（长度 1 的数组），下面用 rows[0] 取行对象；
  // 多行查询的 rows 直接就是行数组。
  const [ownedRows, monthRows, statusRows, soldRows, preorderRows, trendRows, byTypeRows, byIpRows, byCharRows, recentRows] = await Promise.all([
    // 在库总量 + 总价值
    pool.query(`SELECT COUNT(*) AS kinds, COALESCE(SUM(quantity),0) AS qty, COALESCE(SUM(price*quantity),0) AS value FROM goods WHERE status<>'已出' AND deleted_at IS NULL`),
    // 本月
    pool.query(`SELECT COALESCE(SUM(quantity),0) AS qty, COALESCE(SUM(price*quantity),0) AS amount FROM goods WHERE status<>'已出' AND deleted_at IS NULL AND purchase_date LIKE ?`, [thisMonthPrefix]),
    // 状态分布（预定/已出数量）
    pool.query(`SELECT COALESCE(SUM(CASE WHEN status='预定' THEN quantity END),0) AS preorder, COALESCE(SUM(CASE WHEN status='已出' THEN quantity END),0) AS sold FROM goods WHERE deleted_at IS NULL`),
    // 回血
    pool.query(`SELECT COALESCE(SUM(sold_price*quantity),0) AS recovered, COALESCE(SUM(price*quantity),0) AS cost FROM goods WHERE status='已出' AND deleted_at IS NULL`),
    // 在途预定 12 条
    pool.query(`SELECT id,name,character_name,ip,type,price,quantity,expected_date,purchase_date,photos FROM goods WHERE status='预定' AND deleted_at IS NULL ORDER BY expected_date ASC LIMIT 12`),
    // 12 个月趋势
    pool.query(`SELECT LEFT(purchase_date,7) AS month, SUM(quantity) AS count, SUM(price*quantity) AS amount FROM goods WHERE deleted_at IS NULL AND purchase_date>=? AND purchase_date<=? GROUP BY LEFT(purchase_date,7)`, [trendFrom, trendTo]),
    // 类型分布（GROUP BY 必须用原始表达式，不能用别名——MySQL 8 only_full_group_by 模式要求）
    pool.query(`SELECT COALESCE(NULLIF(TRIM(type),''),'未填写') AS name, SUM(quantity) AS value FROM goods WHERE status<>'已出' AND deleted_at IS NULL GROUP BY COALESCE(NULLIF(TRIM(type),''),'未填写') ORDER BY value DESC`),
    // IP TOP10
    pool.query(`SELECT COALESCE(NULLIF(TRIM(ip),''),'未填写') AS name, SUM(quantity) AS value FROM goods WHERE status<>'已出' AND deleted_at IS NULL GROUP BY COALESCE(NULLIF(TRIM(ip),''),'未填写') ORDER BY value DESC LIMIT 10`),
    // 角色 TOP10
    pool.query(`SELECT COALESCE(NULLIF(TRIM(character_name),''),'未填写') AS name, SUM(quantity) AS value FROM goods WHERE status<>'已出' AND deleted_at IS NULL GROUP BY COALESCE(NULLIF(TRIM(character_name),''),'未填写') ORDER BY value DESC LIMIT 10`),
    // 最近入手 8 条
    pool.query(`SELECT id,name,type,character_name,ip,series,status,photos FROM goods WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 8`),
  ]).then((rs) => rs.map((r) => r[0]));

  // 单行聚合：rows 是长度 1 的数组，取 [0] 得到行对象（带默认值兜底空库）
  const ownedAgg = ownedRows[0] || { kinds: 0, qty: 0, value: 0 };
  const monthAgg = monthRows[0] || { qty: 0, amount: 0 };
  const statusAgg = statusRows[0] || { preorder: 0, sold: 0 };
  const soldAgg = soldRows[0] || { recovered: 0, cost: 0 };

  const trendMap = new Map(trendRows.map((r) => [r.month, { count: Number(r.count), amount: Math.round(Number(r.amount) * 100) / 100 }]));
  const trend = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const t = trendMap.get(key) || { count: 0, amount: 0 };
    trend.push({ month: key, count: t.count, amount: t.amount });
  }

  const recovered = Math.round(Number(soldAgg.recovered) * 100) / 100;
  const cost = Math.round(Number(soldAgg.cost) * 100) / 100;

  return {
    totalOwned: Number(ownedAgg.qty),
    totalKinds: Number(ownedAgg.kinds),
    totalValue: Math.round(Number(ownedAgg.value) * 100) / 100,
    monthCount: Number(monthAgg.qty),
    monthAmount: Math.round(Number(monthAgg.amount) * 100) / 100,
    preorderCount: Number(statusAgg.preorder),
    soldCount: Number(statusAgg.sold),
    wishlistCount: wishlist.length,
    recovered,
    recoveredRate: cost > 0 ? Math.round((recovered / cost) * 1000) / 10 : 0,
    preorderInTransit: preorderRows.map((r) => ({ id: r.id, name: r.name, character: r.character_name, ip: r.ip, type: r.type, price: Number(r.price), quantity: r.quantity, expectedDate: r.expected_date || '', purchaseDate: r.purchase_date, photo: firstPhoto(r.photos) })),
    trend,
    byType: byTypeRows.map((r) => ({ name: r.name, value: Number(r.value) || 0 })),
    byIp: byIpRows.map((r) => ({ name: r.name, value: Number(r.value) || 0 })),
    byCharacter: byCharRows.map((r) => ({ name: r.name, value: Number(r.value) || 0 })),
    recent: recentRows.map((r) => ({ id: r.id, name: r.name, type: r.type, character: r.character_name, ip: r.ip, series: r.series, photo: firstPhoto(r.photos), status: r.status })),
  };
}

/** 取 photos JSON 字段首图；mysql2 对 JSON 列返回对象/字符串视配置而定，统一兜底 */
function firstPhoto(p) {
  if (!p) return '';
  if (Array.isArray(p)) return p[0] || '';
  if (typeof p === 'string') { try { const a = JSON.parse(p); return Array.isArray(a) ? a[0] || '' : ''; } catch (_) { return ''; } }
  return '';
}

module.exports = { computeStats };
