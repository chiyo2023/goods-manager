/**
 * 一次性维护脚本：把现有谷子/想吃清单中的 IP 与角色合并进 IP 库/角色库。
 *
 * 背景：种子逻辑（initDB.seedLibsIfNeeded）只在两库都为空时触发；
 * 若用户已在某一库手动加过条目，另一库的存量数据不会被填充。
 * 本脚本做「合并」而非「覆盖」：保留库中已有条目，追加谷子/清单里的新值。
 * 执行完写入 dashboard.seedLibsDone 标记，防止重复执行。
 *
 * 用法（NAS 上，项目目录）：
 *   sudo docker compose exec -T goods-manager node scripts/merge-libs.js
 */
const { getAllGoods, getAllWishlist, getSettings, upsertSettings } = require('../server/lib/db');

(async () => {
  const goods = (await getAllGoods()).filter((g) => !g.deletedAt); // 回收站排除
  const wishes = await getAllWishlist();
  const s = await getSettings();

  const collect = (rows, key) => rows
    .map((r) => String(r[key] || '').trim())
    .filter(Boolean);

  // 防御：库中已有条目可能是非字符串（历史 JSON 脏数据）——统一 String 化再排序
  const merge = (existing, ...sources) => {
    const all = [...(existing || []), ...sources]
      .map((x) => (typeof x === 'string' ? x.trim() : String(x ?? '').trim()))
      .filter(Boolean);
    return [...new Set(all)]
      .sort((a, b) => (a.localeCompare ? a.localeCompare(b, 'zh') : a < b ? -1 : 1))
      .slice(0, 500);
  };

  const beforeIp = (s.ipLib || []).length;
  const beforeChar = (s.characterLib || []).length;
  s.ipLib = merge(s.ipLib || [], collect(goods, 'ip'), collect(wishes, 'ip'));
  s.characterLib = merge(s.characterLib || [], collect(goods, 'character'), collect(wishes, 'character'));
  s.dashboard = { ...(s.dashboard || {}), seedLibsDone: true };

  await upsertSettings(s);
  console.log(`[merge-libs] IP 库: ${beforeIp} → ${s.ipLib.length} 条`);
  console.log(`[merge-libs] 角色库: ${beforeChar} → ${s.characterLib.length} 条`);
  console.log('[merge-libs] 已写入 seedLibsDone 标记，重启不会重复执行');
  process.exit(0);
})().catch((e) => { console.error('[merge-libs] 失败:', e.message); process.exit(1); });
