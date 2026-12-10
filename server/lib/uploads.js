/**
 * 图片上传：内存接收 → （装了 sharp 就转 webp）→ 落盘到 uploads/。
 * sharp 是可选依赖，缺失时保存原图，功能不受影响。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { UPLOAD_DIR, UPLOAD_LIMITS } = require('../config');

let sharp = null;
try { sharp = require('sharp'); } catch (_) { /* optional */ }

const IMG_MIME_EXT = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif',
  'image/webp': '.webp', 'image/avif': '.avif', 'image/bmp': '.bmp',
};

const uploadImg = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: UPLOAD_LIMITS.maxImageMb * 1024 * 1024,
    files: UPLOAD_LIMITS.maxImageFiles,
  },
  fileFilter: (req, file, cb) => {
    if (IMG_MIME_EXT[file.mimetype]) return cb(null, true);
    cb(new Error('只支持上传图片（jpg/png/gif/webp 等）'));
  },
});

const uploadExcel = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOAD_LIMITS.maxExcelMb * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.(xlsx|xlsm|csv)$/i.test(file.originalname) ||
      file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      file.mimetype === 'text/csv' || file.mimetype === 'text/plain';
    cb(ok ? null : new Error('只支持 .xlsx / .csv 文件'), ok);
  },
});

function mimeFromImageExtension(ext) {
  return IMG_MIME_EXT[String(ext || '').toLowerCase()] || 'image/png';
}

async function saveImageFile(buf, mimetype) {
  const base = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
  // gif 有动画，交给 sharp 会丢帧，直接存原图
  if (sharp && mimetype !== 'image/gif') {
    const out = await sharp(buf).rotate()
      .resize({ width: UPLOAD_LIMITS.imageMaxSize, height: UPLOAD_LIMITS.imageMaxSize, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: UPLOAD_LIMITS.imageQuality })
      .toBuffer();
    const name = `${base}.webp`;
    fs.writeFileSync(path.join(UPLOAD_DIR, name), out);
    return `/uploads/${name}`;
  }
  const name = base + (IMG_MIME_EXT[mimetype] || '.bin');
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return `/uploads/${name}`;
}

/** 删除记录时顺手清理它的本地图片；外链图片不受影响 */
function unlinkUpload(url) {
  if (typeof url === 'string' && url.startsWith('/uploads/')) {
    fs.unlink(path.join(UPLOAD_DIR, path.basename(url)), () => {});
  }
}

module.exports = {
  uploadImg,
  uploadExcel,
  saveImageFile,
  unlinkUpload,
  mimeFromImageExtension,
  sharpEnabled: () => !!sharp,
};
