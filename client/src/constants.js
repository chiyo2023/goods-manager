/** 前端共享常量 */

export const DEFAULT_TYPES = ['吧唧', '立牌', '色纸', '拍立得', '挂件', '玩偶', '手办', '卡类', '服装', '文具', '其他'];
export const TYPES = DEFAULT_TYPES;

export const STATUS = ['在库', '预定', '已出'];

export const CURRENCIES = ['CNY', 'JPY', 'USD', 'HKD', 'TWD', 'EUR'];

/** 售出平台候选（表单输入用，可自由填其他） */
export const SOLD_PLATFORMS = ['闲鱼', '煤炉', '咸鱼', '微店', '转转', '其他'];

/**
 * 主题色板取自 antd 官方色板，key 与后端 settings.theme 取值一一对应。
 * vars 里的值会由 main.jsx 注入为 CSS 变量（--gm-accent 等），供 index.css
 * 引用：所有自定义颜色都从这里出发，切换主题时全局生效。
 * dark 子对象在 algorithm === 'dark' 时生效（暗色下的强调色与占位图底色）。
 */
export const THEMES = {
  pink: {
    label: '洋红初见', colorPrimary: '#d94675', algorithm: 'default',
    vars: { accent: '#d94675', deep: '#8f3d92', tint1: '#fff0f4', tint2: '#f1eafa' },
    darkVars: { accent: '#e46a92', deep: '#c23c68', tint1: '#2d1521', tint2: '#261a2f' },
  },
  blue: {
    label: '深海晒谷', colorPrimary: '#1677ff', algorithm: 'default',
    vars: { accent: '#1677ff', deep: '#0958d9', tint1: '#e6f4ff', tint2: '#dceafd' },
    darkVars: { accent: '#4096ff', deep: '#1668dc', tint1: '#11233d', tint2: '#0f1f33' },
  },
  mint: {
    label: '薄荷痛包', colorPrimary: '#13c2c2', algorithm: 'default',
    vars: { accent: '#13c2c2', deep: '#08979c', tint1: '#e6fffb', tint2: '#dcf3f1' },
    darkVars: { accent: '#36cfc9', deep: '#0e9e98', tint1: '#0e2e2c', tint2: '#0d2830' },
  },
  sakura: {
    label: '春日限定', colorPrimary: '#eb2f96', algorithm: 'default',
    vars: { accent: '#eb2f96', deep: '#c0488a', tint1: '#fff1f7', tint2: '#fdeaea' },
    darkVars: { accent: '#f759ab', deep: '#d6407f', tint1: '#2e1526', tint2: '#2a1a28' },
  },
  midnight: {
    label: '午夜应援', colorPrimary: '#597ef7', algorithm: 'dark',
    vars: { accent: '#85a5ff', deep: '#2f54eb', tint1: '#171c33', tint2: '#131a2e' },
    darkVars: { accent: '#85a5ff', deep: '#2f54eb', tint1: '#171c33', tint2: '#131a2e' },
  },
  dark: {
    label: '深夜痛柜', colorPrimary: '#e46a92', algorithm: 'dark',
    vars: { accent: '#e46a92', deep: '#c23c68', tint1: '#2d1521', tint2: '#261a2f' },
    darkVars: { accent: '#e46a92', deep: '#c23c68', tint1: '#2d1521', tint2: '#261a2f' },
  },
  custom: {
    label: '自定义', colorPrimary: '#1677ff', algorithm: 'default',
    // vars 由 buildCustomTheme() 动态生成，这里只占位
    vars: { accent: '#1677ff', deep: '#0958d9', tint1: '#e6f4ff', tint2: '#dceafd' },
    darkVars: { accent: '#4096ff', deep: '#1668dc', tint1: '#11233d', tint2: '#0f1f33' },
  },
};

/** hex 颜色按比例混合（ratio=0 全 a，ratio=1 全 b） */
function mixHex(a, b, ratio) {
  const pa = a.length === 4 ? a.slice(1).split('').map((c) => parseInt(c + c, 16)) : [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = b.length === 4 ? b.slice(1).split('').map((c) => parseInt(c + c, 16)) : [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const out = pa.map((v, i) => Math.round(v + (pb[i] - v) * ratio).toString(16).padStart(2, '0'));
  return `#${out.join('')}`;
}

/** 相对亮度（WCAG 2.x） */
function relLuminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 两个 hex 的 WCAG 对比度（1-21） */
export function contrastRatio(a, b) {
  const l1 = relLuminance(a);
  const l2 = relLuminance(b);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * 对比度守门（HIG accessibility.md / Vision：正文 4.5:1）。
 * 用户任选的浅色（如初音绿 #39C5BB 对白 2.13:1）在白底上不可读，
 * 这里按 HSL 明度逐级下调直到达标——保留色相与饱和度，只压亮度。
 */
function ensureContrast(hex, against, target) {
  if (contrastRatio(hex, against) >= target) return hex;
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(...rgb), min = Math.min(...rgb);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0, sat = 0;
  if (d) {
    sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rgb[0]) h = ((rgb[1] - rgb[2]) / d + (rgb[1] < rgb[2] ? 6 : 0)) / 6;
    else if (max === rgb[1]) h = ((rgb[2] - rgb[0]) / d + 2) / 6;
    else h = ((rgb[0] - rgb[1]) / d + 4) / 6;
  }
  const hslToHex = (hh, ss, ll) => {
    const hue2 = (t) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return 2 * ll - (2 * ll - 1) * ss < 0 ? 0 : 0;
      return 0;
    };
    // 标准 HSL→RGB
    const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
    const pp = 2 * ll - q;
    const f = (t) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return pp + (q - pp) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return pp + (q - pp) * (2 / 3 - tt) * 6;
      return pp;
    };
    void hue2;
    return '#' + [f(hh + 1 / 3), f(hh), f(hh - 1 / 3)]
      .map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0'))
      .join('');
  };
  for (let i = 1; i <= 60; i++) {
    const cand = hslToHex(h, sat, Math.max(0, l - i * 0.015));
    if (contrastRatio(cand, against) >= target) return cand;
  }
  return '#000000';
}

/** 由用户任选的颜色派生整套主题变量（深色变体 = 混白提亮 + 暗底色）
 *  注：按用户要求恢复原色，不做对比度压暗（浅色主题可能不可读，由用户自行判断） */
export function buildCustomTheme(color) {
  if (!/^#[0-9a-fA-F]{3}$|^#[0-9a-fA-F]{6}$/.test(color || '')) return THEMES.pink;
  const c = color.length === 4 ? '#' + color.slice(1).split('').map((x) => x + x).join('') : color;
  return {
    label: '自定义', colorPrimary: c, algorithm: 'default',
    vars: {
      accent: c,
      deep: mixHex(c, '#000000', 0.35),
      tint1: mixHex(c, '#ffffff', 0.92),
      tint2: mixHex(c, '#ffffff', 0.85),
    },
    darkVars: {
      accent: mixHex(c, '#ffffff', 0.25),
      deep: mixHex(c, '#000000', 0.15),
      tint1: mixHex(c, '#000000', 0.82),
      tint2: mixHex(c, '#000000', 0.76),
    },
  };
}

/** 一言 URL：category 支持单值或数组（多选时随机抽一个传给 API；含 random 时直接随机） */
export const HITOKOTO_URL = (category) => {
  const cats = Array.isArray(category) ? category : (category ? [category] : []);
  const pool = cats.filter((c) => c && c !== 'random');
  if (!pool.length) return 'https://v1.hitokoto.cn/';
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return `https://v1.hitokoto.cn/?c=${pick}`;
};

export const LOCAL_QUOTES = [
  { hitokoto: '喜欢的东西，就要好好地收起来。', from: '谷仓' },
  { hitokoto: '每一次入手，都是和喜欢的角色重逢。', from: '谷仓' },
  { hitokoto: '柜子里的每一格，都住着一段心动。', from: '谷仓' },
];

/** 看板卡片可选清单（key 需与后端 PUT /api/settings 的白名单一致） */
export const CURATED_CARDS = [
  ['total', '谷子总数'],
  ['month', '本月吃谷'],
  ['value', '谷子总价值'],
  ['types', '类型分布'],
  ['topIp', '最爱的 IP TOP10'],
  ['trend', '吃谷趋势'],
  ['wishlist', '想吃清单'],
  ['recent', '最近入手'],
];

/** 年度成就徽章 */
export const ACHIEVEMENTS = [
  { key: 'start', name: '初入谷圈', desc: '入手第一件谷子', test: (y) => y.count >= 1 },
  { key: 'collector', name: '收藏家', desc: '一年入手 50 件以上', test: (y) => y.count >= 50 },
  { key: 'hamster', name: '仓鼠之王', desc: '一年入手 100 件以上', test: (y) => y.count >= 100 },
  { key: 'spender', name: '氪金勇士', desc: '年度花费超过 ¥1,000', test: (y) => y.amount >= 1000 },
  { key: 'whale', name: '壕无人性', desc: '年度花费超过 ¥5,000', test: (y) => y.amount >= 5000 },
  { key: 'allTypes', name: '类型全通', desc: '集齐 8 种以上谷子类型', test: (y) => y.types >= 8 },
  { key: 'loyal', name: '专一党', desc: '最爱 IP 占比超过一半', test: (y) => y.topShare >= 0.5 },
  { key: 'active', name: '月度活跃', desc: '有 6 个月以上留下记录', test: (y) => y.activeMonths >= 6 },
  { key: 'perfect', name: '满勤选手', desc: '12 个月月月有谷', test: (y) => y.activeMonths >= 12 },
];

/** 币种 → 符号映射（money 未传 currency 时默认人民币） */
const CURRENCY_SYMBOLS = { CNY: '¥', JPY: '￥', USD: '$', HKD: 'HK$', TWD: 'NT$', EUR: '€' };

export const money = (n, currency) =>
  `${CURRENCY_SYMBOLS[currency] || '¥'}${Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
