import { Avatar, Card, Col, Empty, Row, Statistic, Tag, Typography } from 'antd';
import Hitokoto from '../components/Hitokoto';
import TrendCard from '../components/TrendCard';
import { money } from '../constants';

/** 横向条形分布：类型分布与 IP TOP10 共用 */
function Bars({ rows }) {
  const max = Math.max(1, ...rows.map((x) => x.value));
  return rows.map((x) => <div className="bar-row" key={x.name}>
    <span title={x.name}>{x.name}</span>
    <div><i style={{ width: `${Math.max(5, (x.value / max) * 100)}%` }} /></div>
    <b>{x.value}</b>
  </div>);
}

export default function Dashboard({ stats, dashboard }) {
  if (!stats) return <Empty description="加载中…" />;

  const cards = dashboard?.cards || [];
  const show = (key) => cards.includes(key);

  return <>
    <div className="page-heading">
      <div>
        <Typography.Title level={2}>看板</Typography.Title>
        <Typography.Text type="secondary">收藏、整理并记录每一次心动入手</Typography.Text>
      </div>
    </div>

    <Hitokoto category={dashboard?.hitokotoCategory} />

    <Row gutter={[16, 16]}>
      {show('total') && <Col xs={24} sm={12} lg={6}>
        <Card><Statistic title="谷子总数" value={stats.totalOwned} /><Typography.Text type="secondary">共 {stats.totalKinds} 种</Typography.Text></Card>
      </Col>}
      {show('month') && <Col xs={24} sm={12} lg={6}>
        <Card><Statistic title="本月吃谷" value={stats.monthCount} suffix="个" /><Typography.Text type="secondary">本月花费 {money(stats.monthAmount)}</Typography.Text></Card>
      </Col>}
      {show('value') && <Col xs={24} sm={12} lg={6}>
        <Card><Statistic title="谷子总价值" value={stats.totalValue} precision={2} prefix="¥" /><Typography.Text type="secondary">按在库谷子价格估算</Typography.Text></Card>
      </Col>}
      {show('wishlist') && <Col xs={24} sm={12} lg={6}>
        <Card><Statistic title="想吃清单" value={stats.wishlistCount} suffix="条" /><Typography.Text type="secondary">快去拔草吧~</Typography.Text></Card>
      </Col>}
    </Row>

    {/* 回血 / 在途预定：新卡片，默认显示（不在 dashboard.cards 白名单内，始终渲染） */}
    <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
      <Col xs={24} sm={12} lg={6}>
        <Card><Statistic title="累计回血" value={stats.recovered || 0} precision={2} prefix="¥" />
          <Typography.Text type="secondary">回血率 {stats.recoveredRate || 0}%（售出÷买入）</Typography.Text></Card>
      </Col>
      <Col xs={24} sm={12} lg={6}>
        <Card><Statistic title="在途预定" value={stats.preorderCount || 0} suffix="件" />
          <Typography.Text type="secondary">{(stats.preorderInTransit || []).length ? `最近到货 ${stats.preorderInTransit[0].expectedDate || '—'}` : '暂无预定'}</Typography.Text></Card>
      </Col>
    </Row>

    {(stats.preorderInTransit || []).length > 0 && <Card title="在途预定清单" style={{ marginTop: 16 }}>
      <Row gutter={[8, 8]}>
        {stats.preorderInTransit.map((g) => <Col xs={24} sm={12} md={8} key={g.id}>
          <div className="recent-row">
            <Avatar shape="square" className="recent-avatar" src={g.photo}>谷</Avatar>
            <span>{g.name}<small>{g.character || ''} · {g.ip || ''}{g.expectedDate ? ` · 到货 ${g.expectedDate}` : ''}</small></span>
            <Tag color="gold">{money((g.price || 0) * (g.quantity || 1))}</Tag>
          </div>
        </Col>)}
      </Row>
    </Card>}

    <Row gutter={[16, 16]} className="dashboard-grid">
      {show('trend') && <Col xs={24} lg={12}><TrendCard trend={stats.trend || []} /></Col>}
      {show('types') && <Col xs={24} lg={12}>
        <Card title="类型分布">{(stats.byType || []).length ? <Bars rows={stats.byType} /> : <Empty />}</Card>
      </Col>}
      {show('topIp') && <Col xs={24} lg={12}>
        <Card title="最爱的 IP TOP10">{(stats.byIp || []).length ? <Bars rows={stats.byIp} /> : <Empty />}</Card>
      </Col>}
      <Col xs={24} lg={12}>
        <Card title="本命角色 TOP10">{(stats.byCharacter || []).length ? <Bars rows={stats.byCharacter} /> : <Empty />}</Card>
      </Col>
      {show('recent') && <Col xs={24} lg={12}>
        <Card title="最近入手">
          {(stats.recent || []).map((g) => <div className="recent-row" key={g.id}>
            <Avatar shape="square" className="recent-avatar" src={g.photo}>谷</Avatar>
            <span>{g.name}<small>{g.character} · {g.ip}{g.series ? ` · ${g.series}` : ''}</small></span>
            <Tag color={g.status === '在库' ? 'success' : 'gold'}>{g.status}</Tag>
          </div>)}
        </Card>
      </Col>}
    </Row>
  </>;
}
