import { useEffect, useRef, useState } from 'react';
import { Button, Card, Typography } from 'antd';
import { HITOKOTO_URL, LOCAL_QUOTES } from '../constants';

/** 一言卡片：拉取失败时回退到本地文案 */
export default function Hitokoto({ category, refreshKey }) {
  const [quote, setQuote] = useState(LOCAL_QUOTES[0]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // 竞态防护：category/refreshKey 快速切换或卸载时，旧响应不得再写入 quote
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const res = await fetch(HITOKOTO_URL(category));
        if (!res.ok) throw new Error('hitokoto 请求失败');
        const data = await res.json();
        if (cancelled) return;
        if (data && data.hitokoto) {
          setQuote({ hitokoto: data.hitokoto, from: data.from || data.from_who || '一言' });
        }
      } catch (_) {
        if (cancelled) return;
        setQuote(LOCAL_QUOTES[Math.floor(Math.random() * LOCAL_QUOTES.length)]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [category, refreshKey]);

  /** 「换一句」按钮手动触发：用请求序号做竞态守卫，连续点击时只有最新一次生效 */
  const reqSeq = useRef(0);
  const load = async () => {
    const seq = ++reqSeq.current;
    setLoading(true);
    try {
      const res = await fetch(HITOKOTO_URL(category));
      if (!res.ok) throw new Error('hitokoto 请求失败');
      const data = await res.json();
      if (seq !== reqSeq.current) return; // 已有更新的请求，丢弃本次
      if (data && data.hitokoto) {
        setQuote({ hitokoto: data.hitokoto, from: data.from || data.from_who || '一言' });
      }
    } catch (_) {
      if (seq !== reqSeq.current) return;
      setQuote(LOCAL_QUOTES[Math.floor(Math.random() * LOCAL_QUOTES.length)]);
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  };

  return <Card className="hitokoto-card" variant="borderless">
    <Typography.Paragraph className="hitokoto-text">{quote.hitokoto}</Typography.Paragraph>
    <div className="hitokoto-foot">
      <Typography.Text type="secondary">—— {quote.from}</Typography.Text>
      <Button size="small" type="text" loading={loading} onClick={load}>换一句</Button>
    </div>
  </Card>;
}
