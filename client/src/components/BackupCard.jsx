import { useEffect, useRef, useState } from 'react';
import { App as AntApp, Button, Card, Col, InputNumber, Popconfirm, Row, Select, Space, Switch, Typography } from 'antd';
import { DownloadOutlined, UploadOutlined, CloudUploadOutlined, DeleteOutlined } from '@ant-design/icons';
import { api } from '../api/client';

const FREQ_OPTIONS = [
  { value: 'daily', label: '每天' },
  { value: 'every3', label: '每三天' },
  { value: 'weekly', label: '每周' },
];
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => ({ value: h, label: `每天 ${String(h).padStart(2, '0')}:00` }));

/**
 * 数据备份与恢复卡片：
 * - 备份计划：开关 + 频率（每天/每三天/每周）+ 触发时间点（0-23 点）
 * - 手动立即备份（文件按日期命名，当日覆盖）
 * - 备份历史下载（data/backups/ 下 JSON 文件）
 * - 从备份恢复（JSON 自动写回 MySQL，密码保持不变）
 */
export default function BackupCard({ backups }) {
  const { message: messageApi } = AntApp.useApp();
  const [plan, setPlan] = useState(null);
  const [backing, setBacking] = useState(false);
  const [planLoading, setPlanLoading] = useState(true);
  const [deleting, setDeleting] = useState(null);

  const delBackup = async (name) => {
    setDeleting(name);
    try {
      await api(`/api/backups/${encodeURIComponent(name)}`, { method: 'DELETE' });
      messageApi.success('备份已删除');
      window.dispatchEvent(new CustomEvent('gm-backup-done'));
    } catch (e) { messageApi.error(e.message); }
    finally { setDeleting(null); }
  };
  // 恢复流程：先 Popconfirm 确认，确认后才真正弹文件选择框（受控隐藏 input）
  const [restoreConfirm, setRestoreConfirm] = useState(false);
  const restoreInputRef = useRef(null);

  useEffect(() => {
    api('/api/settings/backup-plan').then(setPlan).catch(() => {}).finally(() => setPlanLoading(false));
  }, []);

  const savePlan = async (patch) => {
    const next = { ...plan, ...patch };
    setPlan(next); // 乐观更新
    try {
      const saved = await api('/api/settings/backup-plan', { method: 'PUT', body: next });
      setPlan(saved);
      messageApi.success('备份计划已保存');
    } catch (e) {
      messageApi.error(e.message);
    }
  };

  const backupNow = async () => {
    setBacking(true);
    try {
      const r = await api('/api/settings/backup-now', { method: 'POST' });
      messageApi.success(`备份完成：${r.file}`);
      window.dispatchEvent(new CustomEvent('gm-backup-done'));
    } catch (e) { messageApi.error(e.message); }
    finally { setBacking(false); }
  };

  const doRestore = ({ file }) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const payload = JSON.parse(String(reader.result));
        await api('/api/settings/restore', { method: 'POST', body: payload });
        messageApi.success('恢复完成，页面即将刷新');
        setTimeout(() => location.reload(), 1200);
      } catch (e) { messageApi.error(`恢复失败：${e.message}`); }
    };
    reader.onerror = () => messageApi.error('读取备份文件失败');
    reader.readAsText(file);
  };

  return <Card title="数据备份与恢复" className="settings-card">
    <Space direction="vertical" style={{ width: '100%' }} size="middle">
      <div>
        <Typography.Text strong>自动备份计划</Typography.Text>
        {planLoading || !plan ? <Typography.Text type="secondary" style={{ marginLeft: 12 }}>加载中…</Typography.Text> : (
          <Row gutter={12} style={{ marginTop: 8 }} align="middle">
            <Col><Space><Switch checked={plan.enabled} onChange={(v) => savePlan({ enabled: v })} checkedChildren="开" unCheckedChildren="关" /><Typography.Text>启用</Typography.Text></Space></Col>
            <Col>
              <Select value={plan.freq} options={FREQ_OPTIONS} style={{ width: 100 }} onChange={(v) => savePlan({ freq: v })} disabled={!plan.enabled} />
            </Col>
            <Col>
              <Select value={plan.hour} options={HOUR_OPTIONS} style={{ width: 140 }} onChange={(v) => savePlan({ hour: v })} disabled={!plan.enabled} />
            </Col>
            <Col>
              <Space>
                <InputNumber min={1} max={365} value={plan.retentionDays} onChange={(v) => v && savePlan({ retentionDays: v })} disabled={!plan.enabled} style={{ width: 80 }} />
                <Typography.Text>天轮换</Typography.Text>
              </Space>
            </Col>
          </Row>
        )}
        <Typography.Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0 }}>
          备份写入 data/backups/（JSON，含谷子、想吃清单与设置，不含访问密码），超过保留天数自动轮换；回收站过期清理周期与此相同。
        </Typography.Paragraph>
      </div>

      <Space wrap>
        <Button type="primary" icon={<CloudUploadOutlined />} loading={backing} onClick={backupNow}>立即备份</Button>
        <Popconfirm
          title="恢复会覆盖现有全部数据"
          description="将清空当前谷子与想吃清单后导入备份内容，密码保持不变。建议先「立即备份」一份。"
          okText="我已确认，选择备份文件"
          okButtonProps={{ danger: true }}
          cancelText="取消"
          open={restoreConfirm}
          onOpenChange={setRestoreConfirm}
          onConfirm={() => restoreInputRef.current?.click()}
        >
          <Button danger icon={<UploadOutlined />}>从备份恢复</Button>
        </Popconfirm>
        {/* 确认后才触发的真实上传入口：隐藏 input + ref 手动 click */}
        <input
          type="file"
          ref={restoreInputRef}
          accept=".json"
          style={{ display: 'none' }}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) doRestore({ file: f }); e.target.value = ''; }}
        />
      </Space>

      <div>
        <Typography.Text type="secondary">备份历史：</Typography.Text>
        <div className="backup-list">
          {backups.length ? backups.map((b) => <div className="backup-item" key={b.name}>
            <span>{b.name}</span>
            <Typography.Text type="secondary">{new Date(b.mtime).toLocaleDateString('zh-CN')}</Typography.Text>
            <Button size="small" icon={<DownloadOutlined />} href={`/api/backups/${encodeURIComponent(b.name)}`}>下载</Button>
            <Popconfirm title={`删除 ${b.name}？`} description="删除后不可恢复，确认吗？" okText="删除" okButtonProps={{ danger: true }} cancelText="取消" onConfirm={() => delBackup(b.name)}>
              <Button size="small" danger icon={<DeleteOutlined />} loading={deleting === b.name} />
            </Popconfirm>
          </div>) : <Typography.Text type="secondary">暂无备份，点「立即备份」生成第一份</Typography.Text>}
        </div>
      </div>
    </Space>
  </Card>;
}
