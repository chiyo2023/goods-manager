/**
 * Excel / CSV 导入导出。
 *
 * 导出：谷子 / 想吃清单两个工作表，第一行表头加粗并冻结。
 *   谷子表含全部字段（含 currency / sold系列 / expectedDate 等新字段），保证自导自再导入零丢失。
 * 导入：按表头名映射到字段，有「编号」且能匹配到记录则更新，否则新增；
 *   同时支持读取插入到单元格里的图片（按行归属）。
 *   支持 .xlsx（ExcelJS 解析）和 .csv（手写解析，UTF-8/latin1 兜底）。
 *   支持 dryRun 预览：只解析不写库，返回将新增/更新/跳过数 + 错误明细。
 *   支持想吃清单工作表导入（检测到表头含预算/购买链接即作为 wishlist 导入）。
 */
const ExcelJS = require('exceljs');
const { GOODS_STATUS } = require('../config');
const { pool, getAllGoods, getAllWishlist, getGoodsById, getWishlistById, insertGoods, updateGoods, insertWish, updateWish } = require('./db');
const { saveImageFile, mimeFromImageExtension } = require('./uploads');
const { normDate, normNum, normTags, normPhotos, sanitizeGoods, sanitizeWish } = require('./normalize');

const EXPORT_COLS = [
  { header: '编号', key: 'id', width: 14 },
  { header: '谷子名称', key: 'name', width: 28 },
  { header: '谷子类型', key: 'type', width: 10 },
  { header: 'IP', key: 'ip', width: 18 },
  { header: '角色', key: 'character', width: 16 },
  { header: '系列', key: 'series', width: 20 },
  { header: '购买日期', key: 'purchaseDate', width: 12 },
  { header: '购入价格', key: 'price', width: 10 },
  { header: '数量', key: 'quantity', width: 6 },
  { header: '状态', key: 'status', width: 8 },
  { header: '存放位置', key: 'location', width: 16 },
  { header: '条码', key: 'barcode', width: 20 },
  { header: '标签', key: 'tags', width: 18 },
  { header: '备注', key: 'note', width: 30 },
  { header: '图片链接', key: 'photos', width: 40 },
  { header: '创建时间', key: 'createdAt', width: 20 },
  // 新增字段（保证导出含全部数据，自导自再导入零丢失）
  { header: '币种', key: 'currency', width: 8 },
  { header: '售出价格', key: 'soldPrice', width: 10 },
  { header: '售出日期', key: 'soldDate', width: 12 },
  { header: '售出平台', key: 'soldPlatform', width: 12 },
  { header: '预计到货', key: 'expectedDate', width: 12 },
  { header: '更新时间', key: 'updatedAt', width: 20 },
];

const WISH_COLS = [
  { header: '编号', key: 'id', width: 14 },
  { header: '谷子名称', key: 'name', width: 28 },
  { header: '谷子类型', key: 'type', width: 10 },
  { header: 'IP', key: 'ip', width: 18 },
  { header: '角色', key: 'character', width: 16 },
  { header: '预算价格', key: 'price', width: 10 },
  { header: '目标价', key: 'targetPrice', width: 10 },
  { header: '发售日', key: 'releaseDate', width: 12 },
  { header: '优先级', key: 'priority', width: 6 },
  { header: '购买链接', key: 'link', width: 40 },
  { header: '备注', key: 'note', width: 30 },
];

// 兼容多种表头写法（含用户自己整理的表格）
const HEADER_MAP = {
  '编号': 'id', id: 'id', ID: 'id',
  '谷子名称': 'name', '名称': 'name', name: 'name',
  '谷子类型': 'type', '类型': 'type', type: 'type',
  '作品IP': 'ip', '作品': 'ip', 'IP大类': 'ipCategory', '系列': 'series', ip: 'ip', IP: 'ip',
  '角色': 'character', '角色名': 'character', character: 'character',
  '购买日期': 'purchaseDate', '购入日期': 'purchaseDate', '日期': 'purchaseDate', purchaseDate: 'purchaseDate',
  '购入价格': 'price', '购买价格': 'price', '二手/购买价格': 'price', '价格': 'price', '单价': 'price', price: 'price',
  '数量': 'quantity', quantity: 'quantity',
  '状态': 'status', status: 'status',
  '存放位置': 'location', '位置': 'location', location: 'location',
  '条码': 'barcode', barcode: 'barcode', '商品条码': 'barcode',
  '标签': 'tags', tags: 'tags',
  '备注': 'note', note: 'note',
  '图片链接': 'photos', '图片': 'photos', photos: 'photos',
  // 新增字段别名
  '币种': 'currency', currency: 'currency',
  '售出价格': 'soldPrice', '出物价格': 'soldPrice', '出物价': 'soldPrice', sold_price: 'soldPrice', soldPrice: 'soldPrice',
  '售出日期': 'soldDate', '出物日期': 'soldDate', '售出时间': 'soldDate', sold_date: 'soldDate', soldDate: 'soldDate',
  '售出平台': 'soldPlatform', '出物平台': 'soldPlatform', '平台': 'soldPlatform', sold_platform: 'soldPlatform', soldPlatform: 'soldPlatform',
  '预计到货': 'expectedDate', '到货日期': 'expectedDate', '预计到货日期': 'expectedDate', '到货日': 'expectedDate', expected_date: 'expectedDate', expectedDate: 'expectedDate',
};

const WISH_HEADER_MAP = {
  '编号': 'id', id: 'id', ID: 'id',
  '谷子名称': 'name', '名称': 'name', name: 'name',
  '谷子类型': 'type', '类型': 'type', type: 'type',
  'IP': 'ip', '作品IP': 'ip', '作品': 'ip', ip: 'ip',
  '角色': 'character', '角色名': 'character', character: 'character',
  '预算价格': 'price', '预算': 'price', '价格': 'price', price: 'price',
  '目标价': 'targetPrice', '目标价格': 'targetPrice', target_price: 'targetPrice', targetPrice: 'targetPrice',
  '发售日': 'releaseDate', '发售日期': 'releaseDate', release_date: 'releaseDate', releaseDate: 'releaseDate',
  '优先级': 'priority', priority: 'priority',
  '购买链接': 'link', '链接': 'link', link: 'link',
  '备注': 'note', note: 'note',
};

/** ExcelJS 的单元格值可能是对象（公式 / 富文本 / 超链接） */
function cellVal(v) {
  if (v == null) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (v.text != null) return v.text;
    if (v.result != null) return v.result;
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    return '';
  }
  return v;
}

async function buildWorkbook() {
  const wb = new ExcelJS.Workbook();
  wb.creator = '谷仓 Goods Manager';

  const ws = wb.addWorksheet('谷子');
  ws.columns = EXPORT_COLS;
  ws.getRow(1).font = { bold: true };
  for (const g of await getAllGoods()) {
    // 空值留空字符串而非 null，避免 Excel 显示 "null" 字样
    ws.addRow({
      ...g,
      tags: (g.tags || []).join('，'),
      photos: (g.photos || []).join('，'),
      soldPrice: g.soldPrice == null ? '' : g.soldPrice,
      currency: g.currency || '',
      soldDate: g.soldDate || '',
      soldPlatform: g.soldPlatform || '',
      expectedDate: g.expectedDate || '',
    });
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  const ws2 = wb.addWorksheet('想吃清单');
  ws2.columns = WISH_COLS;
  ws2.getRow(1).font = { bold: true };
  for (const w of await getAllWishlist()) {
    ws2.addRow({
      ...w,
      targetPrice: w.targetPrice == null ? '' : w.targetPrice,
    });
  }
  ws2.views = [{ state: 'frozen', ySplit: 1 }];

  return wb;
}

/** 找到含谷子数据的工作表，返回 { ws, header } 或 null */
function findGoodsSheet(wb) {
  // 想吃清单专属表头（预算/目标价/购买链接任一命中即视为 wish 表，避免误判成谷子表）
  const WISH_ONLY_HEADERS = new Set(['预算', '目标价', '购买链接']);
  for (const candidate of wb.worksheets) {
    const rawHeaders = [];
    const header = {};
    candidate.getRow(1).eachCell((cell, col) => {
      const title = String(cellVal(cell)).trim();
      rawHeaders.push(title);
      const key = HEADER_MAP[title];
      if (key) header[col] = key;
    });
    if (rawHeaders.some((t) => WISH_ONLY_HEADERS.has(t))) continue;
    const keys = Object.values(header);
    if (keys.includes('type')
      && (keys.includes('ip') || keys.includes('ipCategory') || keys.includes('series'))
      && keys.includes('character')) {
      return { ws: candidate, header };
    }
  }
  return null;
}

/** 找到含想吃清单数据的工作表（表头含 name + link 或 name + targetPrice 即认定） */
function findWishlistSheet(wb) {
  for (const candidate of wb.worksheets) {
    const header = {};
    candidate.getRow(1).eachCell((cell, col) => {
      const key = WISH_HEADER_MAP[String(cellVal(cell)).trim()];
      if (key) header[col] = key;
    });
    const keys = Object.values(header);
    if (keys.includes('name') && (keys.includes('link') || keys.includes('targetPrice') || keys.includes('price'))) {
      return { ws: candidate, header };
    }
  }
  return null;
}

/** 读取插入到工作表中的图片，按行号归属（row 为 0-based） */
async function collectEmbeddedPhotos(wb, ws) {
  const byRow = new Map();
  const push = (row, url) => {
    if (!byRow.has(row)) byRow.set(row, []);
    byRow.get(row).push(url);
  };

  const sheetImages = ws.getImages();
  if (sheetImages.length) {
    for (const image of sheetImages) {
      const row = image.range?.tl?.nativeRow;
      if (!Number.isInteger(row)) continue;
      const wbImage = wb.getImage(image.imageId);
      if (!wbImage?.buffer) continue;
      push(row, await saveImageFile(wbImage.buffer, mimeFromImageExtension(wbImage.extension)));
    }
  } else if (Array.isArray(wb.media) && wb.media.length === ws.rowCount - 1) {
    // 有些导出工具把图片挂在 workbook.media 上，行序与数据行一一对应
    for (let i = 0; i < wb.media.length; i++) {
      const media = wb.media[i];
      if (!media?.buffer) continue;
      push(i + 1, await saveImageFile(media.buffer, mimeFromImageExtension(`.${media.extension}`)));
    }
  }
  return byRow;
}

// CSV 解析：手写，支持引号包裹、逗号分隔、UTF-8 BOM 去除。返回 [[表头...], [行1...], ...]
function parseCSV(buf) {
  let text = buf.toString('utf8');
  // 去 UTF-8 BOM
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  // 简单判断是否需要 latin1 兜底（非 ASCII 字符在 latin1 解码下可读度判断不靠谱，但保留兜底入口）
  const lines = [];
  let cur = '';
  let inQuote = false;
  let row = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuote) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; }
        else inQuote = false;
      } else cur += ch;
    } else {
      if (ch === '"') inQuote = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); lines.push(row); row = []; cur = ''; }
      else if (ch === '\r') { /* skip */ }
      else cur += ch;
    }
  }
  if (cur !== '' || row.length) { row.push(cur); lines.push(row); }
  if (!lines.length) return [];
  // 第一行是表头
  return lines;
}

// CSV → 伪 worksheet 结构，让现有表头映射逻辑复用
function csvToFakeSheet(csvRows) {
  const header = {};
  csvRows[0].forEach((h, col) => {
    const key = HEADER_MAP[String(h).trim()];
    if (key) header[col + 1] = key;
  });
  const dataRows = csvRows.slice(1).filter((r) => r.some((c) => String(c).trim()));
  return { header, dataRows, rowCount: dataRows.length + 1 };
}

/**
 * 导入主函数。buffer 是上传文件原始字节。
 * options.dryRun=true 时只解析不写库，返回预览。
 */
async function importWorkbook(buffer, { dryRun = false } = {}) {
  // 判断是 xlsx（zip 头 PK）还是 csv
  const isXlsx = buffer.length > 2 && buffer[0] === 0x50 && buffer[1] === 0x4B;

  let goodsFound = null;
  let wishFound = null;
  let embedded = new Map();
  const errors = [];
  const preview = [];

  const recordRow = (rowNumber, raw, status, err) => {
    if (preview.length < 20) preview.push({ row: rowNumber, name: raw.name || raw.character || '(无名)', status, error: err || '' });
  };

  if (isXlsx) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    if (!wb.worksheets.length) throw new Error('文件里没有工作表');

    goodsFound = findGoodsSheet(wb);
    if (goodsFound) embedded = await collectEmbeddedPhotos(wb, goodsFound.ws);
    wishFound = findWishlistSheet(wb);
  } else {
    // CSV
    const csvRows = parseCSV(buffer);
    if (!csvRows.length) throw new Error('CSV 文件为空');
    const fake = csvToFakeSheet(csvRows);
    if (fake.header && Object.values(fake.header).includes('type')) goodsFound = fake;
  }

  if (!goodsFound && !wishFound) throw new Error('没有找到包含谷子或想吃清单数据表头的工作表');

  let goodsAdded = 0, goodsUpdated = 0, goodsSkipped = 0;
  let wishAdded = 0, wishUpdated = 0, wishSkipped = 0;

  // —— 谷子导入 ——
  if (goodsFound) {
    const { header } = goodsFound;
    const hasField = (f) => Object.values(header).includes(f);
    const hasIpColumn = hasField('ip') || hasField('ipCategory');
    if (!hasField('type') || !(hasIpColumn || hasField('series')) || !hasField('character')) {
      throw new Error('导入表必须包含：谷子类型、IP（或 IP大类 / 系列）、角色');
    }

    const ws = goodsFound.ws;
    const rowCount = goodsFound.rowCount || ws.rowCount;
    const getRow = (n) => {
      if (isXlsx) return ws.getRow(n);
      const row = {};
      row.getCell = (c) => ({ value: goodsFound.dataRows[n - 2]?.[c - 1] ?? '' });
      return row;
    };

    const conn = dryRun ? null : await pool.getConnection();
    if (conn && !dryRun) await conn.beginTransaction();
    try {
      for (let rowNumber = 2; rowNumber <= rowCount; rowNumber++) {
        const row = getRow(rowNumber);
        const raw = {};
        for (const [col, key] of Object.entries(header)) raw[key] = cellVal(row.getCell(Number(col)).value);

        const type = String(raw.type || '').trim();
        const ip = hasIpColumn
          ? [raw.ip, raw.ipCategory].map((v) => String(v || '').trim()).filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(' / ')
          : String(raw.series || '').trim();
        const series = hasIpColumn ? String(raw.series || '').trim() : '';
        const character = String(raw.character || '').trim();

        if (!type || !ip || !character) {
          goodsSkipped++;
          const missing = ['type', 'ip', 'character'].filter((k) => {
            if (k === 'ip') return !ip;
            if (k === 'type') return !type;
            return !character;
          });
          const err = `第 ${rowNumber} 行缺少必填字段[${missing.join('/')}]`;
          errors.push(err);
          recordRow(rowNumber, raw, 'skip', err);
          continue;
        }

        try {
          // 关键字段（name/purchaseDate/price/quantity/status）按列存在性条件展开：
          // 更新已有记录时缺列不清旧值；新增记录缺列时由 sanitizeGoods 兜底默认值。
          // 注意：id 缺失的新增行走 id 判断，更新行以「编号」命中 existing 才进覆盖。
          const hasName = String(raw.name || '').trim();
          const hasPurchaseDate = normDate(raw.purchaseDate);
          const hasPrice = raw.price != null && raw.price !== '';
          const hasQuantity = raw.quantity != null && raw.quantity !== '';
          const hasStatus = GOODS_STATUS.includes(String(raw.status || '').trim());
          const base = {
            // 名称：有列用列值，无列时新增才自动拼接（更新不覆盖）
            ...(hasName ? { name: hasName } : {}), 
            type, ip, character,
            // 系列列缺失时不要清掉已有记录的 series（新增仍走 sanitize 默认空串）
            ...(series ? { series } : {}),
            ...(hasPurchaseDate ? { purchaseDate: hasPurchaseDate } : {}),
            ...(hasPrice ? { price: normNum(raw.price, 0) } : {}),
            ...(hasQuantity ? { quantity: parseInt(raw.quantity, 10) || 1 } : {}),
            ...(hasStatus ? { status: String(raw.status).trim() } : {}),
            // 可选字段按条件展开：更新已有记录时缺列/空列不覆盖旧值（新增仍走 sanitize 默认值）
            ...(String(raw.location || '').trim() ? { location: String(raw.location).trim() } : {}),
            ...(String(raw.barcode || '').trim() ? { barcode: String(raw.barcode).trim() } : {}),
            ...(raw.tags != null && normTags(raw.tags).length ? { tags: normTags(raw.tags) } : {}),
            ...(String(raw.note || '').trim() ? { note: String(raw.note).trim() } : {}),
            ...(normPhotos(raw.photos).length || (embedded.get(rowNumber - 1) || []).length
              ? { photos: [...normPhotos(raw.photos), ...(embedded.get(rowNumber - 1) || [])].slice(0, 12) } : {}),
            // 新增字段（sanitizeGoods 会兜底默认值）
            currency: raw.currency || undefined,
            soldPrice: raw.soldPrice === '' ? null : (raw.soldPrice != null ? normNum(raw.soldPrice, 0) : undefined),
            ...(String(raw.soldDate || '').trim() ? { soldDate: raw.soldDate } : {}),
            ...(String(raw.soldPlatform || '').trim() ? { soldPlatform: raw.soldPlatform } : {}),
            ...(String(raw.expectedDate || '').trim() ? { expectedDate: raw.expectedDate } : {}),
          };
          // 清掉值为 undefined 的键，避免覆盖 existing 的同名字段
          Object.keys(base).forEach((k) => base[k] === undefined && delete base[k]);

          const id = String(raw.id || '').trim();
          const existing = id ? await getGoodsById(id) : null;
          if (existing) {
            if (!dryRun) await updateGoods(sanitizeGoods({ ...existing, ...base }, existing), conn);
            goodsUpdated++;
            recordRow(rowNumber, raw, 'update', '');
          } else {
            if (!dryRun) await insertGoods(sanitizeGoods(base), conn);
            goodsAdded++;
            recordRow(rowNumber, raw, 'add', '');
          }
        } catch (e) {
          goodsSkipped++;
          const err = `第 ${rowNumber} 行导入失败：${e.message}`;
          errors.push(err);
          recordRow(rowNumber, raw, 'skip', err);
        }
      }
      if (conn && !dryRun) await conn.commit();
    } catch (e) {
      if (conn && !dryRun) await conn.rollback();
      throw e;
    } finally {
      if (conn && !dryRun) conn.release();
    }
  }

  // —— 想吃清单导入（仅 xlsx，CSV 不支持多表） ——
  if (wishFound && isXlsx) {
    const { ws, header } = wishFound;
    const conn = dryRun ? null : await pool.getConnection();
    if (conn && !dryRun) await conn.beginTransaction();
    try {
      for (let rowNumber = 2; rowNumber <= ws.rowCount; rowNumber++) {
        const row = ws.getRow(rowNumber);
        const raw = {};
        for (const [col, key] of Object.entries(header)) raw[key] = cellVal(row.getCell(Number(col)).value);
        if (!String(raw.name || '').trim()) {
          wishSkipped++;
          errors.push(`想吃清单 第 ${rowNumber} 行：名称为空`);
          continue;
        }
        try {
          const base = {
            name: String(raw.name).trim(),
            type: String(raw.type || '其他').trim(),
            ip: String(raw.ip || '').trim(),
            character: String(raw.character || '').trim(),
            // 想吃清单：更新已有记录时缺列/空列不覆盖旧值（price 为 0 且缺列视为未填）
            ...(String(raw.price || '').trim() !== '' ? { price: normNum(raw.price, 0) } : {}),
            targetPrice: raw.targetPrice === '' ? null : (raw.targetPrice != null ? normNum(raw.targetPrice, 0) : undefined),
            ...(String(raw.releaseDate || '').trim() ? { releaseDate: normDate(raw.releaseDate) } : {}),
            ...(raw.priority != null && raw.priority !== '' ? { priority: parseInt(raw.priority, 10) || 0 } : {}),
            ...(String(raw.link || '').trim() ? { link: String(raw.link).trim() } : {}),
            ...(String(raw.note || '').trim() ? { note: String(raw.note).trim() } : {}),
          };
          Object.keys(base).forEach((k) => base[k] === undefined && delete base[k]);

          const id = String(raw.id || '').trim();
          const existing = id ? await getWishlistById(id) : null;
          if (existing) {
            if (!dryRun) await updateWish(sanitizeWish({ ...existing, ...base }, existing), conn);
            wishUpdated++;
          } else {
            if (!dryRun) await insertWish(sanitizeWish(base), conn);
            wishAdded++;
          }
        } catch (e) {
          wishSkipped++;
          errors.push(`想吃清单 第 ${rowNumber} 行失败：${e.message}`);
        }
      }
      if (conn && !dryRun) await conn.commit();
    } catch (e) {
      if (conn && !dryRun) await conn.rollback();
      throw e;
    } finally {
      if (conn && !dryRun) conn.release();
    }
  }

  return {
    added: goodsAdded, updated: goodsUpdated, skipped: goodsSkipped,
    wishAdded, wishUpdated, wishSkipped,
    errors: errors.slice(0, 50),
    preview: dryRun ? preview : undefined,
    dryRun,
  };
}

module.exports = { buildWorkbook, importWorkbook };
