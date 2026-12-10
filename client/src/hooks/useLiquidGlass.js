import { useCallback, useEffect, useRef, useState } from 'react';
import { LiquidGlass } from 'apple-liquid-glass-webgl';

/**
 * 液态玻璃 hook：WebGL2 真折射（apple-liquid-glass-webgl）+ 果冻按压/照亮
 * 动效层（移植自 xiaofangstudio/liquid-glass-web，纯 CSS/JS，全平台可用）。
 *
 * 折射引擎选型说明：
 * - liquid-glass-web 的 SVG feDisplacementMap 折射仅 Chromium 支持，
 *   iOS Safari 会静默降级为平 blur；apple-liquid-glass-webgl 的 WebGL2
 *   SDF 折射在 Safari 15+ 完整可用。故折射保留 WebGL，动效层移植本项目。
 *
 * 果冻按压（参数逐字取自 liquid-glass-web docs-算法与参数.md）：
 * - 按下 scale(1.05, 0.93) 压扁下陷 + 底部内阴影（"被按瘪"而非缩小）；
 * - 按住拖动时 transform-origin 反侧偏移 30%，朝指针方向局部鼓出；
 * - 松手 springEase(t)=1−e^(−5t)·cos(9t) 弹簧回弹 500ms；
 * - 按压照亮半径 700px 内的兄弟玻璃面（.lit-glow 受光层，soft-light 混合）。
 */

const SPRING_DUR = 500;

function springEase(t) { return 1 - Math.exp(-5 * t) * Math.cos(9 * t); }

/**
 * 果冻回弹动画（WAAPI + border-radius 微调组合）。
 *
 * 背景（用户反馈：回弹时液态玻璃不跟随变形）：rAF 手改 el.style.transform 时，
 * 浏览器把元素提升为合成层、逐帧复用同一纹理，backdrop-filter（WebGL 折射面）
 * 不会每帧重采样，玻璃看起来"没动"。两条务实修正叠加：
 *
 * 1. Web Animations API（el.animate()）：由浏览器合成器逐帧提交 transform，
 *    每帧都会使包含 backdrop-filter 的层失效并重采样折射区域，
 *    比 rAF 手动改 style 更可靠地触发玻璃重绘。
 * 2. 回弹期间同步微调 border-radius（999px → 92% → 999px 的"果冻晃动"）：
 *    即便个别浏览器对 transform 合成层仍跳过 backdrop 重采样，
 *    border-radius 改动直接作用于盒模型/裁剪形状，玻璃形状本身在动——
 *    用户看到玻璃"晃了一下"，这正是果冻效果的本意（兜底方案）。
 */
function jellyBack(el, from) {
  if (el.getAnimations) {
    // 结束态与按压态一致：回弹即从按压形变回到 scale(1,1)
    const to = 1 - from; // k 从 from 衰减到 0 时的对应 scale
    const anim = el.animate([
      { transform: el.style.transform || `scale(1.05, 0.93)`, borderRadius: '999px' },
      { transform: `scale(${1.05 * to + 1 * from}, ${0.93 * to + 1 * from})`, borderRadius: '92%' },
      { transform: 'scale(1, 1)', borderRadius: '999px' },
    ], { duration: SPRING_DUR, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' });
    anim.onfinish = () => {
      el.style.transform = '';
      el.style.transformOrigin = '';
      el.style.borderRadius = '';
      anim.cancel(); // 清除 forwards 占位，交还 CSS（.glass-float-back 等）控制
    };
  } else {
    // 降级：无 WAAPI 的旧环境沿用 rAF springEase，并同步晃 border-radius
    const start = performance.now();
    el.style.transformOrigin = '50% 50%';
    const step = (now) => {
      const t = Math.min(1, (now - start) / SPRING_DUR);
      const k = from * (1 - springEase(t));
      if (k < 0.002) {
        el.style.transform = '';
        el.style.borderRadius = '';
        return;
      }
      el.style.transform = `scale(${1.05 * (1 - k) + k}, ${0.93 * (1 - k) + k})`;
      // 果冻晃动兜底：回弹前半程玻璃形状本身摆动（999px→92%→999px）
      el.style.borderRadius = `${999 * (1 - Math.sin(t * Math.PI) * 0.3)}px`;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

/** 照亮半径内的其他玻璃面（受光层朝向光源、距离线性衰减） */
function illuminate(srcEl, cx, cy, radius, base) {
  document.querySelectorAll('.lit-glow').forEach((glow) => {
    const host = glow.parentElement;
    if (!host || host === srcEl) return;
    const r = host.getBoundingClientRect();
    const d = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy);
    const intensity = base * Math.max(0, 1 - d / radius);
    if (intensity > 0.02) {
      glow.style.setProperty('--lx', `${((cx - r.left) / r.width) * 100}%`);
      glow.style.setProperty('--ly', `${((cy - r.top) / r.height) * 100}%`);
      glow.style.opacity = intensity.toFixed(2);
    } else {
      glow.style.opacity = '0';
    }
  });
}

export function useLiquidGlass(options) {
  const ref = useRef(null);
  // 元素挂载状态：Header 条件渲染卸载/重建（如手机'我的'页）后触发重绑
  const [attached, setAttached] = useState(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const setRef = useCallback((el) => {
    ref.current = el;
    setAttached(Boolean(el));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || !attached) return undefined;

    // WebGL 真折射（无 WebGL2 时库自动回退 CSS backdrop-filter）
    let glass = null;
    try {
      glass = new LiquidGlass(el, optionsRef.current);
    } catch (e) {
      console.warn('[liquid-glass] 初始化失败，回退 CSS 玻璃:', e?.message);
    }

    // ---- 果冻按压 + 照亮（pointer events，全平台）----
    // 无障碍：prefers-reduced-motion 下跳过果冻/照亮动效（HIG motion.md：
    // 动效可关闭且不是唯一信息载体；折射本身保留，只关交互动画）
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const glow = document.createElement('div');
    glow.className = 'lit-glow';
    if (!reduceMotion) el.appendChild(glow);

    let pressing = false;
    let pressK = 0;          // 当前压扁强度（拖动距离换算）
    let originClient = null; // 按下时的指针位置

    const down = (e) => {
      // 输入控件内按压不触发果冻变形（打字时顶栏不应跟着下陷）；
      // reduceMotion 下不播放动效
      if (reduceMotion || e.target.closest('input, textarea, select')) return;
      // 审查修正：底栏内按下时，果冻变形只交给按钮自身的 :active（iOS 只压被按项），
      // 整条栏不跟着缩放——否则按钮 scale(.92) + 栏 scale(1.05,.93) + 图标 scale(1.08) 三重叠加会抖。
      if (el.classList.contains('glass-tabbar')) return;
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      pressing = true;
      originClient = { x: e.clientX, y: e.clientY };
      el.style.transformOrigin = '50% 50%';
      el.style.transform = 'scale(1.05, 0.93)';
      el.style.boxShadow = '0 2px 4px rgba(0,0,0,0.3), inset 0 8px 18px rgba(0,0,0,0.22)';
      illuminate(el, e.clientX, e.clientY, 700, 0.9);
    };
    const move = (e) => {
      if (!pressing || !originClient) return;
      const dx = e.clientX - originClient.x;
      const dy = e.clientY - originClient.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 2) return;
      const ux = dx / dist, uy = dy / dist;
      // transform-origin 反侧偏移 30% → 指针那半边鼓得多（局部拉伸）
      el.style.transformOrigin = `${50 - ux * 30}% ${50 - uy * 30}%`;
      pressK = Math.min(0.14, dist / 900);
      el.style.transform = `translate(${ux * pressK * 26}px, ${uy * pressK * 26}px) scale(${1.05 * (1 + pressK)}, ${0.93 * (1 + pressK * 0.75)})`;
      illuminate(el, e.clientX, e.clientY, 700, 0.9);
    };
    const up = (e) => {
      if (!pressing) return;
      try { el.releasePointerCapture(e.pointerId); } catch (_) {}
      pressing = false;
      jellyBack(el, pressK);
      pressK = 0;
      el.style.boxShadow = '';
      illuminate(el, -9999, -9999, 0, 0); // 熄灭全部受光层
    };
    const cancel = up;

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('lostpointercapture', cancel);

    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
      glow.remove();
      try { glass?.destroy(); } catch (_) { /* 已销毁 */ }
    };
  }, [attached]);

  // options 变化（如主题切换）→ 合并更新材质
  useEffect(() => {
    const glass = ref.current && LiquidGlass.from(ref.current);
    if (glass && options) glass.update(options);
  }, [options]);

  return setRef;
}
