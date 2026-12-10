/** 图片上传与看板统计 */
const express = require('express');
const { uploadImg, saveImageFile } = require('../lib/uploads');
const { computeStats } = require('../lib/stats');
const { UPLOAD_LIMITS } = require('../config');

const router = express.Router();

router.post('/upload', uploadImg.array('files', UPLOAD_LIMITS.maxImageFiles || 10), async (req, res) => {
  try {
    const urls = [];
    for (const f of (req.files || [])) urls.push(await saveImageFile(f.buffer, f.mimetype));
    if (!urls.length) return res.status(400).json({ error: '没有收到图片' });
    res.json({ urls });
  } catch (e) {
    console.error('[upload]', e);
    res.status(500).json({ error: `图片处理失败：${e.message}` });
  }
});

router.get('/stats', async (req, res) => res.json(await computeStats()));

module.exports = router;
