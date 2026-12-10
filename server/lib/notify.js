/**
 * 通用 webhook 通知：支持 Bark / Telegram / 飞书 / 通用 JSON POST。
 * 留空 NOTIFY_WEBHOOK 时所有推送静默跳过，零成本禁用。
 *
 * 渠道差异：
 *   - bark:     https://api.day.app/<key>/<标题>/<正文>
 *   - telegram: https://api.telegram.org/bot<token>/sendMessage  body={chat_id,text}
 *   - feishu:   https://open.feishu.cn/...  body={msg_type:text,content:{text}}
 *   - generic:  POST body={title,text} （自部署机器人通用格式）
 */
const { NOTIFY_WEBHOOK, NOTIFY_CHANNEL } = require('../config');

async function notify(title, text) {
  if (!NOTIFY_WEBHOOK) return;
  const payload = buildPayload(NOTIFY_CHANNEL, NOTIFY_WEBHOOK, title, text);
  if (!payload) return;
  try {
    const res = await fetch(payload.url, payload.options);
    if (!res.ok) console.warn('[notify] 推送返回非 2xx：', res.status);
  } catch (e) {
    console.warn('[notify] 推送失败：', e.message);
  }
}

function buildPayload(channel, webhook, title, text) {
  const safeTitle = encodeURIComponent(title);
  const safeText = encodeURIComponent(text);
  if (channel === 'bark') {
    // webhook 形如 https://api.day.app/<key>
    return { url: `${webhook.replace(/\/$/, '')}/${safeTitle}/${safeText}`, options: { method: 'GET' } };
  }
  if (channel === 'telegram') {
    // webhook = https://api.telegram.org/bot<token>/sendMessage，chat_id 由 query 传
    const chatId = process.env.NOTIFY_TELEGRAM_CHAT_ID || '';
    if (!chatId) return null;
    return {
      url: webhook,
      options: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: `${title}\n${text}` }),
      },
    };
  }
  if (channel === 'feishu') {
    return {
      url: webhook,
      options: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msg_type: 'text', content: { text: `${title}\n${text}` } }),
      },
    };
  }
  // generic
  return {
    url: webhook,
    options: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, text }),
    },
  };
}

module.exports = { notify };
