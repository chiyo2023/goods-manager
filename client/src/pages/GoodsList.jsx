import { useEffect, useMemo, useState } from 'react';
import {
  App as AntApp, Button, Card, Col, DatePicker, Empty, Image, Input, InputNumber, List, Modal, Popconfirm, Row, Select, Space, Tag, Typography, Upload,
} from 'antd';
import { BarcodeOutlined, DeleteOutlined, EditOutlined, ExportOutlined, ImportOutlined, PrinterOutlined, RollbackOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import { money, STATUS } from '../constants';
import { printBarcode } from '../utils/printBarcode';
import { useLibMenu, LibMenuButtons, LibMenuModal } from '../components/LibMenu';

const { RangePicker } = DatePicker;

const SORTS = [
  ['new', '最新添加'],
  ['priceDesc', '价格从高到低'],
  ['priceAsc', '价格从低到高'],
  ['name', '名称'],
];

/** 把筛选条件序列化成 querystring */
function toQuery(state, page) {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.type) p.set('type', state.type);
  if (state.status) p.set('status', state.status);
  if (state.tag) p.set('tag', state.tag);
  if (state.dateRange?.[0]) p.set('dateFrom', state.dateRange[0]);
  if (state.dateRange?.[1]) p.set('dateTo', state.dateRange[1]);
  if (state.priceMin != null) p.set('priceMin', state.priceMin);
  if (state.priceMax != null) p.set('priceMax', state.priceMax);
  if (state.sort && state.sort !== 'new') p.set('sort', state.sort);
  p.set('page', page);
  p.set('size', 24);
  return p.toString();
}

export default function GoodsList({ types, onEdit, query = '', settings, onSettingsChange }) {
  const { message: messageApi, modal: modalApi } = AntApp.useApp();
  const [filters, setFilters] = useState({ q: query, type: '', status: '', tag: '', dateRange: null, priceMin: null, priceMax: null, sort: 'new' });
  const [data, setData] = useState({ items: [], total: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [tags, setTags] = useState([]);
  const [selected, setSelected] = useState([]);
  const [hasMoreFilters, setHasMoreFilters] = useState(false);
  // 谷子字典（类型/IP/角色库）：入口在本页，弹层管理
  const { libOpen, setLibOpen, libMeta } = useLibMenu({ types, settings, onSettingsChange });
  const [trashOpen, setTrashOpen] = useState(false);
  const [trash, setTrash] = useState([]);

  // 全局搜索（顶栏）变化时同步到本页筛选
  useEffect(() => { setFilters((f) => ({ ...f, q: query })); }, [query]);

  // 标签候选只拉一次
  useEffect(() => { api('/api/audit/tags').then(setTags).catch(() => {}); }, []);

  useEffect(() => {
    // 页码超出总数时回到第 1 页（例如删完最后一页唯一一条）
    const maxPage = Math.max(1, Math.ceil(data.total / 24));
    if (page > maxPage) { setPage(maxPage); return; }
    let cancelled = false;
    setLoading(true);
    api(`/api/goods?${toQuery(filters, page)}`)
      .then((r) => { if (!cancelled) setData(r); })
      .catch((e) => { if (!cancelled) messageApi.error(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [filters, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch) => { setSelected([]); setPage(1); setFilters((f) => ({ ...f, ...patch })); };

  const del = async (id) => {
    try {
      await api(`/api/goods/${id}`, { method: 'DELETE' });
      messageApi.success('已移入回收站（30 天后自动清理）');
      load();
    } catch (e) { messageApi.error(e.message); }
  };

  const load = () => {
    setLoading(true);
    api(`/api/goods?${toQuery(filters, page)}`)
      .then((r) => {
        setData(r);
        // 删除后当前页可能越界：按 total 钳制（effect 会因 page 变化重新拉取）
        const maxPage = Math.max(1, Math.ceil((r.total || 0) / 24));
        if (page > maxPage) setPage(maxPage);
      })
      .catch((e) => messageApi.error(e.message))
      .finally(() => setLoading(false));
  };

  // 两步式导入：先 dryRun 预览 → 确认后真正导入
  const doImport = async ({ file, onSuccess, onError }) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      // 1. 先预览（不写库）
      const preview = await api('/api/import?dryRun=1', { method: 'POST', body: fd });
      const summary = `新增 ${preview.added}、更新 ${preview.updated}、跳过 ${preview.skipped}`
        + (preview.wishAdded ? `、想吃 ${preview.wishAdded}` : '');
      // 2. 有错误时在确认弹窗里展示前几条
      const errList = preview.errors?.length
        ? `\n\n问题行（前 ${Math.min(preview.errors.length, 10)} 条）：\n` + preview.errors.slice(0, 10).join('\n')
        : '';
      modalApi.confirm({
        title: '确认导入？',
        content: <div style={{ whiteSpace: 'pre-wrap' }}>预览结果：{summary}{errList}</div>,
        okText: '确认导入',
        cancelText: '取消',
        onOk: async () => {
          // 3. 确认后真正导入（同一文件再传一次，不带 dryRun）
          const fd2 = new FormData();
          fd2.append('file', file);
          const r = await api('/api/import', { method: 'POST', body: fd2 });
          messageApi.success(`导入完成：新增 ${r.added}、更新 ${r.updated}、跳过 ${r.skipped}` + (r.wishAdded ? `、想吃 ${r.wishAdded}` : ''));
          load();
          onSuccess?.(r);
        },
      });
    } catch (e) {
      messageApi.error(e.message);
      onError?.(e);
    }
  };

  /** 批量修改状态/位置/类型 */
  const batchPatch = async (patch, successText) => {
    if (!selected.length) return;
    try {
      const r = await api('/api/goods/batch', { method: 'POST', body: { ids: selected, patch } });
      messageApi.success(`${successText}：更新 ${r.updated.length} 条`);
      setSelected([]);
      load();
    } catch (e) { messageApi.error(e.message); }
  };

  const batchDelete = () => {
    modalApi.confirm({
      title: `确定删除选中的 ${selected.length} 条谷子？`,
      content: '删除后图片文件会一并清理，此操作不可撤销。',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const r = await api('/api/goods/batch-delete', { method: 'POST', body: { ids: selected } });
          messageApi.success(`已删除 ${r.deleted} 条`);
          setSelected([]);
          load();
        } catch (e) { messageApi.error(e.message); }
      },
    });
  };

  const loadTrash = () => api('/api/goods/trash').then(setTrash).catch((e) => messageApi.error(e.message));
  const restoreItem = async (id) => { try { await api(`/api/goods/trash/${id}/restore`, { method: 'POST' }); messageApi.success('已还原'); loadTrash(); load(); } catch (e) { messageApi.error(e.message); } };
  const purgeItem = (g) => modalApi.confirm({ title: '彻底删除？', content: '图片会一并删除，不可恢复', okButtonProps:{danger:true}, onOk: async () => { try { await api(`/api/goods/trash/${g.id}`, { method: 'DELETE' }); messageApi.success('已彻底删除'); loadTrash(); } catch (e) { messageApi.error(e.message); } } });
  const emptyTrash = () => modalApi.confirm({ title: '清空回收站？', content: '全部彻底删除，不可恢复', okButtonProps:{danger:true}, onOk: async () => { try { await api('/api/goods/trash', { method: 'DELETE' }); messageApi.success('已清空'); loadTrash(); } catch (e) { messageApi.error(e.message); } } });

  const totalPages = Math.max(1, Math.ceil(data.total / 24));

  return <>
    <div className="page-heading">
      <Typography.Title level={2}>我的谷子</Typography.Title>
    </div>

    <Card className="filter-card">
      <Space wrap>
        <Input.Search allowClear placeholder="搜索名称/角色/IP/条码/备注" value={filters.q} onChange={(e) => set({ q: e.target.value })} style={{ width: 220 }} />
        <Select allowClear placeholder="全部类型" options={types.map((x) => ({ label: x, value: x }))} onChange={(v) => set({ type: v })} />
        <Select allowClear placeholder="全部状态" options={STATUS.map((x) => ({ label: x, value: x }))} onChange={(v) => set({ status: v })} />
        <Select allowClear placeholder="标签" options={tags.map((t) => ({ label: `${t.name}（${t.value}）`, value: t.name }))} onChange={(v) => set({ tag: v })} />
        <Select value={filters.sort} options={SORTS.map(([value, label]) => ({ value, label }))} onChange={(v) => set({ sort: v })} />
        <Button type={hasMoreFilters ? 'primary' : 'default'} onClick={() => setHasMoreFilters((v) => !v)}>更多筛选</Button>
        <Button icon={<ExportOutlined />} href="/api/export.xlsx">导出</Button>
        <Upload showUploadList={false} accept=".xlsx,.xlsm,.csv" customRequest={doImport}>
          <Button icon={<ImportOutlined />}>导入</Button>
        </Upload>
        <Button icon={<DeleteOutlined />} onClick={() => { setTrashOpen(true); loadTrash(); }}>回收站</Button>
        <LibMenuButtons setLibOpen={setLibOpen} />
      </Space>
      {hasMoreFilters && <Space wrap style={{ marginTop: 12 }}>
        <RangePicker placeholder={['入手日期从', '到']} onChange={(v) => set({ dateRange: v ? v.map((d) => d?.format('YYYY-MM-DD')) : null })} />
        <InputNumber min={0} placeholder="价格 ≥" onChange={(v) => set({ priceMin: v })} />
        <InputNumber min={0} placeholder="价格 ≤" onChange={(v) => set({ priceMax: v })} />
      </Space>}
    </Card>

    {selected.length > 0 && <Card className="batch-bar" size="small">
      <Space wrap>
        <Typography.Text strong>已选 {selected.length} 项</Typography.Text>
        <Select placeholder="批量改状态" allowClear value={null} style={{ width: 140 }}
          options={STATUS.map((s) => ({ label: s, value: s }))}
          onChange={(v) => v && batchPatch({ status: v }, '状态已更新')} />
        <Select placeholder="批量改类型" allowClear value={null} style={{ width: 140 }}
          options={types.map((t) => ({ label: t, value: t }))}
          onChange={(v) => v && batchPatch({ type: v }, '类型已更新')} />
        <Button danger onClick={batchDelete}>批量删除</Button>
        <Button onClick={() => setSelected([])}>取消选择</Button>
      </Space>
    </Card>}

    <Typography.Paragraph type="secondary">
      共 {data.total} 种{filters.q || filters.type || filters.status || filters.tag ? '（已筛选）' : ''} · 第 {page} / {totalPages} 页
    </Typography.Paragraph>

    <Row gutter={[16, 16]}>
      {data.items.map((g) => <Col xs={12} sm={12} md={8} lg={6} key={g.id}>
        <Card
          hoverable
          loading={loading}
          className={selected.includes(g.id) ? 'goods-card selected' : 'goods-card'}
          cover={<div className="goods-cover">
            <input
              type="checkbox"
              className="goods-select"
              checked={selected.includes(g.id)}
              onChange={(e) => setSelected((s) => e.target.checked ? [...s, g.id] : s.filter((x) => x !== g.id))}
              aria-label={`选择 ${g.name}`}
            />
            {g.photos?.[0] ? <Image
              className="goods-photo"
              // ③ 卡顿修复：手机上首屏卡片图片全部原图直载，解码压力大 —— 原生 lazy + async 解码
              loading="lazy"
              decoding="async"
              src={g.photos[0]}
              alt={g.name}
              preview={{
                src: g.photos[0],
                // 多图灯箱：传该谷子全部图片，可左右翻看
                images: g.photos,
                countRender: (cur, total) => `第 ${cur} 张 · 共 ${total} 张`,
              }}
            /> : <div className="goods-placeholder">谷</div>}
          </div>}
          actions={[
            <Button key="edit" type="text" icon={<EditOutlined />} onClick={() => onEdit(g)} />,
          ]}
        >
          <Card.Meta
            title={<span className="goods-card-title">{g.name}</span>}
            description={<>
              <span className="goods-card-sub">{g.character} · {g.ip}</span><br />
              <Tag color={g.status === '在库' ? 'success' : g.status === '预定' ? 'gold' : undefined}>{g.status}</Tag>
              <Typography.Text type="secondary" className="goods-card-price">{g.price ? money(g.price) : ''}</Typography.Text>
            </>}
          />
        </Card>
      </Col>)}
    </Row>

    {!loading && !data.items.length && <Card><Empty description={
      (filters.q || filters.type || filters.status || filters.tag || filters.dateRange || filters.priceMin != null || filters.priceMax != null)
        ? '没有匹配的谷子，试试清除筛选条件'
        : '谷仓还是空的，点右下角 + 添加第一件谷子'
    } /></Card>}

    {data.total > 24 && <div className="list-pagination">
      <Space>
        <Button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</Button>
        <Typography.Text>{page} / {totalPages}</Typography.Text>
        <Button disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>下一页</Button>
        <Select size="small" value={page} onChange={setPage} style={{ width: 110 }}
          options={Array.from({ length: totalPages }, (_, i) => ({ value: i + 1, label: `第 ${i + 1} 页` }))} />
      </Space>
    </div>}

    <Modal
      open={trashOpen}
      title={`回收站（${trash.length} 条，30 天后自动清理）`}
      onCancel={() => setTrashOpen(false)}
      footer={[<Button key="empty" danger disabled={!trash.length} onClick={emptyTrash}>清空</Button>, <Button key="close" onClick={() => setTrashOpen(false)}>关闭</Button>]}
      width={640}
    >
      {trash.length ? <List
        dataSource={trash}
        renderItem={(g) => <List.Item actions={[
          <Button key="restore" icon={<RollbackOutlined />} onClick={() => restoreItem(g.id)}>还原</Button>,
          <Popconfirm key="purge" title="彻底删除？不可恢复" onConfirm={() => purgeItem(g)}>
            <Button danger icon={<DeleteOutlined />}>彻底删除</Button>
          </Popconfirm>,
        ]}>
          <List.Item.Meta title={g.name} description={`${g.character || ''} · ${g.ip || ''} · 删除于 ${g.deletedAt?.slice(0, 10) || ''}`} />
        </List.Item>}
      /> : <Empty description="回收站是空的" />}
    </Modal>

    {/* 谷子字典弹层（类型 / IP 库 / 角色库） */}
    <LibMenuModal libOpen={libOpen} setLibOpen={setLibOpen} libMeta={libMeta} />
  </>;
}
