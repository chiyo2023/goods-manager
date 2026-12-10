/**
 * 定时任务：按用户配置的频率/时间点自动备份 + 回收站清理。
 * 备份文件仍是 JSON（谷子+想吃+设置），恢复走 /api/settings/restore 自动写回 MySQL。
 * 备份计划存于 settings 表：backupPlan = { enabled, freq: 'daily'|'every3'|'weekly', hour: 0-23 }
 */
const fs = require('fs');
const path = require('path');
const { DATA_DIR, BACKUP_ENABLED, BACKUP_RETENTION_DAYS } = require('../config');
const { getAllGoods, getAllWishlist, getSettings, purgeOldTrash } = require('./db');
const { notify } = require('./notify');

const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const FREQ_DAYS = { daily: 1, every3: 3, weekly: 7 };

/** 本地日期 YYYY-MM-DD（此前用 UTC toISOString，与 getHours 的本地时区判断不一致） */
function localDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function stamp() { return localDateStr(new Date()); }

function defaultPlan() { return { enabled: true, freq: 'daily', hour: 3, retentionDays: BACKUP_RETENTION_DAYS }; }

/** 读取备份计划（settings.dashboard.backupPlan；retentionDays 不在 DB 时回退环境变量） */
async function getPlan() {
  try {
    const s = await getSettings();
    const p = s.dashboard?.backupPlan;
    if (p && typeof p === 'object') {
      return {
        enabled: p.enabled !== false,
        freq: FREQ_DAYS[p.freq] ? p.freq : 'daily',
        hour: Number.isInteger(p.hour) && p.hour >= 0 && p.hour <= 23 ? p.hour : 3,
        retentionDays: Number.isInteger(p.retentionDays) && p.retentionDays >= 1 && p.retentionDays <= 365
          ? p.retentionDays
          : BACKUP_RETENTION_DAYS,
      };
    }
  } catch (_) { /* 库未就绪时回默认 */ }
  return defaultPlan();
}

/** 读取保留天数（DB backupPlan.retentionDays 优先，异常回退环境变量） */
async function getRetentionDays() {
  try {
    const plan = await getPlan();
    return plan.retentionDays;
  } catch (_) { return BACKUP_RETENTION_DAYS; }
}

/** 执行一次全量备份，返回备份文件路径 */
async function runBackup() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const s = await getSettings();
  delete s.passwordHash; delete s.passwordSalt;
  const payload = JSON.stringify({ goods: await getAllGoods(), wishlist: await getAllWishlist(), settings: s }, null, 2);
  const file = path.join(BACKUP_DIR, `谷仓备份_${stamp()}.json`);
  fs.writeFileSync(file, payload);
  return file;
}

/** 轮换：删除超过保留天数的旧备份文件（保留天数来自 DB backupPlan.retentionDays） */
async function rotateBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return 0;
  const days = await getRetentionDays();
  const cutoff = Date.now() - days * 86400000;
  let removed = 0;
  for (const name of fs.readdirSync(BACKUP_DIR)) {
    if (!name.endsWith('.json')) continue;
    const full = path.join(BACKUP_DIR, name);
    try { if (fs.statSync(full).mtimeMs < cutoff) { fs.unlinkSync(full); removed++; } } catch (_) {}
  }
  return removed;
}

/** 列出已有备份文件（mtime 倒序），给设置页展示用 */
function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR)
    .filter((n) => n.endsWith('.json'))
    .map((n) => { const full = path.join(BACKUP_DIR, n); const st = fs.statSync(full); return { name: n, size: st.size, mtime: st.mtime.toISOString() }; })
    .sort((a, b) => b.mtime.localeCompare(a.mtime));
}

/** 一次完整周期：备份 → 轮换 → 清回收站；任一失败即推送告警 */
async function runDailyJob() {
  const t = [];
  let failed = false;
  try { const f = await runBackup(); t.push(`备份 ${path.basename(f)}`); } catch (e) { t.push(`备份失败: ${e.message}`); failed = true; }
  try { const r = await rotateBackups(); if (r) t.push(`轮换 ${r} 旧备份`); } catch (e) { t.push(`轮换失败: ${e.message}`); failed = true; }
  try { const n = await purgeOldTrash(await getRetentionDays()); if (n) t.push(`清理 ${n} 条过期回收站`); } catch (e) { t.push(`清回收站失败: ${e.message}`); failed = true; }
  const summary = t.join('，');
  console.log(`[backup] ${summary}`);
  if (failed) await notify('谷仓备份任务异常', summary);
}

let lastRunDate = null;   // 记录上次成功触发的日期，用于频率判断
let attemptedDate = null; // 记录上次尝试（含失败）日期：失败当天不重复 notify 轰炸，次日再试
let lastRunFreq = null;   // 触发时的频率，频率变更后重新计数

/**
 * 调度循环：每分钟醒来检查一次是否到达计划时间。
 * 触发条件：开关开 && 当前小时 == 计划小时 && 按频率距上次执行已满间隔天数。
 */
function startScheduler() {
  const tick = async () => {
    try {
      const plan = await getPlan();
      if (!plan.enabled || !BACKUP_ENABLED) return;
      const now = new Date();
      if (now.getHours() !== plan.hour) return;
      const today = localDateStr(now);
      if (lastRunDate === today) return; // 今天已经跑过（或正在跑）
      if (lastRunDate && lastRunFreq === plan.freq) {
        const gapDays = (Date.now() - new Date(`${lastRunDate}T00:00:00Z`).getTime()) / 86400000;
        if (gapDays < FREQ_DAYS[plan.freq]) return; // 未到间隔
      }
      // 先执行再置位：任务失败当天下一分钟仍会重试（原实现先置位，失败当天不再重试）
      await runDailyJob();
      lastRunDate = today;
      lastRunFreq = plan.freq;
    } catch (e) { console.error('[backup] 调度检查失败:', e.message); }
  };
  tick().catch(() => {}); // 启动时立即检查一次（服务重启后当天补跑）
  setInterval(() => tick().catch(() => {}), 60 * 1000).unref();
}

function startDailyJob() {
  if (!BACKUP_ENABLED) { console.log('[backup] 自动备份已关闭（BACKUP_ENABLED=false）'); return; }
  startScheduler();
}

module.exports = { runBackup, rotateBackups, listBackups, runDailyJob, startDailyJob, getPlan, getRetentionDays, BACKUP_DIR };
