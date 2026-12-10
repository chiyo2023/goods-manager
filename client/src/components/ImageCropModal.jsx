/**
 * 图片编辑弹窗：裁剪 / 缩放 / 旋转 / 翻转，确认后输出编辑好的图片文件。
 *
 * 几个刻意的设计：
 * - 打开时先把图片 fetch 成本地 blob 再编辑：`/uploads` 受登录保护、外链可能没有 CORS 头，
 *   直接喂给 canvas 会污染画布导致导出失败；blob: 地址是同源的，能安全绘制与导出。
 * - 翻转直接烘焙进图片内容（预览与输出天然一致），旋转交给 Cropper 的 rotation，
 *   导出时按 react-easy-crop 官方 getCroppedImg 的算法还原，保证「所见即所得」。
 * - Cropper 必须等 Modal 的缩放动画结束再挂载，否则容器 rect 被 transform 缩小，
 *   据此算出的裁剪框尺寸会错位（react-easy-crop 已知问题 #428）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { App as AntApp, Button, Modal, Segmented, Slider, Space, Spin, Typography } from 'antd';
import { RotateLeftOutlined, RotateRightOutlined, SwapOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons';
import Cropper from 'react-easy-crop';

/** 裁剪比例：origin 表示跟随原图比例（即只做旋转/缩放裁边，不改变画面比例） */
const RATIOS = [['origin', '原图'], ['1:1', '1:1'], ['4:3', '4:3'], ['3:4', '3:4'], ['16:9', '16:9']];
const RATIO_VALUE = { '1:1': 1, '4:3': 4 / 3, '3:4': 3 / 4, '16:9': 16 / 9 };
const MAX_ZOOM = 3;
/** 带透明通道的格式编辑后仍输出 PNG，避免 JPEG 把透明背景压成黑块 */
const KEEP_ALPHA = /\.(png|webp|avif)(\?|#|$)/i;

const toRadian = (deg) => (deg * Math.PI) / 180;

/** 一张图旋转任意角度后占用的外接矩形尺寸 */
export function rotatedBox(width, height, rotation) {
  const rad = toRadian(rotation);
  return {
    width: Math.round(Math.abs(Math.cos(rad) * width) + Math.abs(Math.sin(rad) * height)),
    height: Math.round(Math.abs(Math.sin(rad) * width) + Math.abs(Math.cos(rad) * height)),
  };
}

/** 读取图片，拿到底层 Image 才能画进 canvas */
export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    // blob:/data: 本来就是同源内容，给它们设 crossOrigin 反而可能触发怪异行为
    if (!/^(blob:|data:)/.test(src)) image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('图片加载失败'));
    image.src = src;
  });
}

/** 画布导出成 Blob（JPEG 不支持透明，调用方负责铺白底） */
function toBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('图片导出失败'))), mime, quality);
  });
}

/** 按 90° 的整数倍旋转整张图，返回 Blob（图片列表上的「快速旋转」用它） */
export async function rotateImageBlob(src, degrees = 90) {
  const image = await loadImage(src);
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalHeight;
  canvas.height = image.naturalWidth;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('当前浏览器不支持图片编辑');
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(toRadian(degrees));
  context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
  return toBlob(canvas, 'image/jpeg', 0.92);
}

/** 把旋转后画布上的 crop 区域抠出来，返回 Blob */
export async function cropToBlob(src, area, rotation, mime = 'image/jpeg', quality = 0.92) {
  const image = await loadImage(src);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('当前浏览器不支持图片编辑');

  const box = rotatedBox(image.naturalWidth, image.naturalHeight, rotation);
  canvas.width = box.width;
  canvas.height = box.height;
  if (mime === 'image/jpeg') {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(toRadian(rotation));
  context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);

  const data = context.getImageData(area.x, area.y, area.width, area.height);
  canvas.width = area.width;
  canvas.height = area.height;
  context.putImageData(data, 0, 0);
  return toBlob(canvas, mime, quality);
}

/** 把 URL 读成同源 blob 地址，供 canvas 安全使用 */
async function toLocalUrl(src) {
  const response = await fetch(src);
  if (!response.ok) throw new Error('图片读取失败');
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('这不是一张图片');
  return URL.createObjectURL(blob);
}

export default function ImageCropModal({ open, src, name, onCancel, onConfirm }) {
  const { message: messageApi } = AntApp.useApp();
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [source, setSource] = useState('');
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [ratio, setRatio] = useState('origin');
  const [naturalAspect, setNaturalAspect] = useState(1);
  const [area, setArea] = useState(null);
  const objectUrls = useRef([]);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  // 组件卸载（Modal 用 destroyOnHidden，关闭即卸载）时统一释放 blob 地址
  useEffect(() => () => {
    objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
    objectUrls.current = [];
  }, []);

  const close = useCallback(() => cancelRef.current?.(), []);

  useEffect(() => {
    if (!open || !src) return undefined;
    let cancelled = false;
    setReady(false);
    setFailed(false);
    setSource('');
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
    setRatio('origin');
    setArea(null);
    setLoading(true);
    toLocalUrl(src)
      .then((url) => {
        if (cancelled) { URL.revokeObjectURL(url); return; }
        objectUrls.current.push(url);
        setSource(url);
      })
      .catch((e) => {
        if (cancelled) return;
        setFailed(true);
        messageApi.error(`这张图片无法编辑：${e.message}`);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, src, messageApi]);

  /** 翻转：把镜像结果烘焙成新图，预览和导出结果一致 */
  const flip = async (horizontal) => {
    if (!source) return;
    try {
      const image = await loadImage(source);
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('当前浏览器不支持图片编辑');
      context.translate(horizontal ? canvas.width : 0, horizontal ? 0 : canvas.height);
      context.scale(horizontal ? -1 : 1, horizontal ? 1 : -1);
      context.drawImage(image, 0, 0);
      const blob = await toBlob(canvas, 'image/png');
      const url = URL.createObjectURL(blob);
      objectUrls.current.push(url);
      setSource(url);
      setCrop({ x: 0, y: 0 });
      setArea(null);
    } catch (e) {
      messageApi.error(e.message);
    }
  };

  const save = async () => {
    if (!source || !area?.width || !area?.height) {
      messageApi.warning('请先拖动图片，确定要保留的画面范围');
      return;
    }
    setSaving(true);
    try {
      const mime = KEEP_ALPHA.test(src) ? 'image/png' : 'image/jpeg';
      const ext = mime === 'image/png' ? 'png' : 'jpg';
      const blob = await cropToBlob(source, area, rotation, mime);
      const base = String(name || 'image').replace(/\.[^./\\]+$/, '') || 'image';
      await onConfirm?.(new File([blob], `${base}.${ext}`, { type: mime }));
    } catch (e) {
      messageApi.error(`图片处理失败：${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  return <Modal
    open={open}
    title={name ? `编辑图片 · ${name}` : '编辑图片'}
    width={560}
    okText="保存"
    cancelText="取消"
    confirmLoading={saving}
    okButtonProps={{ disabled: loading || !source || failed }}
    maskClosable={false}
    destroyOnHidden
    onOk={save}
    onCancel={close}
    afterOpenChange={setReady}
  >
    <div className="image-crop-stage">
      {ready && source
        ? <Cropper
          image={source}
          crop={crop}
          zoom={zoom}
          rotation={rotation}
          aspect={ratio === 'origin' ? naturalAspect : RATIO_VALUE[ratio]}
          minZoom={1}
          maxZoom={MAX_ZOOM}
          zoomWithScroll={false}
          objectFit="contain"
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={(_, pixels) => setArea(pixels)}
          onMediaLoaded={(size) => setNaturalAspect((size.naturalWidth / size.naturalHeight) || 1)}
        />
        : <Spin spinning={loading} tip="图片加载中…"><div className="image-crop-placeholder" /></Spin>}
    </div>
    <Space orientation="vertical" size={8} style={{ width: '100%', marginTop: 12 }}>
      <Space wrap size={4}>
        <Segmented size="small" value={ratio} options={RATIOS.map(([value, label]) => ({ value, label }))} onChange={setRatio} />
        <Button size="small" icon={<RotateLeftOutlined />} onClick={() => setRotation((r) => r - 90)}>左转</Button>
        <Button size="small" icon={<RotateRightOutlined />} onClick={() => setRotation((r) => r + 90)}>右转</Button>
        <Button size="small" icon={<SwapOutlined />} onClick={() => flip(true)}>水平翻转</Button>
        <Button size="small" icon={<SwapOutlined style={{ transform: 'rotate(90deg)' }} />} onClick={() => flip(false)}>垂直翻转</Button>
      </Space>
      <Space size={8}>
        <ZoomOutOutlined />
        <Slider style={{ width: 240 }} min={1} max={MAX_ZOOM} step={0.01} value={zoom} onChange={setZoom} />
        <ZoomInOutlined />
      </Space>
      <Typography.Text type="secondary">
        拖动图片调整位置，用滑块或双指缩放；保存后会以新图片替换原图（动图会变成静态图）。
      </Typography.Text>
    </Space>
  </Modal>;
}
