/* Gửi thông báo nhắc học. Chạy mỗi giờ một lần.
 *
 * Mỗi người chọn một giờ theo giờ Việt Nam. Hàm này chạy theo giờ UTC nên
 * quy đổi sang giờ Việt Nam rồi chỉ gửi cho ai đã chọn đúng giờ đó.
 *
 * Chỉ nhắc khi thật sự có từ đến hạn ôn — không có thì im lặng, để thông báo
 * không thành thứ phiền phức rồi bị tắt.
 */
import { getStore } from '@netlify/blobs';
import webpush from 'web-push';

const VAPID_PUBLIC = 'BLUYuuNWmWHDzkxvuzmsnpyQBsO56xmhlMhWw2bCKkkx7FJVdnDRV70u24cQatptRlQHbyyhUkLZlntL0me8jTM';

/** Lấy một từ đến hạn ôn trong dữ liệu đã đồng bộ của người dùng. */
function dueWord(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const words = Array.isArray(data?.words) ? data.words : [];
  const now = Date.now();
  const due = words.filter(
    w => w && !w.suspended && w.word && typeof w.nextReview === 'number' && w.nextReview <= now
  );
  if (!due.length) return null;
  const w = due[Math.floor(Math.random() * due.length)];
  return { word: w.word, pinyin: w.pinyin || '', meaning: w.meaning || '', con: due.length };
}

export default async () => {
  const privateKey = process.env.VAPID_PRIVATE;
  if (!privateKey) {
    console.error('Thiếu biến môi trường VAPID_PRIVATE — không gửi được thông báo.');
    return new Response('thiếu VAPID_PRIVATE', { status: 500 });
  }
  webpush.setVapidDetails('mailto:tys@example.com', VAPID_PUBLIC, privateKey);

  // Giờ Việt Nam = UTC + 7
  const gioVN = (new Date().getUTCHours() + 7) % 24;

  const pushStore = getStore('tys-push');
  const syncStore = getStore('tys-sync');
  const { blobs } = await pushStore.list();

  let guiThanhCong = 0, boQua = 0, loi = 0;

  for (const b of blobs) {
    const uid = b.key;
    const rec = await pushStore.get(uid, { type: 'json' }).catch(() => null);
    if (!rec || !rec.sub) continue;
    if ((rec.hour ?? 20) !== gioVN) continue;

    const data = await syncStore.get('u_' + uid, { type: 'json' }).catch(() => null);
    const item = data && data.data ? dueWord(data.data) : null;
    if (!item) { boQua++; continue; }

    const body = item.pinyin
      ? `${item.word} (${item.pinyin}) — ${item.meaning}`
      : `${item.word} — ${item.meaning}`;

    const payload = JSON.stringify({
      title: item.con > 1 ? `Có ${item.con} từ đến hạn ôn` : 'Có một từ đến hạn ôn',
      body,
      url: '/#practice',
    });

    try {
      await webpush.sendNotification(rec.sub, payload);
      guiThanhCong++;
    } catch (err) {
      loi++;
      // 404/410: người dùng đã gỡ app hoặc thu hồi quyền -> xoá đăng ký cho sạch
      if (err && (err.statusCode === 404 || err.statusCode === 410)) {
        await pushStore.delete(uid).catch(() => {});
      } else {
        console.error('Gửi thông báo lỗi cho', uid, err && err.statusCode, err && err.body);
      }
    }
  }

  const tomTat = `giờ VN ${gioVN}: gửi ${guiThanhCong}, bỏ qua ${boQua}, lỗi ${loi}`;
  console.log(tomTat);
  return new Response(tomTat, { status: 200 });
};

export const config = { schedule: '0 * * * *' };
