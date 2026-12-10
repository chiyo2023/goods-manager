/**
 * 统一的图片入口组件：上传、编辑（裁剪 / 旋转 / 翻转）、放大预览。
 *
 * 取值语义与 antd Upload 完全一致（fileList 数组），所以可以直接挂在 Form.Item 上：
 *   <Form.Item name="photos" getValueFromEvent={normFile}><ImageEditor maxCount={12} /></Form.Item>
 * 也可以在表单之外自己用 useState 承接 value / onChange（壁纸就是这样用的）。
 * 兼容 antd Upload 风格的 valuePropName="fileList" 写法：此时用 fileList 属性传值。
 */
import { useRef, useState } from 'react';
import { App as AntApp, Button, Image, Upload } from 'antd';
import { EditOutlined, PlusOutlined, RotateRightOutlined } from '@ant-design/icons';
import { uploadFiles } from '../api/client';
import ImageCropModal, { rotateImageBlob } from './ImageCropModal';

/** 后端存的是 URL 字符串数组，Upload 需要的是 fileList 文件对象数组 */
export const toFileList = (photos) => {
  const arr = Array.isArray(photos) ? photos : photos ? [photos] : [];
  return arr.map((url, i) => ({
    uid: `${i}-${url}`,
    name: String(url).split('/').pop() || `图片${i + 1}`,
    status: 'done',
    url,
  }));
};

/** Upload 的 onChange 事件里取 fileList 作为表单值 */
export const normFile = (e) => (Array.isArray(e) ? e : e?.fileList);

/** 取出 fileList 里每一项的可用地址（旧图取 url，刚上传的取 response） */
export const fileListToUrls = (fileList) => (fileList || [])
  .map((f) => f?.url || f?.response?.urls?.[0])
  .filter(Boolean);

/** 上传成功后把地址回填到 file item 上，列表项从此都能直接用 url 取值 */
const withUrl = (file) => {
  const url = fileListToUrls([file])[0];
  return url ? { ...file, url } : file;
};

const fileNameOf = (file, ext) => {
  const base = String(file?.name || 'image').replace(/\.[^./\\]+$/, '') || 'image';
  return `${base}.${ext}`;
};

/**
 * 用编辑后的新图替换列表里的某一项。
 * 注意 thumbUrl：留空会让 antd 拿 originFileObj 重新生成缩略图，而 originFileObj 此时还是旧图，
 * 结果就是「列表里一直显示编辑前的画面」；所以这里把 thumbUrl 直接指向新图，
 * originFileObj 也换成新图（antd 见 thumbUrl 已定义就不会再生成，两者语义一致）。
 */
const replacedItem = (item, file, url) => ({
  ...item,
  name: file.name,
  url,
  status: 'done',
  response: undefined,
  thumbUrl: url,
  originFileObj: file,
  size: file.size,
  type: file.type,
});

export default function ImageEditor({
  value,
  fileList: fileListProp,
  onChange,
  maxCount = 12,
  listType = 'picture-card',
  accept = 'image/*',
  buttonText = '上传',
  ...rest
}) {
  const { message: messageApi } = AntApp.useApp();
  const [rotatingUid, setRotatingUid] = useState('');
  const [editing, setEditing] = useState(null);
  const [previewIndex, setPreviewIndex] = useState(-1);

  // 受控值：普通用法传 value；配合 Form.Item 的 valuePropName="fileList" 时传的是 fileList
  const fileList = Array.isArray(value) ? value : Array.isArray(fileListProp) ? fileListProp : [];
  const urls = fileListToUrls(fileList);
  // 上传和编辑都是异步的，用 ref 取最新列表，避免把期间新加的图片覆盖掉
  const listRef = useRef(fileList);
  listRef.current = fileList;
  const emit = (list) => onChange?.(list.map(withUrl));

  const upload = async ({ file, onSuccess, onError }) => {
    try {
      const result = await uploadFiles(file);
      onSuccess?.(result);
    } catch (e) {
      messageApi.error(e.message);
      onError?.(e);
    }
  };

  /** 快速向右旋转 90°：直接出图上传，然后替换列表里的那一项 */
  const rotate = async (file) => {
    const url = file.url || file.response?.urls?.[0];
    if (!url) return;
    setRotatingUid(file.uid);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('无法读取原图片');
      const objectUrl = URL.createObjectURL(await response.blob());
      try {
        const rotated = await rotateImageBlob(objectUrl, 90);
        const next = new File([rotated], fileNameOf(file, 'jpg'), { type: 'image/jpeg' });
        const result = await uploadFiles(next);
        emit(listRef.current.map((item) => (item.uid === file.uid
          ? replacedItem(item, next, result.urls[0])
          : item)));
        messageApi.success('图片已向右旋转');
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch (e) {
      messageApi.error(`图片旋转失败：${e.message}`);
    } finally {
      setRotatingUid('');
    }
  };

  /** 编辑弹窗确认后的新图：上传并用它替换原图（旧图会在保存谷子时被后端回收） */
  const applyEdited = async (file) => {
    const target = editing;
    const result = await uploadFiles(file);
    emit(listRef.current.map((item) => (item.uid === target?.uid
      ? replacedItem(item, file, result.urls[0])
      : item)));
    setEditing(null);
    messageApi.success('图片已更新');
  };

  const itemRender = (originNode, file) => {
    const url = file.url || file.response?.urls?.[0];
    const ready = file.status === 'done' && url;
    return <div className="image-editor-item">
      {originNode}
      {ready && <div className="image-editor-actions">
        <Button
          type="text"
          size="small"
          title="编辑：裁剪 / 旋转 / 翻转"
          aria-label={`编辑 ${file.name || '图片'}`}
          icon={<EditOutlined />}
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); setEditing({ uid: file.uid, url, name: file.name }); }}
        />
        <Button
          type="text"
          size="small"
          title="向右旋转"
          aria-label={`向右旋转 ${file.name || '图片'}`}
          icon={<RotateRightOutlined />}
          loading={rotatingUid === file.uid}
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); rotate(file); }}
        />
      </div>}
    </div>;
  };

  return <>
    <Upload
      {...rest}
      accept={accept}
      multiple={maxCount > 1}
      maxCount={maxCount}
      listType={listType}
      fileList={fileList}
      customRequest={upload}
      onChange={({ fileList: next }) => emit(next)}
      onPreview={(file) => {
        const index = urls.indexOf(file.url || file.response?.urls?.[0]);
        setPreviewIndex(index >= 0 ? index : 0);
      }}
      itemRender={itemRender}
    >
      <div className="image-editor-trigger">
        <PlusOutlined />
        <div style={{ marginTop: 8 }}>{buttonText}</div>
      </div>
    </Upload>
    {/* 列表里的缩略图来自 Upload，用一组隐藏的 Image 承接放大预览（可左右切换） */}
    <Image.PreviewGroup
      preview={{
        open: previewIndex >= 0,
        current: previewIndex,
        onChange: setPreviewIndex,
        onOpenChange: (next) => { if (!next) setPreviewIndex(-1); },
      }}
    >
      {urls.map((url) => <Image key={url} src={url} alt="" className="image-editor-preview" />)}
    </Image.PreviewGroup>
    <ImageCropModal
      open={Boolean(editing)}
      src={editing?.url}
      name={editing?.name}
      onCancel={() => setEditing(null)}
      onConfirm={applyEdited}
    />
  </>;
}
