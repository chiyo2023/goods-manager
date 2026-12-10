const crypto = require('crypto');
const { SESSION_TTL } = require('../config');
const { pool, getSettings } = require('./db');
const hashPassword = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString('hex');
function parseCookies(req) { const out = {}; for (const pair of (req.headers.cookie || '').split(';')) { const i = pair.indexOf('='); if (i > -1) { const raw = pair.slice(i + 1).trim(); let v = raw; try { v = decodeURIComponent(raw); } catch (_) { /* 非法编码用原值 */ } out[pair.slice(0, i).trim()] = v; } } return out; }

/* settings 缓存：isAuthed 每个请求都查一次 settings，但 settings 极少变（仅设置保存时）。
 * 5 秒 TTL + 写入失效：绝大多数请求命中内存，省一次 DB 往返。
 * passwordHash / passwordSalt 仅在 setPassword/clearPassword 后才变，失效逻辑见下。 */
let settingsCache = null;
let settingsCacheAt = 0;
const SETTINGS_TTL = 5000;
function getCachedSettings() {
  const now = Date.now();
  if (settingsCache && now - settingsCacheAt < SETTINGS_TTL) return Promise.resolve(settingsCache);
  return getSettings().then((s) => { settingsCache = s; settingsCacheAt = now; return s; });
}
function invalidateSettingsCache() { settingsCache = null; settingsCacheAt = 0; }

async function verifyPassword(pw) { const s = await getCachedSettings(); if (!s.passwordHash) return false; const a = Buffer.from(hashPassword(pw, s.passwordSalt)); const b = Buffer.from(s.passwordHash); return a.length === b.length && crypto.timingSafeEqual(a, b); }
async function setPassword(pw) { const salt = crypto.randomBytes(16).toString('hex'); await pool.query('UPDATE settings SET password_hash=?, password_salt=? WHERE id=1', [hashPassword(pw, salt), salt]); invalidateSettingsCache(); }
async function clearPassword() { await pool.query('UPDATE settings SET password_hash=NULL,password_salt=NULL WHERE id=1'); invalidateSettingsCache(); }
async function isAuthed(req) { const s = await getCachedSettings(); if (!s.passwordHash) return true; const token = parseCookies(req).gm_session; if (!token) return false; const [r] = await pool.query('SELECT token FROM sessions WHERE token=? AND expires_at>?', [token, Date.now()]); return !!r.length; }
async function requireAuth(req, res, next) { try { if (await isAuthed(req)) return next(); res.status(401).json({ error: '未登录或登录已过期' }); } catch (e) { next(e); } }
async function createSession(res) { const token = crypto.randomBytes(32).toString('hex'); const expires = Date.now() + SESSION_TTL; await pool.query('DELETE FROM sessions WHERE expires_at<=?', [Date.now()]); await pool.query('INSERT INTO sessions (token,expires_at) VALUES (?,?)', [token, expires]); const csrf = crypto.randomBytes(16).toString('hex'); res.setHeader('Set-Cookie', [`gm_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}`, `gm_csrf=${csrf}; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}`]); return token; }
async function destroySession(req, res) { const token = parseCookies(req).gm_session; if (token) await pool.query('DELETE FROM sessions WHERE token=?', [token]); res.setHeader('Set-Cookie', ['gm_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0', 'gm_csrf=; Path=/; SameSite=Lax; Max-Age=0']); }

/** 清理过期会话。原实现只在登录时顺手清一次，长期不登录的库会越积越多；
 *  改为：启动时清一次 + 每 24 小时定时清（unref 保证不阻塞进程退出）。 */
async function sweepSessions() {
  try { const [r] = await pool.query('DELETE FROM sessions WHERE expires_at<=?', [Date.now()]); if (r.affectedRows) console.log(`[sessions] 已清理 ${r.affectedRows} 条过期会话`); } catch (e) { console.error('[sessions] 清理失败：', e.message); }
}
function startSessionSweeper() {
  sweepSessions();
  setInterval(sweepSessions, 24 * 3600 * 1000).unref();
}

module.exports = { parseCookies, isAuthed, requireAuth, createSession, destroySession, verifyPassword, setPassword, clearPassword, sweepSessions, startSessionSweeper, invalidateSettingsCache };
