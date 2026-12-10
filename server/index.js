/**
 * 谷仓后端入口。
 *
 * 挂载顺序很关键：
 *   1. CORS / body 解析
 *   2. 静态资源（前端产物 + 受保护的图片）
 *   3. 登录类接口（必须早于 requireAuth，否则未登录时无法登录）
 *   4. 需要鉴权的业务路由
 *   5. 错误兜底 + SPA history fallback
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');

const { PORT, DATA_DIR, UPLOAD_DIR, CLIENT_DIST, CORS_ORIGINS, USING_DEFAULT_DB_PASSWORD, UPLOAD_LIMITS, ensureDirs } = require('./config');
const { requireAuth, startSessionSweeper } = require('./lib/auth');
const { initDB } = require('./lib/db');
const { sharpEnabled } = require('./lib/uploads');
const { startDailyJob, listBackups, BACKUP_DIR } = require('./lib/backup');
const cors = require('./middleware/cors');
const csrfProtect = require('./middleware/csrf');

const app = express();
function asyncRouter(router) {
  router.stack.forEach((layer) => {
    if (!layer.route) return;
    layer.route.stack.forEach((routeLayer) => {
      const handler = routeLayer.handle;
      routeLayer.handle = (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
    });
  });
  return router;
}
app.disable('x-powered-by');
// 安全响应头。图片走同源 <img> 标签，默认的 crossOriginResourcePolicy: same-origin
// 即可；若以后有跨域图床需求再放开为 cross-origin。
app.use(helmet({
  contentSecurityPolicy: false, // SPA 由本服务自己托管，脚本/样式同源；CSP 交给构建期 hash 策略，先不收紧
  crossOriginResourcePolicy: { policy: 'same-origin' },
}));
// 响应压缩：API JSON / 前端静态资源都会受益（图片本身已是压缩格式，重复压缩会被自动跳过）
app.use(compression({ filter: (req, res) => !req.path.startsWith('/uploads') && compression.filter(req, res) }));
app.use(cors);
app.use(express.json({ limit: `${UPLOAD_LIMITS.bodyLimitMb}mb` }));

// 前端产物：index.html 必须每次回源校验（它引用带 hash 的资源名，一旦被缓存，
// 重新构建后页面仍指向旧 bundle）；assets/ 下的文件名自带内容 hash，可以放心长缓存。
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
      else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  }));
}

// 图片：设了访问密码时同样需要登录才能看到
app.use('/uploads', requireAuth, express.static(UPLOAD_DIR, { maxAge: '7d', immutable: true }));

// 登录探测 / 登入登出：必须早于 requireAuth，否则未登录时无法登录
app.use('/api', asyncRouter(require('./routes/auth')));

// 以下 API 全部需要登录；写请求还需通过 CSRF 双提交校验（见 middleware/csrf.js）
app.use('/api', requireAuth);
app.use('/api', csrfProtect);
app.use('/api', asyncRouter(require('./routes/settings')));
app.use('/api/goods', asyncRouter(require('./routes/goods')));
app.use('/api/wishlist', asyncRouter(require('./routes/wishlist')));
app.use('/api/audit', asyncRouter(require('./routes/audit')));
app.use('/api/cabinets', asyncRouter(require('./routes/cabinets')));
app.use('/api', asyncRouter(require('./routes/media')));
app.use('/api', asyncRouter(require('./routes/excel')));

/* 备份文件下载 / 列表（不进 audit、不进 settings，挂根 API 下便于前端统一访问） */
app.get('/api/backups', (req, res) => res.json(listBackups()));
app.get('/api/backups/:name', (req, res) => {
  const name = String(req.params.name || '');
  if (!/^[\w.\-\u4e00-\u9fa5]+\.json$/.test(name) || name.includes('..')) return res.status(400).json({ error: '文件名非法' });
  const full = path.join(BACKUP_DIR, name);
  if (!fs.existsSync(full)) return res.status(404).json({ error: '备份不存在' });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  fs.createReadStream(full).pipe(res);
});
app.delete('/api/backups/:name', (req, res) => {
  const name = String(req.params.name || '');
  if (!/^[\w.\-\u4e00-\u9fa5]+\.json$/.test(name) || name.includes('..')) return res.status(400).json({ error: '文件名非法' });
  const full = path.join(BACKUP_DIR, name);
  if (!fs.existsSync(full)) return res.status(404).json({ error: '备份不存在' });
  try { fs.unlinkSync(full); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: `删除失败：${e.message}` }); }
});

/* 错误兜底 */
app.use('/api', (err, req, res, next) => {
  console.error('[api]', err.message);
  res.status(err.status || 500).json({ error: err.message || '服务器开小差了' });
});

// React history fallback（不拦截 API）。index.html 路径在启动后不变，缓存避免每次请求 stat
let INDEX_HTML = null;
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  if (INDEX_HTML === null) {
    const index = path.join(CLIENT_DIST, 'index.html');
    INDEX_HTML = fs.existsSync(index) ? index : false;
  }
  if (INDEX_HTML) return res.sendFile(INDEX_HTML);
  res.status(404).send('前端尚未构建：请在 client/ 下执行 npm run build');
});

async function start() {
  ensureDirs(); // 上传目录（原为 config.js 的 require 副作用，现显式化）
  for (let i = 0; i < 12; i++) {
    try { await initDB(); break; } catch (e) { if (i === 11) throw e; console.error(`[db] 初始化失败，${i + 1} 秒后重试：${e.message}`); await new Promise((r) => setTimeout(r, 1000)); }
  }
  app.listen(PORT, '0.0.0.0', () => {
  startSessionSweeper(); // 启动清一次过期会话，之后每 24h 一次
  startDailyJob(); // 每日自动备份 + 轮换 + 清回收站
  console.log(`谷仓已启动: http://0.0.0.0:${PORT}  数据目录: ${DATA_DIR}`);
  console.log(sharpEnabled() ? '   图片压缩: sharp 已启用' : '   图片压缩: sharp 未安装（保存原图，不影响使用）');
  console.log(`   CORS 放行来源: ${CORS_ORIGINS.length ? CORS_ORIGINS.join(', ') : '（未配置，仅同源可访问）'}`);
  if (USING_DEFAULT_DB_PASSWORD) console.warn('   ⚠ 数据库正在使用内置默认密码 goodsmanager，生产环境请在 .env 中设置 DB_PASSWORD / MYSQL_PASSWORD 并同步修改 MySQL 账户！');
  });
}
start().catch((e) => { console.error('[startup]', e); process.exitCode = 1; });
