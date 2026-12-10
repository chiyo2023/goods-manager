import { useState } from 'react';
import { Button, Card, Col, Descriptions, Empty, Popconfirm, Row, Tag, Typography, App as AntApp } from 'antd';
import { CheckOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import { money } from '../constants';

export default function WishList({ wishes, onEdit, onAdd, onRefresh }) {
  const { message: messageApi } = AntApp.useApp();

  const list = wishes;

  const own = async (id) => {
    try {
      await api(`/api/wishlist/${id}/own`, { method: 'POST' });
      messageApi.success('已收入谷仓');
      onRefresh();
    } catch (e) { messageApi.error(e.message); }
  };

  const del = async (id) => {
    try {
      await api(`/api/wishlist/${id}`, { method: 'DELETE' });
      messageApi.success('已删除');
      onRefresh();
    } catch (e) { messageApi.error(e.message); }
  };

  return <>
    <div className="page-heading">
      <Typography.Title level={2}>想吃清单</Typography.Title>
      <Button type="primary" icon={<PlusOutlined />} onClick={onAdd}>添加想吃</Button>
    </div>

    {list.length ? <Row gutter={[16, 16]} className="wish-grid">
      {list.map((w) => <Col xs={24} sm={12} md={8} key={w.id}>
        <Card
          title={w.name}
          extra={<Tag>{w.type}</Tag>}
          actions={[
            <Button key="edit" type="text" icon={<EditOutlined />} onClick={() => onEdit(w)} />,
            <Button key="own" type="text" icon={<CheckOutlined />} onClick={() => own(w.id)} />,
            <Popconfirm key="del" title="确定删除？" onConfirm={() => del(w.id)}>
              <Button danger type="text" icon={<DeleteOutlined />} />
            </Popconfirm>,
          ]}
        >
          <Descriptions column={1} size="small" items={[
            { key: 'ip', label: 'IP', children: w.ip || '—' },
            { key: 'character', label: '角色', children: w.character || '—' },
            { key: 'price', label: '预算', children: money(w.price) },
          ]} />
        </Card>
      </Col>)}
    </Row> : <Card><Empty description="想吃清单是空的" /></Card>}
  </>;
}
