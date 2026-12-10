import { useState } from 'react';
import { Alert, Avatar, Button, Card, Input, Typography } from 'antd';
import { api } from '../api/client';

export default function Login({ title, onLogin }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const submit = async () => {
    try {
      await api('/api/login', { method: 'POST', body: { password } });
      onLogin();
    } catch (e) { setError(e.message); }
  };

  return <div className="login-screen">
    <Card className="login-card" variant="borderless">
      <Avatar size={64} className="brand-avatar">谷</Avatar>
      <Typography.Title level={2}>{title}</Typography.Title>
      <Typography.Paragraph type="secondary">请输入访问密码</Typography.Paragraph>
      <Input.Password size="large" value={password} onChange={(e) => setPassword(e.target.value)} onPressEnter={submit} placeholder="密码" />
      {error && <Alert type="error" showIcon title={error} className="login-error" />}
      <Button type="primary" size="large" block onClick={submit}>进 入</Button>
    </Card>
  </div>;
}
