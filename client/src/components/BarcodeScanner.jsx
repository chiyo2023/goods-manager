import { useEffect, useRef, useState } from 'react';
import { App as AntApp, Button, Input, Modal, Select, Space, Typography } from 'antd';
import { CameraOutlined } from '@ant-design/icons';
import { BrowserMultiFormatReader } from '@zxing/browser';

/**
 * 条码扫描弹窗。
 *
 * iOS Safari 注意事项（这些坑都踩过，改动时请保留）：
 *  1. 只有安全上下文（https 或 localhost）才有 navigator.mediaDevices。
 *     HTTP 局域网地址下直接判 unsupported，避免黑屏误导。
 *  2. onDetected 由调用方以内联函数传入，引用每次渲染都变；若放进 effect
 *     依赖会导致摄像头被反复 stop/start，iOS 上表现为权限弹窗一闪而过、
 *     画面黑屏。因此用 ref 承接最新回调，把依赖固定为 [open, cameraId]。
 *  3. video 必须同时具备 autoplay / muted / playsinline 三个属性，否则 iOS
 *     不会内联播放摄像头画面（会黑屏或强制全屏）。
 *  4. 解码回调可能连续多帧命中同一个码，识别成功后立刻 stop，避免重复填充。
 */
export default function BarcodeScanner({ open, onClose, onDetected }) {
  const { message: messageApi } = AntApp.useApp();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const readerRef = useRef(null);
  const controlsRef = useRef(null);
  const detectedRef = useRef(false);
  // 用 ref 持有最新的回调，避免它作为 effect 依赖引发摄像头重启
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [manual, setManual] = useState('');
  const [cameraState, setCameraState] = useState('starting');
  const [cameras, setCameras] = useState([]);
  const [cameraId, setCameraId] = useState('');
  const [activeCameraId, setActiveCameraId] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    setManual('');
    setCameraState('starting');
    setCameras([]);
    setActiveCameraId('');
    return undefined;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    detectedRef.current = false;

    const stop = () => {
      controlsRef.current?.stop();
      controlsRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    const start = async () => {
      // 关键：非安全上下文（HTTP 局域网地址）下 iOS Safari 不提供 mediaDevices，
      // 直接判 unsupported 并给出明确提示，而不是留一块黑屏。
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setCameraState('unsupported');
        return;
      }
      try {
        readerRef.current = new BrowserMultiFormatReader();
        const video = videoRef.current;
        // 再兜底一次属性，确保 iOS 内联播放（JSX 上已声明，这里防止被渲染层漏掉）
        if (video) {
          video.setAttribute('autoplay', 'true');
          video.setAttribute('muted', 'true');
          video.setAttribute('playsinline', 'true');
        }
        controlsRef.current = await readerRef.current.decodeFromVideoDevice(cameraId || undefined, video, (result) => {
          if (!active || detectedRef.current) return;
          const text = result?.getText();
          if (text) {
            detectedRef.current = true; // 防止后续帧重复命中
            onDetectedRef.current?.(text);
            stop();
          }
        });
        streamRef.current = video?.srcObject || null;

        // 显式调用 play()：部分 iOS 版本上 ZXing 内部的 play 时序会失败，
        // 这里再主动触发一次，video 已 muted，用户手势之外也允许播放。
        if (video && video.paused) {
          try { await video.play(); } catch (_) { /* 内部 play 已尝试过，忽略 */ }
        }

        const devices = await navigator.mediaDevices.enumerateDevices();
        if (active) {
          const nextCameras = devices
            .filter((device) => device.kind === 'videoinput')
            .map((device, index) => ({
              value: device.deviceId,
              label: device.label || `摄像头 ${index + 1}`,
            }));
          setCameras(nextCameras);
          const currentId = streamRef.current?.getVideoTracks()[0]?.getSettings().deviceId;
          if (currentId) setActiveCameraId(currentId);
        }
        setCameraState('ready');
      } catch (e) {
        // NotAllowedError / PermissionDeniedError = 用户或系统拒绝了相机权限
        const denied = e && (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError' || e.name === 'SecurityError');
        setCameraState(denied ? 'denied' : 'error');
      }
    };
    start();
    return () => { active = false; stop(); };
    // onDetected 故意不进依赖：用 onDetectedRef 承接，避免反复重启摄像头
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cameraId]);

  const submitManual = () => {
    const value = manual.trim();
    if (!value) {
      messageApi.warning('请输入或扫描条码');
      return;
    }
    onDetectedRef.current?.(value);
  };

  const hint = {
    ready: '请将条码放入取景框，扫描成功后会自动填入。',
    starting: '正在启动摄像头…',
    unsupported: '当前浏览器无法调用摄像头。iPhone 请使用 HTTPS 地址访问本页面（HTTP 下 Safari 禁止使用摄像头），或改用扫码枪 / 手动输入。',
    denied: '摄像头权限被拒绝。请到 iPhone「设置 → Safari 浏览器 → 相机」中允许访问，然后重新打开本窗口；也可改用扫码枪 / 手动输入。',
    error: '摄像头启动失败，可能正被其他应用占用。可关闭其他使用相机的应用后重试，或改用扫码枪 / 手动输入。',
  }[cameraState] || '可使用扫码枪或手动输入条码。';

  return <Modal open={open} title="扫描条码" onCancel={onClose} footer={null} destroyOnHidden>
    <video
      ref={videoRef}
      className="barcode-video"
      muted
      autoPlay
      playsInline
    />
    {cameras.length > 1 && <Select
      value={cameraId || activeCameraId || undefined}
      options={cameras}
      onChange={setCameraId}
      placeholder="选择摄像头"
      aria-label="选择摄像头"
      style={{ width: '100%', marginBottom: 12 }}
    />}
    <Typography.Paragraph type="secondary">{hint}</Typography.Paragraph>
    <Space.Compact block>
      <Input
        autoFocus
        prefix={<CameraOutlined />}
        value={manual}
        onChange={(e) => setManual(e.target.value)}
        onPressEnter={submitManual}
        placeholder="扫码枪输入或手动填写条码"
      />
      <Button type="primary" onClick={submitManual}>确定</Button>
    </Space.Compact>
  </Modal>;
}
