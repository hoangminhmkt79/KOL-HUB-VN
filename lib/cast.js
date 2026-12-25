// Hình thức cast của creator: 1 bộ nhãn duy nhất dùng cho form, portal, admin, CSV.
export const CAST_MODES = {
  free: { l: 'Free cast', tone: 'green', icon: '🎁 ' },
  paid: { l: 'Có phí', tone: 'amber', icon: '💰 ' },
  '': { l: 'Chưa khai', tone: 'slate', icon: '' },
};
export const castMeta = m => CAST_MODES[m] || CAST_MODES[''];
export const castLabel = m => castMeta(m).l;

// Suy ra từ bảng giá: có bất kỳ mức phí > 0 → Có phí; không phí và chỉ nhận barter/hybrid → Free cast; còn lại chưa khai.
export function inferCast(rc) {
  if (!rc) return '';
  if ([rc.package_fee, rc.video_fee, rc.live_hour_fee].some(v => Number(v) > 0)) return 'paid';
  const types = Array.isArray(rc.deal_types) ? rc.deal_types : String(rc.deal_types || '').split(',');
  return rc.accepts_barter !== false && !types.includes('fee') ? 'free' : '';
}
