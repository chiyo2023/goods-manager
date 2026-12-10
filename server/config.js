/**
 * 运行时配置与路径常量。
 * 所有路径都基于项目根目录解析，保证从任意工作目录启动都指向同一份数据。
 */
const path = require('path');
const fs = require('fs');

const ROOT_DIR = path.resolve(__dirname, '..');

const PORT = parseInt(process.env.PORT || '5210', 10);
const DATA_DIR = path.resolve(ROOT_DIR, process.env.DATA_DIR || 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SESSION_FILE = path.join(DATA_DIR, 'sessions.json');
const DB_CONFIG = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'goods',
  password: process.env.DB_PASSWORD || 'goodsmanager',
  database: process.env.DB_NAME || 'goods_manager',
};

// 前端构建产物：后端在「保留一键部署」模式下仍负责托管它
const CLIENT_DIST = path.join(ROOT_DIR, 'client', 'dist');

// 登录态有效期：30 天
const SESSION_TTL = 30 * 24 * 3600 * 1000;

const GOODS_STATUS = ['在库', '预定', '已出'];

// 前后端分离开发时 Vite 跑在 5173，需要放行其来源
const CORS_ORIGINS = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);

// 上传与图片处理：过去全部硬编码（20MB×10张、1400px、webp q82、JSON body 20MB），
// NAS 空间紧张 / 想保留更高画质时可调。零配置时行为与旧版完全一致。
const UPLOAD_LIMITS = {
  /** 单张图片上限（MB） */
  maxImageMb: clampEnv('MAX_UPLOAD_MB', 1, 200, 20),
  /** 一次最多同时上传几张 */
  maxImageFiles: clampEnv('MAX_UPLOAD_FILES', 1, 50, 10),
  /** Excel 导入上限（MB） */
  maxExcelMb: clampEnv('MAX_EXCEL_MB', 1, 1000, 400),
  /** sharp 压缩后的最长边（px） */
  imageMaxSize: clampEnv('IMAGE_MAX_SIZE', 200, 8000, 1400),
  /** sharp webp 质量（1-100） */
  imageQuality: clampEnv('IMAGE_QUALITY', 30, 100, 82),
  /** JSON 请求体上限（MB），备份恢复等大 payload 用 */
  bodyLimitMb: clampEnv('BODY_LIMIT_MB', 1, 200, 20),
};

// 自动备份：每日导出一份 JSON 全量备份到 data/backups/，按保留天数自动轮换
const BACKUP_ENABLED = (process.env.BACKUP_ENABLED || 'true') !== 'false';
const BACKUP_RETENTION_DAYS = (() => {
  const n = parseInt(process.env.BACKUP_RETENTION_DAYS || '30', 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 365) : 30;
})();

// 外部通知 webhook（Bark / Telegram / 飞书 等通用）：留空则不推送
const NOTIFY_WEBHOOK = process.env.NOTIFY_WEBHOOK || '';
// 推送渠道标记，便于文案区分（bark / telegram / feishu / generic）
const NOTIFY_CHANNEL = process.env.NOTIFY_CHANNEL || 'generic';

// 是否信任反向代理的 X-Forwarded-For 头（取首段作为客户端 IP）。
// 仅在部署于可信反代之后时设 TRUST_PROXY=1；默认不信任，防止伪造绕过登录限流。
const TRUST_PROXY = process.env.TRUST_PROXY === '1';

function clampEnv(name, min, max, def) {
  const n = Number(process.env[name]);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

// 数据库仍在用内置默认密码：可能是没配 .env，生产环境要给出显眼提示
const DEFAULT_DB_PASSWORD = 'goodsmanager';
const USING_DEFAULT_DB_PASSWORD = DB_CONFIG.password === DEFAULT_DB_PASSWORD;

/** 确保上传目录存在。过去是 require 本模块时顺手 mkdir（副作用），现改为启动流程显式调用，
 *  避免任何 import 动作（比如以后的单测）都在磁盘上创建目录。 */
function ensureDirs() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

module.exports = {
  ROOT_DIR,
  PORT,
  DATA_DIR,
  UPLOAD_DIR,
  DB_FILE,
  SESSION_FILE,
  DB_CONFIG,
  CLIENT_DIST,
  SESSION_TTL,
  GOODS_STATUS,
  CORS_ORIGINS,
  USING_DEFAULT_DB_PASSWORD,
  UPLOAD_LIMITS,
  BACKUP_ENABLED,
  BACKUP_RETENTION_DAYS,
  NOTIFY_WEBHOOK,
  NOTIFY_CHANNEL,
  TRUST_PROXY,
  ensureDirs,
};
