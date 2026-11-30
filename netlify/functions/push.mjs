/* Đăng ký nhận thông báo nhắc học.
 *
 *   POST { action:'subscribe',   key, sub, hour } -> { ok, hour }
 *   POST { action:'unsubscribe', key }            -> { ok }
 *   POST { action:'status',      key }            -> { on, hour }
 *
 * `key` là token đăng nhập. `sub` là PushSubscription do trình duyệt cấp.
 * `hour` là giờ muốn được nhắc, tính theo giờ Việt Nam (0–23).
 */
import { getStore } from '@netlify/blobs';
import { uidFromToken } from './auth.mjs';
import webpush from 'web-push';

const VAPID_PUBLIC = 'BLUYuuNWmWHDzkxvuzmsnpyQBsO56xmhlMhWw2bCKkkx7FJVdnDRV70u24cQatptRlQHbyyhUkLZlntL0me8jTM';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
  });

export default async (req) => {
  if (req.method === 'OPTIONS') return json({ ok: true });
  if (req.method !== 'POST') return json({ error: 'Chỉ nhận POST' }, 405);

  let body;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return json({ error: 'Dữ liệu gửi lên không đọc được' }, 400);
  }

  const uid = await uidFromToken(body.key);
  if (!uid) return json({ error: 'Sai mã đăng nhập, hãy đăng nhập lại' }, 401);

  const store = getStore('tys-push');

  if (body.action === 'status') {
    const rec = await store.get(uid, { type: 'json', consistency: 'strong' });
    return json({ on: !!(rec && rec.sub), hour: rec ? rec.hour : 20 });
  }

  if (body.action === 'unsubscribe') {
    await store.delete(uid).catch(() => {});
    return json({ ok: true });
  }

  // Gửi ngay một thông báo cho chính máy đang gọi, để người dùng kiểm tra
  // xem quyền thông báo đã bật đúng chưa mà không phải chờ tới giờ nhắc.
  if (body.action === 'test') {
    const rec = await store.get(uid, { type: 'json', consistency: 'strong' });
    if (!rec || !rec.sub) return json({ error: 'Máy này chưa bật nhắc học' }, 400);
    const privateKey = process.env.VAPID_PRIVATE;
    if (!privateKey) return json({ error: 'Máy chủ chưa được nạp khoá thông báo' }, 500);
    webpush.setVapidDetails('mailto:tys@example.com', VAPID_PUBLIC, privateKey);
    try {
      await webpush.sendNotification(rec.sub, JSON.stringify({
        title: 'Thử thông báo của TYS',
        body: 'Nếu bạn thấy dòng này thì nhắc học đã chạy đúng.',
        url: '/#home',
      }));
      return json({ ok: true });
    } catch (err) {
      if (err && (err.statusCode === 404 || err.statusCode === 410)) {
        await store.delete(uid).catch(() => {});
        return json({ error: 'Đăng ký thông báo đã hết hiệu lực, hãy bật lại' }, 410);
      }
      return json({ error: 'Không gửi được: ' + (err && err.statusCode ? 'mã ' + err.statusCode : err.message) }, 502);
    }
  }

  if (body.action === 'subscribe') {
    const sub = body.sub;
    if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
      return json({ error: 'Thiếu thông tin đăng ký thông báo' }, 400);
    }
    let hour = Number(body.hour);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) hour = 20;
    await store.setJSON(uid, { sub, hour, at: new Date().toISOString() });
    return json({ ok: true, hour });
  }

  return json({ error: 'Hành động không hợp lệ' }, 400);
};

export const config = { path: '/api/push' };
