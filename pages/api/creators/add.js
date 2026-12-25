// Admin thêm creator thủ công (đã liên hệ qua Zalo/sự kiện…) — không qua form công khai, kèm hình thức cast.
import { query, tx } from '../../../lib/db';
import { route, bad, HttpError, toInt } from '../../../lib/http';
import { randomToken, randomCode } from '../../../lib/auth';
import { logEvent } from '../../../lib/events';
import { setCast } from '../../../lib/rateCard';
import { castLabel } from '../../../lib/cast';
import { handleFromLink, normalizeTikTok, parseMoney, NICHES } from '../../../lib/constants';

async function add(req, res) {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 255);
  const phone = String(b.phone || '').replace(/[\s.-]/g, '').slice(0, 20);
  const raw = String(b.tiktok_link || '').trim().slice(0, 512);
  if (!name) bad('Nhập tên creator.');
  if (phone && !/^(\+84|84|0)[0-9]{9,10}$/.test(phone)) bad('Số điện thoại chưa đúng (VD: 0901234567).');
  const link = raw ? normalizeTikTok(raw).link : '';
  if (raw && !link) bad('Link TikTok chưa đúng (VD: @tenkenh).');
  if (!phone && !link) bad('Cần SĐT/Zalo hoặc link TikTok.');
  const followers = Math.max(0, Math.round(parseMoney(b.followers) || toInt(b.followers)));
  if (followers > 1e8) bad('Số follower không hợp lệ.');
  const niche = NICHES.some(n => n.v === b.niche) ? b.niche : 'other';
  const status = b.status === 'pending' ? 'pending' : 'approved';
  const cast = b.cast_mode || '';
  if (!['', 'free', 'paid'].includes(cast)) bad('Hình thức cast không hợp lệ.');
  const fee = cast === 'paid' ? Math.round(parseMoney(b.package_fee) || 0) : null;
  if (cast === 'paid' && !fee) bad('Nhập booking fee gói 2–3 video cho hình thức Có phí.');

  const handle = handleFromLink(link);
  const dupe = await query(`SELECT name FROM creators WHERE ($1<>'' AND RIGHT(regexp_replace(phone,'\\D','','g'),9)=RIGHT(regexp_replace($1,'\\D','','g'),9)) OR ($2<>'' AND LOWER(handle)=$2) LIMIT 1`, [phone, handle]);
  if (dupe.rows.length) throw new HttpError(409, `SĐT hoặc kênh này đã có trong hệ thống (${dupe.rows[0].name}).`);

  const id = await tx(async db => {
    const r = await db.query(
      `INSERT INTO creators (name, phone, tiktok_link, handle, followers, niche, status, source, portal_token, ref_code)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'admin',$8,$9) RETURNING id`,
      [name, phone, link, handle, followers, niche, status, randomToken(), randomCode()]
    );
    const newId = r.rows[0].id;
    if (cast) await setCast(db, newId, cast, fee);
    await logEvent(db, { type: 'creator_added', creator_id: newId, actor: 'admin', message: `Admin thêm creator · ${castLabel(cast)}${fee ? ` · ${fee.toLocaleString('vi-VN')}đ / gói 2–3 video` : ''}` });
    return newId;
  });
  return res.status(201).json({ id });
}

export default route({ POST: add }, { admin: true });
