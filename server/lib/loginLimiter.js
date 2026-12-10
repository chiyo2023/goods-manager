/**
 * 登录限流：针对单 IP 的固定窗口计数器。
 *
 * 场景：NAS 暴露公网后，攻击者可对 POST /login 无限次暴力试密码。
 * 策略：每 IP 每 15 分钟一个窗口，失败 5 次后锁定 15 分钟；
 * 登录成功即清零该 IP 的计数。纯内存实现，重启即重置（自部署场景可接受）。
 */
const WINDOW_MS = 15 * 60 * 1000; // 15 分钟
const MAX_FAILURES = 5;
const { TRUST_PROXY } = require('../config');

const buckets = new Map(); // ip -> { fails, resetAt }

function clientIp(req) {
  // 仅当显式配置 TRUST_PROXY=1（部署在可信反代之后）才采信 X-Forwarded-For 首段，
  // 否则客户端可伪造该头绕过限流，此时用 TCP 对端地址。
  if (TRUST_PROXY) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function check(req) {
  const ip = clientIp(req);
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b || now >= b.resetAt) { b = { fails: 0, resetAt: now + WINDOW_MS }; buckets.set(ip, b); }
  return b.locked = b.fails >= MAX_FAILURES;
}

function recordFailure(req) {
  const ip = clientIp(req);
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b || now >= b.resetAt) { b = { fails: 0, resetAt: now + WINDOW_MS }; buckets.set(ip, b); }
  b.fails += 1;
  return Math.max(0, Math.ceil((b.resetAt - now) / 60000)); // 返回剩余锁定分钟数
}

function reset(req) { buckets.delete(clientIp(req)); }

// 定期清理过期桶，防止 Map 无限增长
setInterval(() => {
  const now = Date.now();
  for (const [ip, b] of buckets) if (now >= b.resetAt) buckets.delete(ip);
}, WINDOW_MS).unref();

module.exports = { check, recordFailure, reset };
