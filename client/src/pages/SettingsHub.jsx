import { Card, List, Typography } from 'antd';
import { SafetyCertificateOutlined, SettingOutlined, UserOutlined } from '@ant-design/icons';

/* 设置页菜单：全部为跳转型入口。
   类型/IP/角色库已移到"我的谷子"页（它们属于谷子字典，靠近数据源更浅一层）。 */
const MENU = [
  { key: 'appearance', icon: <SettingOutlined />, label: '外观' },
  { key: 'audit', icon: <SafetyCertificateOutlined />, label: '数据体检' },
  { key: 'account', icon: <UserOutlined />, label: '账户' },
];

/**
 * 设置聚合页（手机"我的"页入口，桌面侧栏共用）：外观/数据体检/账户跳到对应 view。
 */
export default function SettingsHub({ onNav }) {
  const onClick = (item) => onNav?.({ key: item.key });

  return <>
    <div className="page-heading">
      <Typography.Title level={2}>设置</Typography.Title>
    </div>
    <Card styles={{ body: { padding: 0 } }}>
      <List
        dataSource={MENU}
        renderItem={(item) => <List.Item
          className="my-list-item"
          onClick={() => onClick(item)}
          style={{ cursor: 'pointer', padding: '14px 20px' }}
        >
          <List.Item.Meta
            avatar={<span className="my-item-icon">{item.icon}</span>}
            title={item.label}
          />
          <Typography.Text type="secondary">›</Typography.Text>
        </List.Item>}
      />
    </Card>

  </>;
}
