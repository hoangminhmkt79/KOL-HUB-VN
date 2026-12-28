// Import hiệu quả video từ file export (TikTok Shop Affiliate / Analytics): khớp theo Video ID hoặc link
import { tx } from '../../../lib/db';
import { route, bad, toDate, MAX_INT, MAX_MONEY } from '../../../lib/http';
import { rollupCreator, snapshotVideo } from '../../../lib/automation';
import { vnToday } from '../../../lib/forecast';
import { getRules } from '../../../lib/settings';
import { logEvent } from '../../../lib/events';
import { parseCount } from '../../../lib/constants';

export const config = { api: { bodyParser: { sizeLimit: '8mb' } } };

const COLS = {
  id:     ['video id', 'id video', 'video_id', 'content id'],
  link:   ['video link', 'link video', 'url', 'video url'],
  views:  ['video views', 'views', 'lượt xem', 'luot xem', 'vv'],
  likes:  ['likes', 'lượt thích', 'luot thich'],
  orders: ['orders', 'đơn hàng', 'don hang', 'affiliate orders', 'sku orders'],
  gmv:    ['gmv', 'affiliate gmv', 'video gmv', 'doanh thu'],
};
// Ô trống / "-" → null (giữ số cũ)
const num = v => { const n = parseCount(v); return Number.isFinite(n) ? Math.max(0, Math.round(n)) : null; };

// "Số liệu tính đến ngày": mặc định hôm nay (giờ VN), không nhận ngày tương lai
function statDateOf(v) {
  if (v === undefined || v === null || v === '') return vnToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) bad('Ngày số liệu không hợp lệ.');
  toDate(v, 'Ngày số liệu');
  if (v > vnToday()) bad('Ngày số liệu không được ở tương lai.');
  return v;
}

// File cũ hơn số đang có: chỉ ghi vào lịch sử của ngày đó, không đụng số hiện tại.
// Cột file không có → giữ số của ngày đó, hoặc của snapshot liền trước. Không suy ra được thì không ghi:
// ghi 0 sẽ thành mốc giả, kỳ sau tính cả GMV trọn đời là phát sinh.
async function writeHistory(db, videoId, statDate, stats) {
  await db.query(
    `INSERT INTO video_stats (video_id, stat_date, views, orders, gmv)
     SELECT $1, $2::date, COALESCE($3::bigint, p.views), COALESCE($4::int, p.orders), COALESCE($5::numeric, p.gmv)
     FROM (SELECT 1) one
     LEFT JOIN LATERAL (SELECT views, orders, gmv FROM video_stats
                        WHERE video_id=$1 AND stat_date<=$2::date ORDER BY stat_date DESC LIMIT 1) p ON TRUE
     WHERE COALESCE($3::bigint, p.views) IS NOT NULL AND COALESCE($4::int, p.orders) IS NOT NULL
       AND COALESCE($5::numeric, p.gmv) IS NOT NULL
     ON CONFLICT (video_id, stat_date) DO UPDATE SET views=EXCLUDED.views, orders=EXCLUDED.orders, gmv=EXCLUDED.gmv`,
    [videoId, statDate, stats.views ?? null, stats.orders ?? null, stats.gmv ?? null]
  );
}

async function importStats(req) {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length) bad('File rỗng.');
  const statDate = statDateOf(req.body.stat_date);
  const headers = Object.keys(rows[0]);
  const col = {};
  for (const [k, al] of Object.entries(COLS)) col[k] = headers.find(h => al.includes(h.trim().toLowerCase()));
  if (!col.id && !col.link) bad('File cần cột "Video ID" hoặc "Video link".');
  const rules = await getRules();
  // File export có thể lặp nhiều dòng cho 1 video (theo ngày / sản phẩm) → cộng dồn
  const byVid = new Map();
  for (const r of rows) {
    const vid = (col.id ? String(r[col.id] || '').replace(/\D/g, '') : '') || (col.link ? String(r[col.link] || '').match(/video\/(\d+)/)?.[1] || '' : '');
    if (!vid) continue;
    const agg = byVid.get(vid) || { n: 0, stats: {} };
    agg.n++;
    for (const k of ['views', 'likes', 'orders', 'gmv']) {
      const v = col[k] ? num(r[col[k]]) : null;
      if (v !== null) agg.stats[k] = Math.min((agg.stats[k] || 0) + v, k === 'gmv' ? MAX_MONEY : MAX_INT);
    }
    byVid.set(vid, agg);
  }
  let matched = 0, historyOnly = 0;
  await tx(async db => {
    const touched = new Map(); // creator_id → có video đang có GMV bị ghi đè
    for (const [vid, { n, stats }] of [...byVid].sort(([x], [y]) => x.localeCompare(y))) {
      const keys = Object.keys(stats);
      if (!keys.length) continue;
      const found = (await db.query('SELECT id, creator_id, gmv, status FROM videos WHERE video_id=$1 ORDER BY id FOR UPDATE', [vid])).rows;
      if (!found.length) continue;
      matched += n;
      let older = false;
      for (const v of found) {
        // Số nhập trước khi có snapshot: lưu lại theo ngày cập nhật cuối để file cũ hơn không đè mất
        await db.query(
          `INSERT INTO video_stats (video_id, stat_date, views, orders, gmv)
           SELECT id, (updated_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, views, orders, gmv FROM videos
           WHERE id=$1 AND (views>0 OR likes>0 OR orders>0 OR gmv>0)
             AND (updated_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date > $2::date
             AND NOT EXISTS (SELECT 1 FROM video_stats WHERE video_id=$1)`,
          [v.id, statDate]
        );
        const newer = await db.query('SELECT 1 FROM video_stats WHERE video_id=$1 AND stat_date>$2::date LIMIT 1', [v.id, statDate]);
        if (newer.rows.length) {
          await writeHistory(db, v.id, statDate, stats);
          older = true;
          continue;
        }
        await db.query(
          `UPDATE videos SET ${keys.map((k, i) => `${k}=$${i + 1}`).join(',')}, updated_at=NOW() WHERE id=$${keys.length + 1}`,
          [...keys.map(k => stats[k]), v.id]);
        await snapshotVideo(db, v.id, statDate);
        touched.set(v.creator_id, touched.get(v.creator_id) || (v.status !== 'rejected' && Number(v.gmv) > 0));
      }
      if (older) historyOnly += n;
    }
    for (const [cid, gmvRemoved] of touched) await rollupCreator(db, cid, rules, { gmvRemoved });
  });
  await logEvent(null, { type: 'video_stats_imported', actor: 'admin', message: `Import số liệu video (đến ${statDate}): ${matched}/${rows.length} dòng khớp${historyOnly ? `, ${historyOnly} dòng chỉ lưu lịch sử` : ''}` });
  return { rows: rows.length, matched, stat_date: statDate, history_only: historyOnly };
}

export default route({ POST: importStats }, { admin: true });
