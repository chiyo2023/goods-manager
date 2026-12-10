import { useMemo, useRef, useState } from 'react';
import { App as AntApp, Button, Card, Col, Descriptions, Row, Select, Space, Statistic, Tag, Tooltip, Typography } from 'antd';
import { CameraOutlined } from '@ant-design/icons';
import TrendCard from '../components/TrendCard';
import { ACHIEVEMENTS, money } from '../constants';

const qty = (g) => g.quantity || 1;

/** 汇总某一年的收藏数据 */
function buildYear(goods, y) {
  const items = goods.filter((g) => (g.purchaseDate || '').startsWith(y) && !g.deletedAt);
  const months = Array.from({ length: 12 }, (_, i) => {
    const key = `${y}-${String(i + 1).padStart(2, '0')}`;
    const mi = items.filter((g) => (g.purchaseDate || '').startsWith(key));
    return {
      month: key,
      count: mi.reduce((s, g) => s + qty(g), 0),
      amount: mi.reduce((s, g) => s + (g.price || 0) * qty(g), 0),
    };
  });

  const ipCount = {};
  for (const g of items) {
    const k = (g.ip || '未填写').trim() || '未填写';
    ipCount[k] = (ipCount[k] || 0) + qty(g);
  }
  const ips = Object.entries(ipCount).sort((a, b) => b[1] - a[1]);
  const top = items.reduce((best, g) => ((g.price || 0) * qty(g) > (best ? (best.price || 0) * qty(best) : -1) ? g : best), null);
  const count = items.reduce((s, g) => s + qty(g), 0);
  const amount = items.reduce((s, g) => s + (g.price || 0) * qty(g), 0);

  // 回血：该年已出谷子的售出金额合计（新字段 soldPrice）
  const soldItems = items.filter((g) => g.status === '已出' && g.soldDate && g.soldDate.startsWith(y));
  const recovered = soldItems.reduce((s, g) => s + (g.soldPrice || 0) * qty(g), 0);
  const net = Math.round((amount - recovered) * 100) / 100;

  return {
    count,
    amount: Math.round(amount * 100) / 100,
    recovered: Math.round(recovered * 100) / 100,
    net,
    months,
    ips,
    top,
    types: new Set(items.map((g) => g.type).filter(Boolean)).size,
    activeMonths: months.filter((m) => m.count > 0).length,
    topShare: count ? (ips[0]?.[1] || 0) / count : 0,
  };
}

const diff = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
const trendText = (cur, prev, unit) => (prev
  ? `较去年 ${diff(cur, prev) >= 0 ? '+' : ''}${diff(cur, prev)}%${unit || ''}`
  : '去年没有记录');

/** 用 canvas 自绘一张分享卡（750×1000，适配手机屏宽），不依赖 html2canvas */
function renderShareCard(year, cur, prev, unlocked, peak, theme) {
  const W = 750, H = 1000;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  // 背景与主色跟随当前主题（分享卡是对外门面，不能固定洋红）
  const accent = theme?.vars?.accent || '#d94675';
  const tint1 = theme?.vars?.tint1 || '#fff0f4';
  const tint2 = theme?.vars?.tint2 || '#f1eafa';
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, tint1); bg.addColorStop(1, tint2);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = accent;
  ctx.font = 'bold 64px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`${year} 年度吃谷报告`, 48, 110);

  ctx.fillStyle = '#666';
  ctx.font = '28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('回看这一年，你到底吃掉了多少心动', 48, 160);

  // 四个核心数字
  const stats = [
    ['年度入手', `${cur.count} 件`],
    ['年度花费', money(cur.amount)],
    ['最贵单笔', cur.top ? `${cur.top.name}` : '暂无'],
    ['最爱 IP', cur.ips[0]?.[0] || '暂无'],
  ];
  stats.forEach(([label, value], i) => {
    const x = 48 + (i % 2) * 340, y = 220 + Math.floor(i / 2) * 130;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.roundRect(x, y, 320, 110, 16); ctx.fill();
    ctx.fillStyle = '#999'; ctx.font = '24px sans-serif'; ctx.fillText(label, x + 20, y + 40);
    ctx.fillStyle = '#333'; ctx.font = 'bold 30px sans-serif';
    ctx.fillText(String(value).slice(0, 14), x + 20, y + 85);
  });

  // 月度条形（简易 12 根）
  const maxC = Math.max(1, ...cur.months.map((m) => m.count));
  cur.months.forEach((m, i) => {
    const bx = 48 + i * 55, bh = (m.count / maxC) * 150;
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.roundRect(bx, 620 - bh, 36, Math.max(4, bh), 6); ctx.fill();
    ctx.fillStyle = '#999'; ctx.font = '20px sans-serif';
    ctx.fillText(String(i + 1), bx + 12, 650);
  });
  ctx.fillStyle = '#666'; ctx.font = '24px sans-serif'; ctx.fillText('逐月入手', 48, 700);

  // 成就
  ctx.fillText(`年度成就 ${unlocked.length} / ${ACHIEVEMENTS.length}`, 48, 760);
  unlocked.slice(0, 8).forEach((a, i) => {
    const x = 48 + (i % 4) * 165, y = 790 + Math.floor(i / 4) * 70;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.roundRect(x, y, 150, 56, 12); ctx.fill();
    ctx.font = '26px sans-serif'; ctx.fillText('🏆', x + 12, y + 38);
    ctx.fillStyle = '#333'; ctx.font = 'bold 22px sans-serif';
    ctx.fillText(a.name, x + 48, y + 36);
  });

  ctx.fillStyle = '#bbb'; ctx.font = '22px sans-serif';
  ctx.fillText('来自「谷仓」二次元谷子管理看板', 48, H - 40);
  return canvas;
}

export default function YearReport({ goods, wishes, title, theme }) {
  const { message: messageApi } = AntApp.useApp();
  const cardRef = useRef(null);
  const [exporting, setExporting] = useState(false);
  const years = useMemo(() => {
    const s = new Set(goods.map((g) => (g.purchaseDate || '').slice(0, 4)).filter(Boolean));
    return [...s].sort().reverse();
  }, [goods]);

  const [year, setYear] = useState(years[0] || String(new Date().getFullYear()));
  const cur = buildYear(goods, year);
  const prev = buildYear(goods, String(Number(year) - 1));

  // 注：wishlist 无 purchaseDate；「拔草」后记录已删除，这里统计的是当年新建的想吃条目
  const wishAdded = wishes.filter((w) => (w.createdAt || '').startsWith(year)).length;
  const unlocked = ACHIEVEMENTS.filter((a) => a.test(cur));
  const peak = [...cur.months].sort((a, b) => b.count - a.count)[0];

  const exportImage = async () => {
    setExporting(true);
    try {
      const canvas = renderShareCard(year, cur, prev, unlocked, peak, theme);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `谷仓年度报告_${year}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
      messageApi.success('分享图已生成');
    } catch (e) {
      messageApi.error(`生成失败：${e.message}`);
    } finally { setExporting(false); }
  };

  return <>
    <div className="page-heading">
      <div>
        <Typography.Title level={2}>年度报告</Typography.Title>
        <Typography.Text type="secondary">回看这一年，你到底吃掉了多少心动</Typography.Text>
      </div>
      <Space>
        <Button icon={<CameraOutlined />} loading={exporting} onClick={exportImage}>保存为图片</Button>
        <Select value={year} onChange={setYear} style={{ minWidth: 140 }} options={years.map((y) => ({ value: y, label: `${y} 年` }))} />
      </Space>
    </div>

    <Row gutter={[16, 16]}>
      <Col xs={24} sm={12} lg={6}>
        <Card><Statistic title="年度入手" value={cur.count} suffix="件" />
          <Typography.Text type="secondary">{trendText(cur.count, prev.count)}</Typography.Text></Card>
      </Col>
      <Col xs={24} sm={12} lg={6}>
        <Card><Statistic title="年度总花费" value={cur.amount} precision={2} prefix="¥" />
          <Typography.Text type="secondary">{trendText(cur.amount, prev.amount)}</Typography.Text></Card>
      </Col>
      <Col xs={24} sm={12} lg={6}>
        <Card><Statistic title="年度回血" value={cur.recovered || 0} precision={2} prefix="¥" valueStyle={{ color: '#52c41a' }} />
          <Typography.Text type="secondary">净支出 {money(cur.net || cur.amount)}</Typography.Text></Card>
      </Col>
      <Col xs={24} sm={12} lg={6}>
        <Card><Statistic title="最贵单笔" value={cur.top ? (cur.top.price || 0) * qty(cur.top) : 0} precision={2} prefix="¥" />
          <Typography.Text type="secondary" ellipsis>{cur.top ? cur.top.name : '暂无记录'}</Typography.Text></Card>
      </Col>
    </Row>

    <Row gutter={[16, 16]} className="dashboard-grid">
      <Col xs={24} lg={14}>
        <TrendCard
          trend={cur.months}
          title={`${year} 年逐月入手`}
          extra={<Typography.Text type="secondary">共 {cur.activeMonths} 个月有记录</Typography.Text>}
        />
      </Col>
      <Col xs={24} lg={10}>
        <Card title="年度成就" extra={<Tag color="magenta">{unlocked.length} / {ACHIEVEMENTS.length}</Tag>}>
          <div className="badge-grid">
            {ACHIEVEMENTS.map((a) => {
              const on = unlocked.includes(a);
              return <Tooltip key={a.key} title={a.desc}>
                <div className={on ? 'medal medal-on' : 'medal'}>
                  <span>{on ? '🏆' : '🔒'}</span><b>{a.name}</b><small>{a.desc}</small>
                </div>
              </Tooltip>;
            })}
          </div>
        </Card>
      </Col>
      {/* 年度对比：今年 vs 去年逐月双柱 */}
      {prev.count > 0 || prev.amount > 0 ? <Col xs={24}>
        <Card title={`${year} vs ${Number(year) - 1} 年对比`} extra={<Typography.Text type="secondary">多 ${Math.abs(cur.count - prev.count)} 件 / 差 ${money(Math.abs(cur.amount - prev.amount))}</Typography.Text>}>
          <div className="year-compare">
            {cur.months.map((m, i) => {
              const pm = prev.months[i];
              const max = Math.max(1, m.count, pm?.count || 0);
              return <div className="yc-month" key={m.month}>
                <div className="yc-bars">
                  <div className="yc-bar yc-bar-cur" style={{ height: `${(m.count / max) * 100}%` }} title={`今年 ${m.count} 件`} />
                  <div className="yc-bar yc-bar-prev" style={{ height: `${((pm?.count || 0) / max) * 100}%` }} title={`去年 ${pm?.count || 0} 件`} />
                </div>
                <span>{Number(m.month.slice(5))}</span>
              </div>;
            })}
          </div>
          <Typography.Text type="secondary">
            <span className="yc-legend"><i className="yc-bar-cur" />今年</span>
            <span className="yc-legend"><i className="yc-bar-prev" />去年</span>
          </Typography.Text>
        </Card>
      </Col> : null}
      <Col xs={24}>
        <Card title="年度小结">
          <Descriptions column={{ xs: 1, sm: 2, lg: 3 }} items={[
            { key: 'types', label: '收集类型', children: `${cur.types} 种` },
            { key: 'ips', label: '涉及 IP', children: `${cur.ips.length} 个` },
            { key: 'wish', label: '本年新增想吃', children: `${wishAdded} 条` },
            { key: 'avg', label: '单件均价', children: money(cur.count ? cur.amount / cur.count : 0) },
            { key: 'peak', label: '最猛的月份', children: peak && peak.count ? `${Number(peak.month.slice(5))} 月（${peak.count} 件）` : '暂无' },
            {
              key: 'compare',
              label: '与去年对比',
              children: prev.count || prev.amount
                ? `${cur.count - prev.count >= 0 ? '多' : '少'} ${Math.abs(cur.count - prev.count)} 件 / ${money(Math.abs(cur.amount - prev.amount))}`
                : '无去年数据',
            },
          ]} />
        </Card>
      </Col>
    </Row>
  </>;
}
