import JsBarcode from 'jsbarcode';

/**
 * 生成条码 SVG 并打印。
 *
 * iOS Safari 兼容说明（为什么不用 window.open）：
 * - window.open 打印方案在 iOS Safari 上被弹窗拦截器拦（尤其异步时序后），
 *   表现为"点击打印没反应"；iframe 方案在同页内完成，iOS 可靠。
 * - jsbarcode 3.x 是纯 CJS 包，format:'auto' 打包后取不到格式原型会报
 *   "options[format] is not a function"，显式用 CODE128；先在主文档隐藏节点
 *   渲染再序列化注入，避免直接操作弹窗 document。
 */
export function printBarcode(goods, onError) {
  const name = String(goods.name || '').replace(/[<&>"]/g, '');
  let barcodeHtml;
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, goods.barcode, { format: 'CODE128', displayValue: true, height: 70, margin: 8 });
    barcodeHtml = new XMLSerializer().serializeToString(svg);
  } catch (e) { onError?.(e); return; }

  // 隐藏 iframe：srcdoc 写入打印页，onload 后调 print()——同页完成，iOS 不拦
  const old = document.getElementById('gm-print-frame');
  if (old) old.remove();
  const frame = document.createElement('iframe');
  frame.id = 'gm-print-frame';
  frame.setAttribute('title', 'print');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>打印条码 - ${name}</title><style>
    @media print { body { margin: 0; } }
    body { font-family: Arial, sans-serif; text-align: center; padding: 28px; }
    svg { max-width: 100%; height: auto; } h2 { font-size: 18px; margin: 8px 0; }
  </style></head><body><h2>${name}</h2>${barcodeHtml}</body></html>`;
  document.body.appendChild(frame);
  frame.addEventListener('load', () => {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } catch (e) { onError?.(e); }
  });
}
