import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App as AntApp, ConfigProvider, theme as antdTheme } from 'antd';
import App from './components/App';
import { THEMES, buildCustomTheme } from './constants';
import './styles/index.css';

/** 主题需要跟随后端设置动态切换，因此 ConfigProvider 必须包在最外层 */
function Root() {
  // themeKey + customColor（theme=custom 时用户任选的 hex）
  const [theme, setTheme] = useState({ key: 'pink', customColor: '' });
  const t = theme.key === 'custom' ? buildCustomTheme(theme.customColor) : (THEMES[theme.key] || THEMES.pink);
  const isDark = t.algorithm === 'dark';

  // 把主题变量注入 CSS 自定义属性：index.css 里所有自定义颜色只引用变量，
  // 切换主题（含暗色算法）时全局生效，不再有硬编码残留。
  useEffect(() => {
    const vars = isDark ? (t.darkVars || t.vars) : t.vars;
    const root = document.documentElement;
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(`--gm-${k}`, v);
    // 给 CSS 一个暗色钩子：液态玻璃的填充色在暗色算法下要换成深色半透明
    root.dataset.gmDark = isDark ? 'dark' : 'light';
    // PWA 状态栏底色跟随主题（index.html 里的静态值只在首屏生效）
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? (vars.tint1 || '#141418') : t.colorPrimary);
  }, [t, isDark]);

  return <ConfigProvider theme={{
    algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: { colorPrimary: t.colorPrimary, borderRadius: 8 },
  }}>
    <AntApp>
      <App onTheme={setTheme} />
    </AntApp>
  </ConfigProvider>;
}

createRoot(document.getElementById('root')).render(<Root />);

// PWA：注册 service worker（生产环境，HTTPS 或 localhost 下生效）
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('[sw] 注册失败：', e.message));
  });
}
