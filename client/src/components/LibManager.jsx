import { useMemo, useState } from 'react';
import { App as AntApp, Button, Empty, Input, List, Modal, Popconfirm, Space } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { api } from '../api/client';

/**
 * 库管理弹层（谷子类型 / IP / 角色共用）：
 * 顶部搜索框过滤、列表逐行展示（名称 + 删除）、底部添加输入行。
 * 全屏弹层形态（手机友好），数据由父组件传入、增删走回调。
 */
export default function LibManager({ open, onClose, title, items, onAdd, onRemove }) {
  const { message: messageApi } = AntApp.useApp();
  const [q, setQ] = useState('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(
    () => (q ? items.filter((x) => x.toLowerCase().includes(q.toLowerCase())) : items),
    [items, q],
  );

  const add = async () => {
    const v = input.trim();
    if (!v) return;
    setBusy(true);
    try { await onAdd(v); setInput(''); }
    catch (e) { messageApi.error(e.message); }
    finally { setBusy(false); }
  };

  const remove = async (v) => {
    try { await onRemove(v); }
    catch (e) { messageApi.error(e.message); }
  };

  return <Modal
    open={open}
    onClose={onClose}
    onCancel={onClose}
    title={title}
    footer={null}
    destroyOnHidden
    width={480}
    styles={{ body: { paddingTop: 12 } }}
  >
    <Input.Search
      allowClear
      value={q}
      onChange={(e) => setQ(e.target.value)}
      placeholder={`搜索${title}`}
      style={{ marginBottom: 12 }}
    />
    <div style={{ maxHeight: 380, overflowY: 'auto' }}>
      {filtered.length ? <List
        size="small"
        dataSource={filtered}
        renderItem={(name) => <List.Item
          actions={[<Popconfirm key="del" title={`删除“${name}”？`} description="正在使用中的条目会被拒绝删除" okText="删除" okButtonProps={{ danger: true }} cancelText="取消" onConfirm={() => remove(name)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>]}
        >
          <List.Item.Meta title={name} />
        </List.Item>}
      /> : <Empty description={q ? '没有匹配项' : '还没有内容'} />}
    </div>
    <Space.Compact block style={{ marginTop: 12 }}>
      <Input
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onPressEnter={add}
        placeholder={`输入新的${title}名称`}
      />
      <Button type="primary" icon={<PlusOutlined />} loading={busy} onClick={add}>添加</Button>
    </Space.Compact>
  </Modal>;
}
