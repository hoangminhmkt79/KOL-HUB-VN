// Bảng giá creator tự khai (form đăng ký bước "Mức cast" + portal). Dùng chung validate + lưu.
import { HttpError } from './http';
import { inferCast } from './cast';

const bad = m => { throw new HttpError(400, m); };
export const RC_COLS = 'video_fee, live_hour_fee, commission_pct, spark_fee_pct, accepts_barter, videos_per_month, deal_types, package_fee, package_videos, note, updated_at';
const DEAL_TYPES = ['barter', 'hybrid', 'fee'];

export function parseRateCard(b) {
  const money = (k, label) => {
    if (b[k] === undefined || b[k] === null || b[k] === '') return null;
    const n = Number(b[k]);
    if (!Number.isInteger(n) || n < 0 || n > 1e10) bad(`${label} không hợp lệ (số nguyên ≥ 0).`);
    return n;
  };
  const pct = (k, label) => {
    if (b[k] === undefined || b[k] === null || b[k] === '') return null;
    const n = Number(b[k]);
    if (!Number.isFinite(n) || n < 0 || n > 100) bad(`${label} không hợp lệ (0–100).`);
    return Math.round(n * 100) / 100;
  };
  let vpm = null;
  if (b.videos_per_month !== undefined && b.videos_per_month !== null && b.videos_per_month !== '') {
    vpm = Number(b.videos_per_month);
    if (!Number.isInteger(vpm) || vpm < 1 || vpm > 60) bad('Số video / tháng không hợp lệ (1–60).');
  }
  const types = (Array.isArray(b.deal_types) ? b.deal_types : String(b.deal_types || '').split(','))
    .map(x => String(x).trim()).filter(x => DEAL_TYPES.includes(x));
  let dealTypes = types.length ? [...new Set(types)] : (b.accepts_barter === false ? ['hybrid', 'fee'] : DEAL_TYPES);
  const mode = b.cast_mode === 'free' || b.cast_mode === 'paid' ? b.cast_mode : '';
  const free = mode === 'free';
  const videoFee = free ? null : money('video_fee', 'Giá / video');
  const liveFee = free ? null : money('live_hour_fee', 'Giá / giờ live');
  const packageFee = free ? null : money('package_fee', 'Booking fee gói video');
  if (free) dealTypes = ['barter', 'hybrid'];
  if (mode === 'paid') {
    if (!(videoFee > 0 || liveFee > 0 || packageFee > 0)) bad('Chọn "Có phí" thì nhập booking fee gói video hoặc giá / video.');
    dealTypes = [...new Set([...dealTypes, 'hybrid', 'fee'])];
  }
  if (b.require_fee && !free && dealTypes.some(t => t !== 'barter') && videoFee === null) bad('Nhập giá mong muốn / video cho hình thức có phí.');
  return {
    cast_mode: mode || inferCast({ package_fee: packageFee, video_fee: videoFee, live_hour_fee: liveFee, deal_types: dealTypes, accepts_barter: dealTypes.includes('barter') }),
    // Free cast, hoặc "Có phí" gửi kèm ô gói (kể cả để trống) → ghi đè phí gói cũ
    clear_package: free || (mode === 'paid' && b.package_fee !== undefined),
    video_fee: videoFee, live_hour_fee: liveFee,
    commission_pct: pct('commission_pct', '% hoa hồng'), spark_fee_pct: free ? null : pct('spark_fee_pct', '% phí spark code'),
    accepts_barter: dealTypes.includes('barter'), videos_per_month: vpm, deal_types: dealTypes.join(','),
    package_fee: packageFee, package_videos: String(b.package_videos || '').slice(0, 10),
    note: String(b.note || '').trim().slice(0, 1000),
  };
}

export async function saveRateCard(db, creatorId, rc) {
  const r = await db.query(
    `INSERT INTO rate_cards (creator_id, video_fee, live_hour_fee, commission_pct, spark_fee_pct, accepts_barter, videos_per_month, deal_types, note, package_fee, package_videos, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())
     ON CONFLICT (creator_id) DO UPDATE SET video_fee=EXCLUDED.video_fee, live_hour_fee=EXCLUDED.live_hour_fee, commission_pct=EXCLUDED.commission_pct,
       spark_fee_pct=EXCLUDED.spark_fee_pct, accepts_barter=EXCLUDED.accepts_barter, videos_per_month=EXCLUDED.videos_per_month,
       deal_types=EXCLUDED.deal_types, note=EXCLUDED.note,
       package_fee=CASE WHEN $12::boolean THEN EXCLUDED.package_fee ELSE COALESCE(EXCLUDED.package_fee, rate_cards.package_fee) END, package_videos=COALESCE(NULLIF(EXCLUDED.package_videos, ''), rate_cards.package_videos), updated_at=NOW()
     RETURNING ${RC_COLS}`,
    [creatorId, rc.video_fee, rc.live_hour_fee, rc.commission_pct, rc.spark_fee_pct, rc.accepts_barter, rc.videos_per_month, rc.deal_types, rc.note, rc.package_fee ?? null, rc.package_videos || '', !!rc.clear_package]
  );
  if (rc.cast_mode) await db.query('UPDATE creators SET cast_mode=$2, updated_at=NOW() WHERE id=$1', [creatorId, rc.cast_mode]);
  return normRateCard(r.rows[0]);
}

// Admin đặt hình thức cast. packageFee chỉ dùng khi 'paid' (để trống = giữ mức đã khai).
// '' (Chưa khai): xoá mọi mức phí và đưa deal_types về dạng không suy ra được cast — nếu không, backfill trong
// lib/schema.js sẽ tự điền lại cast_mode ở lần khởi động sau. Giữ % hoa hồng, số video, ghi chú.
export async function setCast(db, creatorId, mode, packageFee) {
  if (mode === 'free') {
    await db.query(
      `INSERT INTO rate_cards (creator_id, accepts_barter, deal_types) VALUES ($1, TRUE, 'barter,hybrid')
       ON CONFLICT (creator_id) DO UPDATE SET package_fee=NULL, video_fee=NULL, live_hour_fee=NULL, spark_fee_pct=NULL,
         accepts_barter=TRUE, deal_types='barter,hybrid', updated_at=NOW()`, [creatorId]);
  } else if (mode === 'paid') {
    const fee = packageFee === undefined || packageFee === null || packageFee === '' ? null : Number(packageFee);
    if (fee !== null && (!Number.isInteger(fee) || fee < 50000 || fee > 500000000)) bad('Booking fee gói video không hợp lệ (50.000đ – 500.000.000đ).');
    if (fee === null) {
      const cur = await db.query('SELECT package_fee, video_fee, live_hour_fee FROM rate_cards WHERE creator_id=$1', [creatorId]);
      if (inferCast(cur.rows[0]) !== 'paid') bad('Nhập booking fee gói 2–3 video cho hình thức Có phí.');
    }
    await db.query(
      `INSERT INTO rate_cards (creator_id, package_fee, package_videos, deal_types) VALUES ($1, $2, '2-3', 'barter,hybrid,fee')
       ON CONFLICT (creator_id) DO UPDATE SET package_fee=COALESCE(EXCLUDED.package_fee, rate_cards.package_fee),
         deal_types=CASE WHEN rate_cards.accepts_barter THEN 'barter,hybrid,fee' ELSE 'hybrid,fee' END, updated_at=NOW()`, [creatorId, fee]);
  } else if (mode === '') {
    await db.query(
      `UPDATE rate_cards SET package_fee=NULL, video_fee=NULL, live_hour_fee=NULL, spark_fee_pct=NULL,
         deal_types=CASE WHEN accepts_barter THEN 'barter,hybrid,fee' ELSE 'hybrid,fee' END, updated_at=NOW() WHERE creator_id=$1`, [creatorId]);
  } else bad('Hình thức cast không hợp lệ.');
  await db.query('UPDATE creators SET cast_mode=$2, updated_at=NOW() WHERE id=$1', [creatorId, mode]);
}

export function normRateCard(rc) {
  if (!rc) return null;
  const out = { ...rc };
  for (const k of ['video_fee', 'live_hour_fee', 'commission_pct', 'spark_fee_pct', 'package_fee']) if (out[k] !== null && out[k] !== undefined) out[k] = Number(out[k]);
  out.deal_types = String(out.deal_types || '').split(',').filter(Boolean);
  return out;
}
