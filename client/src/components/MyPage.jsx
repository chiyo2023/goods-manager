import { Card, List, Typography } from 'antd';

/**
 * 手机端"我的"聚合页：精简列表入口（晒柜/年度报告/设置）。
 * 数据体检/外观/账户等已收纳进"设置"页（settings view）。
 */
export default function MyPage({ items, onNav }) {
  return <Card styles={{ body: { padding: 0 } }} className="my-page-card">
    <List
      dataSource={items}
      renderItem={(item) => <List.Item
        className="my-list-item"
        onClick={() => onNav({ key: item.key })}
        style={{ cursor: 'pointer', padding: '14px 20px' }}
      >
        <List.Item.Meta
          avatar={<span className="my-item-icon">{item.icon}</span>}
          title={item.label}
        />
        <Typography.Text type="secondary">›</Typography.Text>
      </List.Item>}
    />
  </Card>;
}
