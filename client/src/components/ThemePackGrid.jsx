import { ColorPicker, Col, Row, Typography } from 'antd';
import { CheckOutlined, MoonOutlined } from '@ant-design/icons';
import { THEMES } from '../constants';

const COLOR_PRESETS = [
  '#d94675', '#eb2f96', '#722ed1', '#1677ff', '#13c2c2', '#52c41a', '#faad14', '#fa541c', '#8c8c8c',
  // 谷圈角色应援色
  '#39C5BB', // 初音绿
  '#66CCFF', // 天依蓝
  '#6EC6F1', // 蕾姆蓝
  '#B0A4E3', // 古典部紫
  '#2B2B2B', // 狂三梦魇
];

/**
 * 主题方案卡片网格（设计：theme-designer 智能体）：
 * 每卡 = 色板条（tint1→tint2→accent→deep 四段渐变）+ 方案名 + 角标
 * （「使用中」= 已保存的当前方案；「预览中」= 已点击未保存；🌙 = 暗色算法）。
 * 自定义卡展开取色器，改色即预览。
 */
export default function ThemePackGrid({ current, draft, customColor, onPick, onCustomColor }) {
  const activeKey = draft?.key || current;
  const isPreviewing = Boolean(draft && draft.key !== current);

  return <>
    <Row gutter={[8, 8]}>
      {Object.entries(THEMES).map(([key, t]) => {
        const active = activeKey === key;
        const packColor = key === 'custom' ? (draft?.customColor || customColor || '#1677ff') : t.colorPrimary;
        const darkPack = key === 'custom' ? false : t.algorithm === 'dark';
        const tint1 = key === 'custom' ? undefined : t.vars.tint1;
        const tint2 = key === 'custom' ? undefined : t.vars.tint2;
        return <Col xs={12} sm={8} key={key}>
          <button
            type="button"
            className={`theme-pack-card${active ? ' theme-pack-on' : ''}`}
            onClick={() => (key === 'custom' ? onPick('custom', draft?.customColor || customColor || '#1677ff') : onPick(key))}
          >
            <span
              className="theme-pack-strip"
              style={key === 'custom'
                ? { background: `linear-gradient(135deg, ${packColor}, ${packColor})` }
                : { background: `linear-gradient(135deg, ${tint1}, ${tint2} 45%, ${t.colorPrimary} 80%, ${t.vars.deep})` }}
            />
            <span className="theme-pack-name">
              {t.label}
              {darkPack && <MoonOutlined style={{ marginLeft: 4, fontSize: 12 }} />}
            </span>
            <span className="theme-pack-state">
              {active
                ? (isPreviewing ? <em className="theme-pack-preview">· 预览中</em> : <><CheckOutlined /> 使用中</>)
                : ''}
            </span>
          </button>
        </Col>;
      })}
    </Row>
    {activeKey === 'custom' && <div style={{ marginTop: 12 }}>
      <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>自定义颜色（改动即预览）：</Typography.Text>
      <ColorPicker
        presets={[{ label: '预设色板', colors: COLOR_PRESETS }]}
        showText
        disabledAlpha
        value={draft?.customColor || customColor || '#1677ff'}
        onChange={(_, hex) => onCustomColor(hex)}
      />
    </div>}
  </>;
}
