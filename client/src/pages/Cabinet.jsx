import { useEffect, useState } from 'react';
import {
  App as AntApp, Button, Card, Col, Empty, Form, Image, Input, InputNumber, Modal, Row, Select, Space, Typography,
} from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined, RollbackOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import { money } from '../constants';

/**
 * 晒柜 2.0：自定义柜子（rows×cols 网格 + 背景图），把在库谷子拖拽落位到格子里。
 * 落位存 goods.cabinet_slot（0-based 整数）。无柜子定义时退回旧的「按 location 分组」。
 */
export default function Cabinet({ goods, onEdit, onRefresh }) {
  const { message: messageApi, modal: modalApi } = AntApp.useApp();
  const [cabinets, setCabinets] = useState([]);
  const [active, setActive] = useState(null);
  const [editing, setEditing] = useState(null);
  const [form] = Form.useForm();

  const load = () => api('/api/cabinets').then(setCabinets).catch((e) => messageApi.error(e.message));
  useEffect(() => { load(); }, []);

  // 无柜子时用旧逻辑兜底（按 location 分层）
  if (!cabinets.length) return <LegacyCabinet goods={goods} onEdit={onEdit} />;

  const cab = active || cabinets[0];
  const inStock = goods.filter((g) => g.status === '在库' && !g.deletedAt);
  const slotMap = new Map();
  for (const g of inStock) if (g.cabinetSlot != null) slotMap.set(g.cabinetSlot, g);
  const unplaced = inStock.filter((g) => g.cabinetSlot == null);

  const place = async (slotId, goodsId) => {
    try {
      await api(`/api/goods/${goodsId}`, { method: 'PUT', body: { cabinetSlot: slotId } });
      messageApi.success('已落位');
      onRefresh?.();
    } catch (e) { messageApi.error(e.message); }
  };
  const remove = async (goodsId) => {
    try {
      await api(`/api/goods/${goodsId}`, { method: 'PUT', body: { cabinetSlot: null } });
      messageApi.success('已取出');
      onRefresh?.();
    } catch (e) { messageApi.error(e.message); }
  };
  const saveCab = async (v) => {
    try {
      if (editing?.id) await api(`/api/cabinets/${editing.id}`, { method: 'PUT', body: v });
      else await api('/api/cabinets', { method: 'POST', body: v });
      messageApi.success('柜子已保存');
      setEditing(null);
      load();
    } catch (e) { messageApi.error(e.message); }
  };
  const delCab = (c) => modalApi.confirm({
    title: `删除柜子「${c.name}」？`, content: '柜子里的谷子会被取出（不会删除）',
    okButtonProps: { danger: true }, onOk: async () => { await api(`/api/cabinets/${c.id}`, { method: 'DELETE' }); messageApi.success('已删除'); load(); if (active?.id === c.id) setActive(null); },
  });

  const cells = cab.rows * cab.cols;
  return <>
    <div className="page-heading">
      <div>
        <Typography.Title level={2}>晒柜</Typography.Title>
        <Typography.Text type="secondary">{cab.name} · {cab.rows}×{cab.cols} = {cells} 格 · 已放 {slotMap.size} / {inStock.length} 件</Typography.Text>
      </div>
      <Space>
        <Select style={{ minWidth: 160 }} value={cab.id} onChange={(v) => setActive(cabinets.find((c) => c.id === v))}
          options={cabinets.map((c) => ({ label: `${c.name}（${c.rows}×${c.cols}）`, value: c.id }))} />
        <Button icon={<PlusOutlined />} onClick={() => { setEditing({}); form.resetFields(); form.setFieldsValue({ rows: 3, cols: 6 }); }}>新建柜子</Button>
        <Button icon={<EditOutlined />} onClick={() => { setEditing(cab); form.setFieldsValue(cab); }}>编辑</Button>
        <Button danger icon={<DeleteOutlined />} onClick={() => delCab(cab)} />
      </Space>
    </div>

    <div className="cabinet-grid-wrap" style={{ backgroundImage: cab.photo ? `url("${cab.photo}")` : undefined, backgroundSize: 'cover', backgroundPosition: 'center' }}>
      <div className="cabinet-grid" style={{ gridTemplateColumns: `repeat(${cab.cols}, 1fr)` }}>
        {Array.from({ length: cells }, (_, i) => {
          const g = slotMap.get(i);
          return <div key={i} className="cabinet-cell"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (id) place(i, id); }}
          >
            {g ? <>
              {g.photos?.[0] && <Image className="cabinet-thumb" src={g.photos[0]} alt={g.name} preview={{ images: g.photos, countRender: (c, t) => `${c}/${t}` }} />}
              <span className="cabinet-name" title={g.name}>{g.name}</span>
              <Button size="small" type="text" icon={<RollbackOutlined />} onClick={() => remove(g.id)} aria-label="取出" />
            </> : <span className="cabinet-empty">{i + 1}</span>}
          </div>;
        })}
      </div>
    </div>

    <Card title="未归位的谷子" style={{ marginTop: 16 }} extra={<Typography.Text type="secondary">拖拽到上面的格子里</Typography.Text>}>
      {unplaced.length ? <Row gutter={[8, 8]}>
        {unplaced.map((g) => <Col key={g.id}>
          <div className="cabinet-pickup" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', g.id)} onClick={() => onEdit(g)}>
            {g.photos?.[0] ? <Image src={g.photos[0]} alt={g.name} preview={false} className="pickup-thumb" /> : <div className="goods-placeholder-sm">谷</div>}
            <span>{g.name}</span>
          </div>
        </Col>)}
      </Row> : <Empty description="全部归位啦" />}
    </Card>

    <Modal open={!!editing} title={editing?.id ? '编辑柜子' : '新建柜子'} onCancel={() => setEditing(null)} footer={null} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={saveCab}>
        <Form.Item name="name" label="柜子名称" rules={[{ required: true }]}><Input placeholder="玻璃柜 A" /></Form.Item>
        <Row gutter={12}>
          <Col span={12}><Form.Item name="rows" label="行数"><InputNumber min={1} max={12} /></Form.Item></Col>
          <Col span={12}><Form.Item name="cols" label="列数"><InputNumber min={1} max={20} /></Form.Item></Col>
        </Row>
        <Form.Item name="photo" label="背景图链接（可选）"><Input placeholder="https://…" /></Form.Item>
        <Space><Button onClick={() => setEditing(null)}>取消</Button><Button type="primary" htmlType="submit">保存</Button></Space>
      </Form>
    </Modal>
  </>;
}

/** 旧版兜底：无柜子定义时按 location 分层横向滚动 */
function LegacyCabinet({ goods, onEdit }) {
  const shelves = new Map();
  for (const g of goods) {
    if (g.status !== '在库' || g.deletedAt) continue;
    const k = (g.location || '').trim() || '未归位';
    if (!shelves.has(k)) shelves.set(k, []);
    shelves.get(k).push(g);
  }
  const list = [...shelves.entries()].sort((a, b) => b[1].length - a[1].length);
  const owned = list.reduce((s, [, items]) => s + items.length, 0);
  return <>
    <div className="page-heading"><div><Typography.Title level={2}>晒柜</Typography.Title><Typography.Text type="secondary">按存放位置分层，共 {list.length} 层 / {owned} 件 · 新建柜子后可拖拽落位</Typography.Text></div></div>
    {!owned ? <Card><Empty description="柜子还空着，先去添加几件谷子吧" /></Card> : list.map(([name, items]) => (
      <Card key={name} className="cabinet-shelf" title={<Space><span>{name}</span></Space>}>
        <div className="shelf-row">
          {items.map((g) => <div className="shelf-item" key={g.id} onClick={() => onEdit(g)}>
            {g.photos?.[0] ? <Image src={g.photos[0]} alt={g.name} preview={false} className="shelf-thumb" /> : <div className="goods-placeholder">谷</div>}
            <span>{g.name}</span><small>{g.type} · {money((g.price || 0) * (g.quantity || 1))}</small>
          </div>)}
        </div>
      </Card>
    ))}
  </>;
}
