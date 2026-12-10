/** Excel 导入导出 */
const express = require('express');
const { uploadExcel } = require('../lib/uploads');
const { buildWorkbook, importWorkbook } = require('../lib/excel');

const router = express.Router();

router.get('/export.xlsx', async (req, res) => {
  try {
    const wb = await buildWorkbook();
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`谷子备份_${stamp}.xlsx`)}`);
    await wb.xlsx.write(res);
    res.end();
  } catch (e) {
    console.error('[export]', e);
    res.status(500).json({ error: `导出失败：${e.message}` });
  }
});

// 导入：?dryRun=1 时只解析不写库，返回预览（将新增/更新/跳过数 + 错误明细）
router.post('/import', uploadExcel.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '请选择 .xlsx 或 .csv 文件' });
  const dryRun = req.query.dryRun === '1' || req.query.dryRun === 'true';
  try {
    res.json(await importWorkbook(req.file.buffer, { dryRun }));
  } catch (e) {
    console.error('[import]', e);
    res.status(500).json({ error: `导入失败：${e.message}` });
  }
});

module.exports = router;
