import { useState } from 'react';
import { App as AntApp, Button, Card, Form, Input, Modal, Typography } from 'antd';
import { LogoutOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import BackupCard from '../components/BackupCard';

/**
 * 账户设置页（设置页入口进入）：
 * 访问密码修改 + 数据备份与恢复 + 退出登录（从"我的"页账户卡迁入）。
 */
export default function AccountSettings({ backups, onAuthRequired, onLogout }) {
  const { message: messageApi } = AntApp.useApp();
  const [logoutOpen, setLogoutOpen] = useState(false);

  const password = async (v) => {
    try {
      await api('/api/password', { method: 'POST', body: v });
      onAuthRequired?.(Boolean(v.next));
      messageApi.success('密码已更新');
    } catch (e) { messageApi.error(e.message); }
  };

  return <>
    <Card title="访问密码" className="settings-card">
      <Form layout="vertical" onFinish={password}>
        <Form.Item name="current" label="当前密码"><Input.Password /></Form.Item>
        <Form.Item name="next" label="新密码（留空则关闭密码）"><Input.Password /></Form.Item>
        <Button htmlType="submit">更新密码</Button>
      </Form>
    </Card>
    <BackupCard backups={backups} />
    <Card title="退出登录" className="settings-card">
      <Button block icon={<LogoutOutlined />} danger onClick={() => setLogoutOpen(true)}>退出登录</Button>
    </Card>
    <Modal
      open={logoutOpen}
      title="退出登录"
      okText="退出"
      okButtonProps={{ danger: true }}
      cancelText="取消"
      onOk={onLogout}
      onCancel={() => setLogoutOpen(false)}
    >
      <Typography.Text>确定要退出登录吗？退出后需要重新输入访问密码。</Typography.Text>
    </Modal>
  </>;
}
