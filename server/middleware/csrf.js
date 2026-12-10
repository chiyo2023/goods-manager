/**
 * CSRF 防护：双提交 Cookie 校验。
 *
 * 会话 Cookie 是 HttpOnly 的，JS 读不到，所以采用双提交方案：
 *   1. 登录成功时（见 lib/auth.js createSession）额外下发一个 JS 可读的
 *      gm_csrf 明文 Cookie（不含秘密，只是随机值）；
 *   2. 前端每个写请求把该值放进 x-csrf-token 头（见 client/src/api/client.js）；
 *   3. 本中间件对非幂等请求比对 Cookie 值与请求头，不一致即拒绝。
 *
 * 没有设置访问密码时不需要会话，也就没有 CSRF 面，直接放行。
 * 图片/Excel 上传走 multipart，同样要求带请求头。
 */
const { parseCookies } = require('../lib/auth');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function csrfProtect(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const cookies = parseCookies(req);
  // 未设置密码（无会话）时没有 CSRF 面
  // 有会话但 gm_csrf cookie 缺失（被浏览器清掉/手动丢弃）：拒绝，不能放行
  const sessionToken = cookies.gm_session;
  const cookieToken = cookies.gm_csrf;
  if (sessionToken && !cookieToken) return res.status(403).json({ error: 'CSRF 令牌缺失，请重新登录' });
  if (!cookieToken) return next();
  const headerToken = req.headers['x-csrf-token'];
  if (headerToken && headerToken === cookieToken) return next();
  return res.status(403).json({ error: '请求缺少有效的 CSRF 令牌，请刷新页面后重试' });
}

module.exports = csrfProtect;
