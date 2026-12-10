import { useEffect, useState } from 'react';
import { GlobalOutlined, SmileOutlined, TagsOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import LibManager from './LibManager';

/**
 * 谷子字典管理（类型 / IP / 角色库）：入口按钮 + 弹层。
 * 从设置页迁到"我的谷子"——它们本就是谷子数据的字典，靠近数据源更符合
 * HIG layout.md / progressive disclosure，同时把设置页从三层压回两层。
 */
export function useLibMenu({ types, settings, onSettingsChange }) {
  const [libOpen, setLibOpen] = useState(null);
  const [libs, setLibs] = useState({
    ipLib: settings?.ipLib || [],
    characterLib: settings?.characterLib || [],
  });

  useEffect(() => {
    setLibs({ ipLib: settings?.ipLib || [], characterLib: settings?.characterLib || [] });
  }, [settings]);

  const LIB_META = {
    type: {
      title: '谷子类型',
      items: types || [],
      add: (v) => api('/api/settings/types', { method: 'POST', body: { type: v } }).then((r) => onSettingsChange?.(r)),
      remove: (v) => api(`/api/settings/types/${encodeURIComponent(v)}`, { method: 'DELETE' }).then((r) => onSettingsChange?.(r)),
    },
    ip: {
      title: 'IP 库',
      items: libs.ipLib,
      add: (v) => api('/api/settings/lib/ip', { method: 'POST', body: { value: v } })
        .then((r) => { setLibs((p) => ({ ...p, ipLib: r.ipLib || [...p.ipLib, v] })); onSettingsChange?.(r); }),
      remove: (v) => api(`/api/settings/lib/ip/${encodeURIComponent(v)}`, { method: 'DELETE' })
        .then((r) => { setLibs((p) => ({ ...p, ipLib: r.ipLib || p.ipLib.filter((x) => x !== v) })); onSettingsChange?.(r); }),
    },
    character: {
      title: '角色库',
      items: libs.characterLib,
      add: (v) => api('/api/settings/lib/character', { method: 'POST', body: { value: v } })
        .then((r) => { setLibs((p) => ({ ...p, characterLib: r.characterLib || [...p.characterLib, v] })); onSettingsChange?.(r); }),
      remove: (v) => api(`/api/settings/lib/character/${encodeURIComponent(v)}`, { method: 'DELETE' })
        .then((r) => { setLibs((p) => ({ ...p, characterLib: r.characterLib || p.characterLib.filter((x) => x !== v) })); onSettingsChange?.(r); }),
    },
  };

  return { libOpen, setLibOpen, libMeta: libOpen ? LIB_META[libOpen] : null };
}

/** 三个入口按钮（放进我的谷子页的筛选行） */
export function LibMenuButtons({ setLibOpen }) {
  return <>
    <button type="button" className="lib-entry-btn" onClick={() => setLibOpen('type')}>
      <TagsOutlined /> 类型
    </button>
    <button type="button" className="lib-entry-btn" onClick={() => setLibOpen('ip')}>
      <GlobalOutlined /> IP 库
    </button>
    <button type="button" className="lib-entry-btn" onClick={() => setLibOpen('character')}>
      <SmileOutlined /> 角色库
    </button>
  </>;
}

/** 弹层本体 */
export function LibMenuModal({ libOpen, setLibOpen, libMeta }) {
  if (!libMeta) return null;
  return <LibManager
    open={Boolean(libOpen)}
    onClose={() => setLibOpen(null)}
    title={libMeta.title}
    items={libMeta.items}
    onAdd={libMeta.add}
    onRemove={libMeta.remove}
  />;
}
