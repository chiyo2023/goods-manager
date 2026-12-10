import { useEffect } from 'react';
import { App as AntApp, Button, Col, Form, Input, Modal, Row, Select, Slider } from 'antd';
import { api } from '../api/client';
import { TYPES } from '../constants';

export default function WishForm({ open, initial, types = TYPES, onClose, onSaved }) {
  const { message: messageApi } = AntApp.useApp();
  const [form] = Form.useForm();

  useEffect(() => {
    if (open) form.setFieldsValue({ type: '其他', priority: 0, ...(initial || {}) });
  }, [open, initial, form]);

  const submit = async (values) => {
    try {
      const r = initial
        ? await api(`/api/wishlist/${initial.id}`, { method: 'PUT', body: values })
        : await api('/api/wishlist', { method: 'POST', body: values });
      messageApi.success('已保存');
      onSaved(r);
    } catch (e) { messageApi.error(e.message); }
  };

  return <Modal open={open} title={initial ? '编辑想吃' : '添加想吃'} onCancel={onClose} footer={null} destroyOnHidden>
    <Form form={form} layout="vertical" onFinish={submit}>
      <Form.Item name="name" label="谷子名称" rules={[{ required: true }]}><Input /></Form.Item>
      <Row gutter={12}>
        <Col span={12}><Form.Item name="type" label="类型"><Select getPopupContainer={(trigger) => trigger.parentElement} options={types.map((x) => ({ label: x, value: x }))} /></Form.Item></Col>
        <Col span={12}><Form.Item name="price" label="预算"><Input type="number" /></Form.Item></Col>
      </Row>
      <Row gutter={12}>
        <Col span={12}><Form.Item name="targetPrice" label="目标价（低于它再入手）"><Input type="number" min={0} /></Form.Item></Col>
        <Col span={12}><Form.Item name="releaseDate" label="发售日"><Input type="date" /></Form.Item></Col>
      </Row>
      <Form.Item name="priority" label="优先级（0-5，越高越想吃）"><Slider min={0} max={5} marks={{ 0: '随便', 3: '想', 5: '必入' }} /></Form.Item>
      <Form.Item name="ip" label="IP"><Input /></Form.Item>
      <Form.Item name="character" label="角色"><Input /></Form.Item>
      <Form.Item name="link" label="购买链接"><Input /></Form.Item>
      <Form.Item name="note" label="备注"><Input.TextArea /></Form.Item>
      <Button type="primary" htmlType="submit">保存</Button>
    </Form>
  </Modal>;
}
