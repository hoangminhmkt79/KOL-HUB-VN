// Import hiệu quả video từ file export (TikTok Shop Affiliate / Analytics): khớp theo Video ID hoặc link
import { query } from '../../../lib/db';
import { route, bad, MAX_INT, MAX_MONEY } from '../../../lib/http';
import { rollupCreator } from '../../../lib/automation';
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

async function importStats(req) {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length) bad('File rỗng.');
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
  let matched = 0; const touched = new Map(); // creator_id → có video đang có GMV bị ghi đè
  for (const [vid, { n, stats }] of byVid) {
    const keys = Object.keys(stats);
    if (!keys.length) continue;
    const u = await query(
      `UPDATE videos v SET ${keys.map((k, i) => `${k}=$${i + 1}`).join(',')}, updated_at=NOW()
       FROM (SELECT id, gmv FROM videos WHERE video_id=$${keys.length + 1} FOR UPDATE) old
       WHERE v.id=old.id RETURNING v.creator_id, old.gmv AS old_gmv, v.status`,
      [...keys.map(k => stats[k]), vid]);
    if (!u.rows.length) continue;
    matched += n;
    for (const x of u.rows) touched.set(x.creator_id, touched.get(x.creator_id) || (x.status !== 'rejected' && Number(x.old_gmv) > 0));
  }
  for (const [cid, gmvRemoved] of touched) await rollupCreator({ query }, cid, rules, { gmvRemoved });
  await logEvent(null, { type: 'video_stats_imported', actor: 'admin', message: `Import số liệu video: ${matched}/${rows.length} dòng khớp` });
  return { rows: rows.length, matched };
}

export default route({ POST: importStats }, { admin: true });
