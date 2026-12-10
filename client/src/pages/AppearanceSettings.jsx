import { useEffect, useRef, useState } from 'react';
import { App as AntApp, Button, Card, Col, Form, Input, Row, Select, Slider, Space, Typography } from 'antd';
import { api } from '../api/client';
import { CURATED_CARDS, DEFAULT_TYPES } from '../constants';
import ImageEditor, { toFileList } from '../components/ImageEditor';
import ThemePackGrid from '../components/ThemePackGrid';

/**
 * 外观设置页（从设置页迁入，挂"我的"子菜单「外观」）：
 * 仓库名称 + 主题方案（实时预览）+ 壁纸 + 一言分类（多选）+ 看板卡片。
 */
export default function AppearanceSettings({ settings, types = DEFAULT_TYPES, onSaved, onTheme }) {
  const { message: messageApi } = AntApp.useApp();
  const [form] = Form.useForm();
  const [wallpaperFiles, setWallpaperFiles] = useState([]);
  const [draftTheme, setDraftTheme] = useState(null);
  const draftRef = useRef(null);
  draftRef.current = draftTheme;
  const settingsRef = useRef(null);
  settingsRef.current = settings;
  const wallpaper = Form.useWatch('wallpaper', form) || settings.dashboard?.wallpaper || '';
  const lastWallpaper = useRef(null);
  // 卸载时若有未保存的主题预览，回滚为已存主题（避免回外观页保存旧值）
  useEffect(() => () => {
    if (draftRef.current) onTheme({ key: settingsRef.current.theme, customColor: settingsRef.current.customColor || '' });
  }, []);

  useEffect(() => {
    form.setFieldsValue({ title: settings.title, ...settings.dashboard, hitokotoCategory: Array.isArray(settings.dashboard?.hitokotoCategory) ? settings.dashboard.hitokotoCategory : (settings.dashboard?.hitokotoCategory ? [settings.dashboard.hitokotoCategory] : ['random']) });
    setWallpaperFiles(toFileList(settings.dashboard?.wallpaper || ''));
  }, [settings, form]);

  const onWallpaperChange = (list) => {
    setWallpaperFiles(list);
    const url = list[0]?.url || list[0]?.response?.urls?.[0] || '';
    if (!url && list.length) return;
    lastWallpaper.current = url;
    form.setFieldValue('wallpaper', url);
  };

  const save = async (v) => {
    try {
      const d = settings.dashboard || {};
      const themeKey = draftTheme?.key || settings.theme;
      const customColor = themeKey === 'custom'
        ? (draftTheme?.customColor || settings.customColor || '#1677ff')
        : (settings.customColor || '');
      const r = await api('/api/settings', {
        method: 'PUT',
        body: {
          title: v.title,
          theme: themeKey,
          customColor,
          dashboard: {
            cards: v.cards || d.cards,
            hitokotoCategory: v.hitokotoCategory?.length ? v.hitokotoCategory : ['random'],
            wallpaper: v.wallpaper || '',
            wallpaperBlur: v.wallpaperBlur ?? d.wallpaperBlur,
            wallpaperMask: v.wallpaperMask ?? d.wallpaperMask,
          },
          types,
        },
      });
      setDraftTheme(null);
      onSaved(r);
      messageApi.success('外观已保存');
    } catch (e) { messageApi.error(e.message); }
  };

  return <Card title="外观设置">
    <Form form={form} layout="vertical" onFinish={save}>
      <Form.Item name="title" label="仓库名称"><Input placeholder="我的谷仓" /></Form.Item>
      <Form.Item label="主题方案" extra="点击即实时预览，点「保存设置」后生效持久化">
        <ThemePackGrid
          current={settings.theme}
          draft={draftTheme}
          customColor={settings.customColor}
          onPick={(key, color) => {
            setDraftTheme({ key, customColor: color || '' });
            onTheme({ key, customColor: color || settings.customColor || '' });
          }}
          onCustomColor={(hex) => {
            setDraftTheme({ key: 'custom', customColor: hex });
            onTheme({ key: 'custom', customColor: hex });
          }}
        />
      </Form.Item>
      <Form.Item name="wallpaper" label="壁纸链接" extra="粘贴图片链接或用下方上传">
        <Input placeholder="https://… 或上传后自动填入" />
      </Form.Item>
      <Form.Item label="壁纸图片" extra="上传后自动填入链接；可裁剪/旋转/翻转">
        <ImageEditor maxCount={1} value={wallpaperFiles} onChange={onWallpaperChange} buttonText="上传壁纸" />
      </Form.Item>
      <Row gutter={16}>
        <Col xs={24} sm={12}><Form.Item name="wallpaperBlur" label="壁纸模糊度"><Slider min={0} max={30} /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="wallpaperMask" label="遮罩浓度（%）"><Slider min={0} max={90} /></Form.Item></Col>
      </Row>
      {wallpaper && <div className="wallpaper-preview" style={{ backgroundImage: `url("${wallpaper}")` }} />}
      <Form.Item name="hitokotoCategory" label="一言分类（可多选，随机池从中抽取）">
        <Select mode="multiple" options={[['random', '随机'], ['a', '动画'], ['b', '漫画'], ['c', '游戏']].map(([value, label]) => ({ value, label }))} />
      </Form.Item>
      <Form.Item name="cards" label="看板卡片展示">
        <Select mode="multiple" options={CURATED_CARDS.map(([value, label]) => ({ value, label }))} />
      </Form.Item>
      <Space>
        <Button type="primary" htmlType="submit">保存设置</Button>
      </Space>
    </Form>
  </Card>;
}
