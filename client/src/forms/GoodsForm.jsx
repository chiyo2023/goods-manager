import { useEffect, useState } from 'react';
import { App as AntApp, AutoComplete, Button, Col, Divider, Form, Input, Modal, Row, Select, Space } from 'antd';
import { BarcodeOutlined, DeleteOutlined, PrinterOutlined, ScanOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import { STATUS, TYPES, CURRENCIES } from '../constants';
import { printBarcode } from '../utils/printBarcode';
import ImageEditor, { fileListToUrls, normFile, toFileList } from '../components/ImageEditor';
import BarcodeScanner from '../components/BarcodeScanner';

const SOLD_PLATFORMS = ['闲鱼', '煤炉', '咸鱼', '微店', '转转', '其他'];

export default function GoodsForm({ open, initial, types = TYPES, onClose, onSaved, onConflictEdit, onDeleted }) {
  const { message: messageApi, modal: modalApi } = AntApp.useApp();
  const [form] = Form.useForm();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [tagOptions, setTagOptions] = useState([]);
  // IP / 角色库：自动补全候选 + 提交时校验（不在库则询问是否自动加入）
  const [lib, setLib] = useState({ ipLib: [], characterLib: [] });
  const status = Form.useWatch('status', form);
  const barcode = Form.useWatch('barcode', form); // 响应式监听：生成/扫描/编辑带入时刷新打印按钮

  useEffect(() => {
    if (!open) return;
    api('/api/audit/tags').then((list) => setTagOptions(list.map((t) => ({ value: t.name })))).catch(() => {});
    api('/api/bootstrap').then((b) => setLib({ ipLib: b.settings?.ipLib || [], characterLib: b.settings?.characterLib || [] })).catch(() => {});
  }, [open]);

  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        type: '其他', status: '在库', quantity: 1, currency: 'CNY',
        ...(initial || {}),
        tags: Array.isArray(initial?.tags) ? initial.tags : String(initial?.tags || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean),
        photos: toFileList(initial?.photos),
      });
    }
  }, [open, initial, form]);

  /** 提交前校验 IP/角色是否在库：不在则询问是否自动加入，同意后先入库再保存 */
  const submit = async (values) => {
    const missing = [];
    if (values.ip && !lib.ipLib.includes(values.ip)) missing.push({ kind: 'ip', label: 'IP', value: values.ip });
    if (values.character && !lib.characterLib.includes(values.character)) missing.push({ kind: 'character', label: '角色', value: values.character });
    const doSave = () => save(values);
    if (missing.length) {
      modalApi.confirm({
        title: '加入 IP / 角色库？',
        content: `${missing.map((m) => `${m.label}“${m.value}”`).join('、')} 还不在库里，自动加入后下次可直接选用。`,
        okText: '加入并保存',
        cancelText: '仅保存',
        onOk: async () => {
          try {
            for (const m of missing) await api(`/api/settings/lib/${m.kind}`, { method: 'POST', body: { value: m.value } });
            const b = await api('/api/bootstrap');
            setLib({ ipLib: b.settings?.ipLib || [], characterLib: b.settings?.characterLib || [] });
          } catch (_) { /* 入库失败不阻塞保存 */ }
          doSave();
        },
        onCancel: doSave,
      });
      return;
    }
    doSave();
  };

  const save = async (values) => {
    try {
      const body = { ...values, tags: Array.isArray(values.tags) ? values.tags.join('，') : String(values.tags || ''), photos: fileListToUrls(values.photos) };
      const r = initial
        ? await api(`/api/goods/${initial.id}`, { method: 'PUT', body })
        : await api('/api/goods', { method: 'POST', body });
      messageApi.success(initial ? '已保存' : '已添加');
      onSaved(r);
    } catch (e) {
      if (e.conflictId && onConflictEdit) {
        modalApi.confirm({
          title: '条码已被占用',
          content: `${e.message}（${e.conflictName}）是否打开那条记录编辑？`,
          onOk: () => { onConflictEdit({ id: e.conflictId, name: e.conflictName }); },
        });
        return;
      }
      messageApi.error(e.message);
    }
  };

  const generateBarcode = () => {
    const value = `GM-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    form.setFieldValue('barcode', value);
    // 生成后立即询问是否打印（打印用当前表单里的名称，无需先保存）
    modalApi.confirm({
      title: '条码已生成，立即打印？',
      content: '可以贴到收纳盒/袋子上，扫码即可定位到这条谷子。',
      okText: '立即打印',
      cancelText: '稍后',
      onOk: () => printBarcode({ name: form.getFieldValue('name') || '谷子', barcode: value }, (e) => messageApi.error(`打印失败：${e?.message || e}`)),
    });
  };

  return <Modal open={open} title={initial ? '编辑谷子' : '添加谷子'} onCancel={onClose} footer={null} destroyOnHidden width={720} className="modal-goods-form">
    <Form form={form} layout="vertical" onFinish={submit}>
      <Row gutter={12}>
        <Col span={24}><Form.Item name="name" label="谷子名称"><Input placeholder="留空则自动生成" /></Form.Item></Col>
        {/* 审查遗漏④：手机端三列 ⅓ 宽太局促，type/status/currency 改响应式 */}
        <Col xs={8} sm={8}><Form.Item name="type" label="谷子类型" rules={[{ required: true }]}><Select getPopupContainer={(trigger) => trigger.parentElement} options={types.map((x) => ({ label: x, value: x }))} /></Form.Item></Col>
        <Col xs={8} sm={8}><Form.Item name="status" label="状态"><Select getPopupContainer={(trigger) => trigger.parentElement} options={STATUS.map((x) => ({ label: x, value: x }))} /></Form.Item></Col>
        <Col xs={8} sm={8}><Form.Item name="currency" label="币种"><Select options={CURRENCIES.map((c) => ({ label: c, value: c }))} /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="ip" label="IP" rules={[{ required: true }]}><AutoComplete options={lib.ipLib.map((v) => ({ value: v }))} filterOption={(input, opt) => opt.value.toLowerCase().includes(input.toLowerCase())} placeholder="输入或从库中选择" /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="character" label="角色" rules={[{ required: true }]}><AutoComplete options={lib.characterLib.map((v) => ({ value: v }))} filterOption={(input, opt) => opt.value.toLowerCase().includes(input.toLowerCase())} placeholder="输入或从库中选择" /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="series" label="系列"><Input /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="purchaseDate" label="购买日期" rules={[{ required: !initial || Boolean(initial.purchaseDate) }]}><Input type="date" /></Form.Item></Col>
        <Col xs={12} sm={6}><Form.Item name="price" label="购入价格"><Input type="number" min={0} /></Form.Item></Col>
        <Col xs={12} sm={6}><Form.Item name="quantity" label="数量"><Input type="number" min={1} /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="location" label="存放位置"><Input /></Form.Item></Col>
        {/* 预定到货：仅在 status=预定时展示 */}
        {status === '预定' && <Col xs={24} sm={12}><Form.Item name="expectedDate" label="预计到货日期"><Input type="date" /></Form.Item></Col>}
        <Col span={24}>
          <Form.Item label="条码">
            <Space.Compact block className="barcode-compact">
              <Form.Item name="barcode" noStyle>
                <Input prefix={<BarcodeOutlined />} size="large" />
              </Form.Item>
              <Button icon={<ScanOutlined />} size="large" onClick={() => setScannerOpen(true)}>扫描</Button>
              <Button onClick={generateBarcode} size="large">生成</Button>
              {/* 仅当已填条码时显示打印（编辑已有条码的记录 / 生成后） */}
              {barcode && <Button icon={<PrinterOutlined />} size="large" onClick={() => printBarcode({ name: form.getFieldValue('name') || '谷子', barcode }, (e) => messageApi.error(`打印失败：${e?.message || e}`))}>打印</Button>}
            </Space.Compact>
          </Form.Item>
        </Col>
        <Col span={24}><Form.Item name="tags" label="标签"><Select
          mode="tags"
          tokenSeparators={[',', '，', '、']}
          options={tagOptions}
          placeholder="输入或选择标签，逗号分隔"
          getPopupContainer={(trigger) => trigger.parentElement}
        /></Form.Item></Col>
        <Col span={24}><Form.Item name="note" label="备注"><Input.TextArea rows={2} /></Form.Item></Col>
        <Col span={24}>
          <Form.Item
            name="photos"
            label="图片"
            getValueFromEvent={normFile}
            extra="最多 12 张：点图片右下角的按钮可编辑（裁剪 / 旋转 / 翻转）或快速右转，点图片可放大预览"
          >
            <ImageEditor maxCount={12} />
          </Form.Item>
        </Col>
      </Row>

      {/* 已出：回血记录（售价/日期/平台） */}
      {status === '已出' && <>
        <Divider orientation="left">出物回血</Divider>
        <Row gutter={12}>
          {/* 审查遗漏③：手机端 ⅓ 列的日期框显示不全，改响应式 */}
          <Col xs={24} sm={8}><Form.Item name="soldPrice" label="售出价格"><Input type="number" min={0} /></Form.Item></Col>
          <Col xs={24} sm={8}><Form.Item name="soldDate" label="售出日期"><Input type="date" /></Form.Item></Col>
          <Col xs={24} sm={8}><Form.Item name="soldPlatform" label="售出平台"><AutoComplete options={SOLD_PLATFORMS.map((p) => ({ value: p }))} /></Form.Item></Col>
        </Row>
      </>}

      <Space>
        <Button onClick={onClose}>取消</Button>
        <Button type="primary" htmlType="submit">保存</Button>
        {/* 编辑已有记录：删除入口收进弹窗（列表卡片双列后不再放删除） */}
        {initial?.id && <Button danger icon={<DeleteOutlined />} onClick={() => {
          modalApi.confirm({
            title: '确定删除这条谷子？',
            content: '删除后移入回收站，30 天内可还原。',
            okText: '删除',
            okButtonProps: { danger: true },
            cancelText: '取消',
            onOk: async () => {
              try {
                await api(`/api/goods/${initial.id}`, { method: 'DELETE' });
                messageApi.success('已移入回收站（30 天后自动清理）');
                onClose();
                onDeleted?.();
              } catch (e) { messageApi.error(e.message); }
            },
          });
        }} />}
      </Space>
    </Form>
    <BarcodeScanner
      open={scannerOpen}
      onClose={() => setScannerOpen(false)}
      onDetected={async (value) => {
        form.setFieldValue('barcode', value);
        setScannerOpen(false);
        // 条码反查：本地历史有同条码记录就带出字段，省去重复录入
        try {
          const r = await api(`/api/goods/lookup?barcode=${encodeURIComponent(value)}`);
          if (r.found && r.fields) {
            const f = r.fields;
            const patch = {};
            // 只填当前为空的字段，避免覆盖已编辑内容
            for (const [k, v] of Object.entries(f)) if (!form.getFieldValue(k)) patch[k] = v;
            if (Object.keys(patch).length) {
              form.setFieldsValue(patch);
              messageApi.success('已从历史记录带出信息');
            }
          }
        } catch (_) { /* 反查失败静默，不影响录入 */ }
      }}
    />
  </Modal>;
}
