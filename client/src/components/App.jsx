import { useEffect, useMemo, useRef, useState } from 'react';
import {
  App as AntApp, Avatar, Button, Card, Empty, Input, Layout, Menu, Modal, Space, Tag, Typography,
} from 'antd';
import {
  AppstoreOutlined, ArrowLeftOutlined, BarChartOutlined, HeartOutlined, InboxOutlined,
  MenuOutlined, PlusOutlined, SearchOutlined, SafetyCertificateOutlined, ScanOutlined, SettingOutlined, UserOutlined, LineChartOutlined,
} from '@ant-design/icons';
import { api } from '../api/client';
import { DEFAULT_TYPES, THEMES, money } from '../constants';
import Dashboard from '../pages/Dashboard';
import Cabinet from '../pages/Cabinet';
import GoodsList from '../pages/GoodsList';
import WishList from '../pages/WishList';
import YearReport from '../pages/YearReport';
import Audit from '../pages/Audit';
import AppearanceSettings from '../pages/AppearanceSettings';
import AccountSettings from '../pages/AccountSettings';
import SettingsHub from '../pages/SettingsHub';
import Login from '../pages/Login';
import GoodsForm from '../forms/GoodsForm';
import WishForm from '../forms/WishForm';
import BarcodeScanner from './BarcodeScanner';
import MyPage from './MyPage';
import { useLiquidGlass } from '../hooks/useLiquidGlass';
import Welcome from '../pages/Welcome';

const { Header, Sider, Content } = Layout;

const NAV = [
  { key: 'dashboard', icon: <BarChartOutlined />, label: '看板' },
  { key: 'cabinet', icon: <AppstoreOutlined />, label: '晒柜' },
  { key: 'list', icon: <InboxOutlined />, label: '我的谷子' },
  { key: 'wish', icon: <HeartOutlined />, label: '想吃清单' },
  { key: 'report', icon: <LineChartOutlined />, label: '年度报告' },
  { key: 'audit', icon: <SafetyCertificateOutlined />, label: '数据体检' },
  { key: 'appearance', icon: <SettingOutlined />, label: '外观' },
  { key: 'account', icon: <UserOutlined />, label: '账户' },
];

/* 手机底栏 5 个一级入口（含"添加谷子"主操作，按用户要求保留在底栏） */
const TABS = [
  { key: 'dashboard', icon: <BarChartOutlined />, label: '首页' },
  { key: 'list', icon: <InboxOutlined />, label: '我的谷子' },
  { key: '__add', icon: <PlusOutlined />, label: '添加谷子', add: true },
  { key: 'wish', icon: <HeartOutlined />, label: '想吃清单' },
  { key: 'my', icon: <UserOutlined />, label: '我的' },
];
const MY_ITEMS = [
  { key: 'cabinet', icon: <AppstoreOutlined />, label: '晒柜' },
  { key: 'report', icon: <LineChartOutlined />, label: '年度报告' },
  { key: 'settings', icon: <SettingOutlined />, label: '设置' },
];
/* 我的子页（手机二级页：隐藏顶栏、显示悬浮返回按钮） */
const MY_SUB_VIEWS = ['cabinet', 'report', 'audit', 'appearance', 'account', 'settings'];
/* 一级页面（底部 tab + 搜索）：没有"上一级"，切到这些视图时清空导航栈 */
const ROOT_VIEWS = ['dashboard', 'list', 'wish', 'search', 'my'];

export default function App({ onTheme }) {
  const { message: messageApi } = AntApp.useApp();
  const [boot, setBoot] = useState(null);
  const [authed, setAuthed] = useState(false);
  const [view, setView] = useState('dashboard');
  const [navStack, setNavStack] = useState([]); // 手机二级页导航栈：记录进入子页前的视图
  const [goods, setGoods] = useState([]);
  const [wishes, setWishes] = useState([]);
  const [stats, setStats] = useState(null);
  const [modal, setModal] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 768px)').matches);
  const [globalQuery, setGlobalQuery] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  // 备份列表：账户页展示（30s 轮询）
  const [backups, setBackups] = useState([]);
  const loadBackups = () => api('/api/backups').then(setBackups).catch(() => {});
  useEffect(() => {
    if (!authed) return undefined; // 登录前不打 /api/backups
    loadBackups();
    const t = setInterval(loadBackups, 30000);
    const onBackupDone = () => loadBackups(); // BackupCard 立即备份/删除后实时刷新
    window.addEventListener('gm-backup-done', onBackupDone);
    return () => { clearInterval(t); window.removeEventListener('gm-backup-done', onBackupDone); };
  }, [authed]);
  const doLogout = async () => { try { await api('/api/logout', { method: 'POST' }); location.reload(); } catch (e) { messageApi.error(`退出失败：${e.message}`); } };
  const goBackRef = useRef(null); // 赋值在 goBack 定义之后（见下），供手势回调解引用
  /* ===== 左滑返回手势（Safari/PWA）：模拟 iOS 侧滑返回 ===== */
  const swipeHandlers = useMemo(() => {
    let startX = 0, startY = 0, tracking = false, valid = false;
    return {
      onTouchStart: (e) => {
        if (!isMobile || !navStack.length) return;
        const t = e.touches[0];
        if (t.clientX > 30) return; // 只认左边缘起滑
        startX = t.clientX; startY = t.clientY;
        tracking = true; valid = false;
      },
      onTouchMove: (e) => {
        if (!tracking) return;
        const t = e.touches[0];
        const dx = t.clientX - startX, dy = Math.abs(t.clientY - startY);
        if (!valid) {
          if (dy > 12 && Math.abs(dx) < dy) { tracking = false; return; } // 纵向滑动放弃
          if (dx > 14) valid = true;
        }
        if (valid && e.currentTarget && e.currentTarget.style) {
          const shift = Math.min(80, dx);
          e.currentTarget.style.transform = `translateX(${shift}px)`;
          e.currentTarget.style.opacity = String(1 - shift / 240);
        }
      },
      onTouchEnd: (e) => {
        if (!tracking) return;
        tracking = false;
        const el = e.currentTarget;
        if (el?.style) { el.style.transform = ''; el.style.opacity = ''; }
        const t = e.changedTouches[0];
        if (valid && t.clientX - startX > 80) goBackRef.current?.();
      },
      onTouchCancel: (e) => {
        tracking = false;
        const el = e.currentTarget;
        if (el?.style) { el.style.transform = ''; el.style.opacity = ''; }
      },
    };
  }, [isMobile, navStack.length]);
  /* ===== 左滑返回手势（Safari/PWA）：模拟 iOS 侧滑返回 ===== */
  // 当前是否暗色算法（查 THEMES，覆盖 dark/midnight 及未来暗色套装），
  // 驱动 WebGL 玻璃 tintTone —— 与 main.jsx 的 isDark 同源，避免判定分叉
  const isDarkTheme = THEMES[boot?.settings?.theme]?.algorithm === 'dark';
  // 液态玻璃材质：主题/暗色切换时更新（顶栏与手机底栏共用同一配方）
  // 性能要点（用户反馈卡顿）：
  //  - backdrop: 'auto' 会每帧重绘整页 DOM 当纹理，手机上代价极高；
  //    改为指向壁纸层（CSS 背景图 → 静态纹理），帧开销降一个数量级；
  //  - live: false 关闭逐帧重绘，只在滚动/resize/交互时刷新；
  //  - maxDpr 1.5 限制渲染分辨率（2.0 在 3x 屏上像素量翻倍）；
  //  - 无壁纸时 backdrop 仍为 'auto'（需要真实页面内容），但 live:false + maxDpr 已显著降开销。
  const hasWallpaper = Boolean(boot?.settings?.dashboard?.wallpaper);
  const glassMaterial = useMemo(() => ({
    material: {
      refraction: 84,
      dispersion: 2.0,
      rim: 0.24,
      hairline: 0.92,
      // 审查修正②：v2 shader 的 frost/tint 是材质参数（顶层 frost 只在
      // fallback CSS 路径生效，WebGL 模式下完全无效）——放这里才真正出磨砂感。
      // 注意 tintTone 不在 DEFAULT_MATERIAL_V2 内：放 material 会被
      // makeMaterialV2 抛 TypeError → LiquidGlass 构造失败 → 玻璃静默降级
      // （审查 agent 实跑确认），故 tintTone 必须放顶层 options。
      frost: 0.32,
      tint: 0.42,
    },
    // 顶层 tint/tintTone 属于 surface 级参数（SURFACE_KEYS），逐玻璃面生效
    tintTone: isDarkTheme ? 'dark' : 'light',
    /* 审查修正②（核心）：折射要有"内容从玻璃下滑过"才看得见。旧配置
       backdrop 只采样壁纸层 + live:false 永不重绘 —— 壁纸在玻璃内外一模一样，
       玻璃面毫无折射痕迹，看起来就是条透明带（用户："没有真正液态玻璃效果"）。
       现改为壁纸存在时 wallpaper+遮罩打底、auto 补绘页面内容；
       无壁纸时纯 auto（重绘页面本身）。未设 live —— 静止时帧循环不跑；
       滚动/交互时库内置 scroll listener 自动 wake 重采样，静止零开销。 */
    backdrop: hasWallpaper ? ['.app-wallpaper', '.app-wallpaper-mask', 'auto'] : 'auto',
    maxDpr: 1.5,
  }), [isDarkTheme, hasWallpaper]);
  const topbarGlassRef = useLiquidGlass(glassMaterial);
  const tabbarGlassRef = useLiquidGlass(glassMaterial);

  // 按需刷新：避免每次小改动都并发拉 3 个接口。默认只刷当前视图需要的数据。
  // 401（未登录）不吞：切回登录页，其余错误照旧静默
  const refresh = async (scope = 'all') => {
    const tasks = [];
    if (scope === 'all' || scope === 'goods') tasks.push(api('/api/goods').then(setGoods).catch((e) => { if (e.message === '未登录') { setAuthed(false); return; } }));
    if (scope === 'all' || scope === 'wishlist') tasks.push(api('/api/wishlist').then(setWishes).catch((e) => { if (e.message === '未登录') { setAuthed(false); return; } }));
    if (scope === 'all' || scope === 'stats') tasks.push(api('/api/stats').then(setStats).catch((e) => { if (e.message === '未登录') { setAuthed(false); return; } }));
    await Promise.all(tasks);
  };

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = (e) => setIsMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    api('/api/bootstrap')
      .then((b) => {
        setBoot(b);
        onTheme({ key: b.settings.theme, customColor: b.settings.customColor || '' });
        setAuthed(b.authed || !b.authRequired);
        if (b.authed || !b.authRequired) refresh('all');
      })
      .catch((e) => messageApi.error(e.message));
  }, []);

  // 全局键盘快捷键：n=添加谷子，/=进全局搜索，Esc=关闭弹窗与扫码
  useEffect(() => {
    const onKey = (e) => {
      if (!boot || !authed) return;
      const tag = (e.target.tagName || '').toLowerCase();
      const editing = tag === 'input' || tag === 'textarea' || e.target.isContentEditable;
      if (e.key === 'Escape') { setModal(null); setScannerOpen(false); return; }
      if (editing) return;
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); setModal({ type: 'goods' }); }
      else if (e.key === '/') { e.preventDefault(); navigate('search'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [boot, authed]);

  if (!boot) return <div className="loading"><Empty description="加载中…" /></div>;

  if (!authed) {
    return <Login title={boot.settings.title} onLogin={() => { setAuthed(true); refresh('all'); }} />;
  }
  const types = boot.settings.types?.length ? boot.settings.types : DEFAULT_TYPES;
  if (!boot.settings.onboardingCompleted) {
    return <Welcome types={types} onComplete={(s, authRequired) => setBoot((b) => ({ ...b, settings: s, authRequired }))} />;
  }

  const d = boot.settings.dashboard || {};
  const dark = THEMES[boot.settings.theme]?.algorithm === 'dark';
  const onSaved = (s) => { setBoot((b) => ({ ...b, settings: s })); onTheme({ key: s.theme, customColor: s.customColor || '' }); };

  const wallpaper = d.wallpaper ? <>
    <div className="app-wallpaper" style={{ backgroundImage: `url("${d.wallpaper}")`, filter: `blur(${d.wallpaperBlur || 0}px)` }} />
    <div className="app-wallpaper-mask" style={{ background: `rgba(${dark ? '0, 0, 0' : '255, 255, 255'}, ${(d.wallpaperMask ?? 0) / 100})` }} />
  </> : null;

  const openGoods = () => setModal({ type: 'goods' });
  // 统一跳转入口：进入二级页前把当前视图压栈；切回一级页面则清空栈
  const navigate = (to) => {
    if (to === view) return;
    setNavStack((st) => (ROOT_VIEWS.includes(to) ? [] : [...st, view]));
    setView(to);
  };
  // 返回上一级：弹出栈顶视图；栈空时回"我的"
  const goBack = () => {
    const back = navStack[navStack.length - 1] || 'my';
    setNavStack((st) => st.slice(0, -1));
    setView(back); // setView 与 setNavStack 在同一处理器内完成
  };
  goBackRef.current = goBack; // 每次渲染更新（供左滑手势解引用）

  const onNavClick = ({ key }) => {
    if (key === '__add') { openGoods(); return; } // 底栏"添加谷子"直接弹表单
    navigate(key);
  };
  // 我的谷子/想吃清单在搜索时的激活态：搜索结果页归到"我的谷子"tab
  const activeTab = view === 'search' ? 'list' : MY_SUB_VIEWS.includes(view) ? 'my' : view;
  /* 手机二级页（"我的"子页）标记：Header 整条不渲染、返回按钮改固定悬浮 */
  const inMySub = MY_SUB_VIEWS.includes(view);
  const pageContent = view === 'dashboard' ? <Dashboard stats={stats} dashboard={d} onAdd={openGoods} />
    : view === 'list' ? <GoodsList types={types} query={globalQuery} settings={boot.settings} onSettingsChange={(s2) => setBoot((b) => ({ ...b, settings: { ...b.settings, ...s2 } }))} onEdit={(g) => setModal({ type: 'goods', item: g })} />
      : view === 'wish' ? <WishList wishes={wishes} onAdd={() => setModal({ type: 'wish' })} onEdit={(w) => setModal({ type: 'wish', item: w })} onRefresh={() => refresh('all')} />
        : view === 'cabinet' ? <Cabinet goods={goods} onEdit={(g) => setModal({ type: 'goods', item: g })} onRefresh={() => refresh('goods')} />
          : view === 'report' ? <YearReport goods={goods} wishes={wishes} theme={THEMES[boot.settings.theme] || THEMES.pink} />
            : view === 'audit' ? <Audit onEdit={(g) => setModal({ type: 'goods', item: g })} />
            : view === 'appearance' ? <AppearanceSettings settings={boot.settings} types={types} onSaved={onSaved} onTheme={onTheme} onLogout={authed ? doLogout : undefined} />
            : view === 'account' ? <AccountSettings backups={backups} onAuthRequired={(authRequired) => setBoot((b) => ({ ...b, authRequired }))} onLogout={authed ? doLogout : undefined} />
            : view === 'settings' ? <SettingsHub onNav={onNavClick} />
            : <MyPage items={MY_ITEMS} onNav={onNavClick} />;

  /* 全局搜索：谷子 + 想吃清单 分组展示（手机顶栏搜索框入口） */
  const gq = globalQuery.trim().toLowerCase();
  const hitGoods = gq ? goods.filter((g) => !g.deletedAt && [g.name, g.character, g.ip, g.series, g.barcode, g.note, (g.tags || []).join(' ')].join(' ').toLowerCase().includes(gq)) : [];
  const hitWishes = gq ? wishes.filter((w) => [w.name, w.ip, w.character, w.note].join(' ').toLowerCase().includes(gq)) : [];
  const searchView = <div className="search-results">
    <Typography.Title level={3}>搜索结果<span className="search-kw">“{globalQuery}”</span></Typography.Title>
    <Card title={`谷子（${hitGoods.length}）`} className="settings-card">
      {hitGoods.length ? hitGoods.slice(0, 20).map((g) => <div className="recent-row" key={g.id} onClick={() => { setModal({ type: 'goods', item: g }); }}>
        <Avatar shape="square" className="recent-avatar" src={g.photos?.[0]}>谷</Avatar>
        <span>{g.name}<small>{g.character} · {g.ip}</small></span>
        <Tag color={g.status === '在库' ? 'success' : 'gold'}>{g.status}</Tag>
      </div>) : <Typography.Text type="secondary">没有匹配的谷子</Typography.Text>}
    </Card>
    <Card title={`想吃清单（${hitWishes.length}）`} className="settings-card">
      {hitWishes.length ? hitWishes.slice(0, 20).map((w) => <div className="recent-row" key={w.id} onClick={() => navigate('wish')}>
        <Avatar shape="square" className="recent-avatar">谷</Avatar>
        <span>{w.name}<small>{w.character} · {w.ip}</small></span>
        <Tag>{money(w.price)}</Tag>
      </div>) : <Typography.Text type="secondary">没有匹配的想吃记录</Typography.Text>}
    </Card>
    {!hitGoods.length && !hitWishes.length && <Empty description="什么都没找到，换个关键词试试" />}
  </div>;

  const content = view === 'search' ? searchView : pageContent;

  return <Layout className={d.wallpaper ? 'app-layout has-wallpaper' : 'app-layout'}>
    {wallpaper}
    {!isMobile && <Sider collapsed={collapsed} trigger={null}>
      <div className="brand">
        <Avatar className="brand-avatar">谷</Avatar>
        {!collapsed && <span>{boot.settings.title}</span>}
      </div>
      <Menu mode="inline" selectedKeys={[view]} onClick={onNavClick} items={NAV} style={{ background: 'transparent' }} />
    </Sider>}
    <Layout className="app-main">
      <div className="content-scroll" {...swipeHandlers}>
        {/* 手机"我的"页与二级页（cabinet/report/audit/appearance/account/settings）：
            顶栏无内容仍占高度形成空玻璃横条，整条不渲染 Header（用户反馈：去掉半透明玻璃条）；
            二级页的返回按钮移到下方固定悬浮，不再依赖顶栏（桌面端 Header 保留不变） */}
        {!(isMobile && (view === 'my' || inMySub)) && <Header ref={topbarGlassRef} className="topbar">
          {/* 搜索框只在列表型页面显示；"我的"和二级页隐藏 */}
          {isMobile && !MY_SUB_VIEWS.includes(view) && view !== 'my'
            ? <Input.Search
                allowClear
                size="large"
                className="mobile-global-search"
                value={globalQuery}
                placeholder="搜索谷子、想吃清单…"
                onChange={(e) => { setGlobalQuery(e.target.value); if (e.target.value) navigate('search'); else if (view === 'search') navigate('list'); }}
                onSearch={(v) => { if (v) navigate('search'); }}
              />
            : null}
          {!isMobile && <Button
            type="text"
            icon={<MenuOutlined />}
            aria-label="菜单"
            onClick={() => setCollapsed(!collapsed)}
          />}
          {!isMobile && <Space className="global-search">
            <Input.Search
              allowClear
              size="large"
              value={globalQuery}
              placeholder="搜索谷子任意信息"
              onChange={(e) => setGlobalQuery(e.target.value)}
              onSearch={() => navigate('list')}
            />
            <Button icon={<ScanOutlined />} size="large" onClick={() => setScannerOpen(true)}>扫码搜索</Button>
          </Space>}
          {!isMobile && <Space className="topbar-actions">
            <Tag color="success">本地数据已同步</Tag>
            <Button type="primary" icon={<PlusOutlined />} onClick={openGoods}>添加谷子</Button>
          </Space>}
        </Header>}
        <Content className={`content${isMobile && view === 'my' ? ' my-content' : isMobile && inMySub ? ' mobile-sub' : ''}`}>{content}</Content>
      </div>
      {/* 手机二级页：液态玻璃返回按钮固定悬浮（fixed，与顶栏解耦、留出状态栏空间），回到上一级 */}
      {isMobile && inMySub && <Button
        type="text"
        icon={<ArrowLeftOutlined />}
        aria-label="返回"
        className="glass-float-back"
        onClick={goBack}
      />}
      {/* 手机端底部液态玻璃导航：选中项背后浮起滑动玻璃胶囊（iOS 26 原生手感） */}
      {isMobile && <nav ref={tabbarGlassRef} className="glass-tabbar" aria-label="主导航">
        {/* 滑动胶囊指示器：left/width 由选中项索引与数量计算，transition 产生滑动动画 */}
        <span
          className="tab-pill"
          aria-hidden="true"
          style={(() => {
            // 定位数学（审查修正）：绝对定位子元素的 % 按 padding-box 计算，
            // 而按钮 flex:1 按 content-box —— 两者基准差 16px（左右各 8px padding）。
            // 用 (100% - 16px)/n 对齐按钮实际宽度，left 用同基准累加，避免第 5 格溢出。
            const idx = Math.max(0, TABS.findIndex((t) => t.key === activeTab));
            const n = TABS.length;
            return {
              width: `calc((100% - 16px) / ${n} - 8px)`,
              left: `calc(8px + (100% - 16px) / ${n} * ${idx} + 4px)`,
              transform: 'none',
            };
          })()}
        />
        {TABS.map((n) => <button
          key={n.key}
          type="button"
          className={activeTab === n.key && !n.add ? 'tab-on' : n.add ? 'tab-add' : ''}
          aria-current={activeTab === n.key && !n.add ? 'page' : undefined}
          aria-label={n.add ? '添加谷子' : n.label}
          onClick={() => onNavClick({ key: n.key })}
        >{n.icon}{!n.add && <span>{n.label}</span>}</button>)}
      </nav>}
    </Layout>
    <GoodsForm open={modal?.type === 'goods'} initial={modal?.item} types={types} onClose={() => setModal(null)} onSaved={() => { setModal(null); refresh('goods'); refresh('stats'); }} onConflictEdit={async (c) => { setModal(null); try { const full = await api(`/api/goods/${c.id}`); setModal({ type: 'goods', item: full }); } catch (_) { setModal({ type: 'goods', item: c }); } }} onDeleted={() => { refresh('goods'); refresh('stats'); }} />
    <WishForm open={modal?.type === 'wish'} initial={modal?.item} types={types} onClose={() => setModal(null)} onSaved={() => { setModal(null); refresh('wishlist'); }} />
    <BarcodeScanner open={scannerOpen} onClose={() => setScannerOpen(false)} onDetected={(value) => { setGlobalQuery(value); navigate('list'); setScannerOpen(false); }} />
  </Layout>;
}
