import { Card } from 'antd';
import { money } from '../constants';

/** 纯 CSS 柱状图：柱高按百分比撑满容器，避免引入图表库 */
export default function TrendCard({ trend, title = '吃谷趋势（近 12 个月）', extra }) {
  const max = Math.max(1, ...trend.map((t) => t.count));
  return <Card title={title} extra={extra}>
    <div className="trend-chart">
      {trend.map((t) => <div className="trend-col" key={t.month} title={`${t.month}：${t.count} 个 / ${money(t.amount)}`}>
        <b>{t.count || ''}</b>
        <i style={{ height: `${Math.max(3, (t.count / max) * 100)}%` }} />
        <span>{t.month.slice(5)}月</span>
      </div>)}
    </div>
  </Card>;
}
