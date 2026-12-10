const express = require('express');
const fs = require('fs');
const { getSettings, publicSettings, pool } = require('../lib/db');
const { UPLOAD_DIR } = require('../config');
const { isAuthed, createSession, destroySession, verifyPassword } = require('../lib/auth');
const loginLimiter = require('../lib/loginLimiter');
const router = express.Router();

/** 存活探针：进程活着就 OK，不碰数据库（给 Docker HEALTHCHECK / 编排用） */
router.get('/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));
router.get('/healthz', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

/** 就绪探针：MySQL 能查 + 上传目录可写，才算真正能服务 */
router.get('/readyz', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    fs.accessSync(UPLOAD_DIR, fs.constants.W_OK);
    res.json({ ok: true, time: new Date().toISOString() });
  } catch (e) {
    res.status(503).json({ ok: false, error: e.message });
  }
});
router.get('/bootstrap', async (req, res) => { const s = await getSettings(); res.json({ authRequired: !!s.passwordHash, authed: await isAuthed(req), settings: await publicSettings() }); });
router.post('/login', async (req, res) => {
  const s = await getSettings();
  if (!s.passwordHash) return res.json({ ok: true });
  if (loginLimiter.check(req)) return res.status(429).json({ error: '尝试次数过多，请稍后再试' });
  if (!await verifyPassword(String((req.body || {}).password || ''))) {
    const waitMin = loginLimiter.recordFailure(req);
    return res.status(401).json({ error: waitMin ? `密码不对哦，再想想~（失败次数过多，约 ${waitMin} 分钟后解锁）` : '密码不对哦，再想想~' });
  }
  loginLimiter.reset(req);
  await createSession(res);
  res.json({ ok: true });
});
router.post('/logout', async (req, res) => { await destroySession(req, res); res.json({ ok: true }); });
module.exports = router;
