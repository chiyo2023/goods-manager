import { useEffect, useState } from 'react';
import {
  App as AntApp, Badge, Button, Card, Col, Descriptions, Empty, Popconfirm, Row, Space, Spin, Tag, Typography,
} from 'antd';
import { CheckCircleOutlined, DeleteOutlined, ReloadOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import { money } from '../constants';

/**
 * 数据体检：重复候选（同名同角色同类型 / 条码重复）与录入缺口（缺日期/价格/图片）。
 * 只读扫描 + 逐条跳转编辑；删除复用现有单删接口。
 */
export default function Audit({ onEdit }) {
  const { message: messageApi } = AntApp.useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    api('/api/audit')
      .then(setData)
      .catch((e) => messageApi.error(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const del = async (id) => {
    try {
      await api(`/api/goods/${id}`, { method: 'DELETE' });
      messageApi.success('已删除');
      load();
    } catch (e) { messageApi.error(e.message); }
  };

  if (loading && !data) return <div className="loading"><Spin tip="正在体检…" /></div>;
  if (!data) return null;

  const { total, duplicateGroups = [], issueCount, issues = [] } = data;
  const healthy = !duplicateGroups.length && !issueCount;

  return <>
    <div className="page-heading">
      <div>
        <Typography.Title level={2}>数据体检</Typography.Title>
        <Typography.Text type="secondary">扫描重复录入与缺失信息，保持谷仓账目干净</Typography.Text>
      </div>
      <Button icon={<ReloadOutlined />} onClick={load} loading={loading}>重新扫描</Button>
    </div>

    <Row gutter={[16, 16]}>
      <Col xs={24} sm={8}><Card><Typography.Text type="secondary">谷子总数</Typography.Text><div className="audit-num">{total}</div></Card></Col>
      <Col xs={24} sm={8}><Card><Typography.Text type="secondary">重复候选组</Typography.Text><div className="audit-num">{duplicateGroups.length}</div></Card></Col>
      <Col xs={24} sm={8}><Card><Typography.Text type="secondary">信息缺口</Typography.Text><div className="audit-num">{issueCount}</div></Card></Col>
    </Row>

    {healthy && <Card style={{ marginTop: 16 }}><Empty description={<><CheckCircleOutlined style={{ color: '#52c41a', fontSize: 32 }} /><br />一切正常，没有发现重复或缺失</>} /></Card>}

    {duplicateGroups.length > 0 && <Card title={<Space>疑似重复 <Badge count={duplicateGroups.length} /></Space>} style={{ marginTop: 16 }}>
      {duplicateGroups.map((g, i) => <div className="audit-group" key={i}>
        <Tag color="magenta">{g.reason}</Tag>
        <Row gutter={[8, 8]}>
          {g.items.map((it) => <Col xs={24} sm={12} md={8} key={it.id}>
            <Card size="small" actions={[
              <Button key="edit" type="text" size="small" onClick={() => onEdit(it)}>编辑</Button>,
              <Popconfirm key="del" title="删除这条？" onConfirm={() => del(it.id)}>
                <Button danger type="text" size="small" icon={<DeleteOutlined />}>删除</Button>
              </Popconfirm>,
            ]}>
              <Descriptions column={1} size="small" items={[
                { key: 'n', label: '名称', children: it.name },
                { key: 'c', label: '角色/IP', children: `${it.character || '—'} · ${it.ip || '—'}` },
                { key: 'p', label: '价格', children: money(it.price) },
                { key: 'd', label: '入手日期', children: it.purchaseDate || '—' },
              ]} />
            </Card>
          </Col>)}
        </Row>
      </div>)}
    </Card>}

    {issues.length > 0 && <Card title={<Space>信息缺口 <Badge count={issueCount} /></Space>} style={{ marginTop: 16 }}>
      {issues.slice(0, 100).map((it, i) => <div className="audit-issue" key={it.id + i}>
        <span className="audit-issue-name">{it.name}</span>
        <Tag color="orange">{it.problem}</Tag>
        <Button type="link" size="small" onClick={() => onEdit(it)}>去补充</Button>
      </div>)}
      {issueCount > 100 && <Typography.Paragraph type="secondary">仅显示前 100 条，共 {issueCount} 条。</Typography.Paragraph>}
    </Card>}
  </>;
}
