/**
 * 极简 API 客户端。
 *
 * 开发模式下 Vite 把 /api 与 /uploads 代理到 5210，生产模式由同一个后端托管，
 * 因此这里始终用相对路径，无需区分环境。
 *
 * CSRF：登录后后端会下发一个 JS 可读的 gm_csrf Cookie（与 HttpOnly 的会话
 * Cookie 值不同源，见 server/middleware/csrf.js 的双提交说明）。所有写请求
 * 需把它放进 x-csrf-token 头，后端比对两者是否一致。
 */

/** 读 cookie 里的 CSRF 令牌；未设置访问密码时该 Cookie 不存在，返回空串即可 */
function csrfToken() {
  const m = document.cookie.match(/(?:^|;\s*)gm_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

export async function api(url, opts = {}) {
  const options = { ...opts };
  if (options.body && !(options.body instanceof FormData)) {
    options.headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    options.body = JSON.stringify(options.body);
  }
  const method = (options.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const token = csrfToken();
    if (token) options.headers = { 'x-csrf-token': token, ...(options.headers || {}) };
  }
  const res = await fetch(url, options);
  if (res.status === 401) throw new Error('未登录');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || '请求失败');
    // 透传后端的额外上下文（如条码冲突的 conflictId，供前端跳转）
    if (data && typeof data === 'object') for (const k of Object.keys(data)) if (k !== 'error') err[k] = data[k];
    throw err;
  }
  return data;
}

export const getGoods = () => api('/api/goods');
export const getWishlist = () => api('/api/wishlist');
export const getStats = () => api('/api/stats');
export const getBootstrap = () => api('/api/bootstrap');

export const saveSettings = (body) => api('/api/settings', { method: 'PUT', body });
export const savePassword = (body) => api('/api/password', { method: 'POST', body });
export const logout = () => api('/api/logout', { method: 'POST' });

/** 上传一个或多个文件，返回 { urls: string[] } */
export function uploadFiles(files, field = 'files') {
  const fd = new FormData();
  for (const f of Array.isArray(files) ? files : [files]) fd.append(field, f);
  return api('/api/upload', { method: 'POST', body: fd });
}
