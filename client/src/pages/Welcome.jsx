import { useEffect } from 'react';
import { App as AntApp, Button, Card, Form, Input, Select, Space, Typography } from 'antd';
import { api } from '../api/client';
import { DEFAULT_TYPES } from '../constants';

export default function Welcome({ types, onComplete }) {
  const { message: messageApi } = AntApp.useApp();
  const [form] = Form.useForm();

  useEffect(() => {
    form.setFieldsValue({ types: types.length ? types : DEFAULT_TYPES });
  }, [form, types]);

  const finish = async (values, skipped = false) => {
    try {
      if (values.password) await api('/api/password', { method: 'POST', body: { next: values.password } });
      const next = await api('/api/settings', {
        method: 'PUT',
        body: { types: skipped ? (types.length ? types : DEFAULT_TYPES) : values.types, onboardingCompleted: true },
      });
      onComplete(next, Boolean(values.password));
      messageApi.success('欢迎设置已完成');
    } catch (e) {
      messageApi.error(e.message);
    }
  };

  return <div className="welcome-screen">
    <Card className="welcome-card">
      <Typography.Title level={2}>欢迎来到谷仓</Typography.Title>
      <Typography.Paragraph type="secondary">
        先完成几个基础设置，之后也可以在设置页面随时修改。
      </Typography.Paragraph>
      <Form form={form} layout="vertical" onFinish={(values) => finish(values)}>
        <Form.Item name="password" label="访问密码" extra="不设置也可以，之后可在设置中开启。">
          <Input.Password placeholder="留空表示暂不设置" />
        </Form.Item>
        <Form.Item name="types" label="谷子类型" rules={[{ required: true, message: '至少保留一个类型' }]}>
          <Select mode="tags" tokenSeparators={[',', '，']} options={DEFAULT_TYPES.map((value) => ({ value, label: value }))} />
        </Form.Item>
        <Space>
          <Button type="primary" htmlType="submit">保存并开始使用</Button>
          <Button onClick={() => finish({ types }, true)}>暂时跳过</Button>
        </Space>
      </Form>
    </Card>
  </div>;
}
