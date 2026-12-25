// Forecast vs Actual — hàm thuần, dùng chung client + server.
import { contributionMargin } from './pricing';

export const METRICS = [
  { k: 'samples',     l: 'Mẫu gửi',        money: false, cost: false },
  { k: 'videos',      l: 'Video',          money: false, cost: false },
  { k: 'views',       l: 'Views',          money: false, cost: false },
  { k: 'orders',      l: 'Đơn hàng',       money: false, cost: false },
  { k: 'gmv',         l: 'GMV',            money: true,  cost: false },
  { k: 'sample_cost', l: 'Chi phí mẫu',    money: true,  cost: true },
  { k: 'fee_cost',    l: 'Phí booking',    money: true,  cost: true, lumpy: true },
  { k: 'commission',  l: 'Hoa hồng',       money: true,  cost: true },
];

// Hai cách tính views / đơn / GMV / hoa hồng (các chỉ số khác giống nhau ở cả hai)
export const BASIS = {
  period: 'Phát sinh trong kỳ',
  cohort: 'Luỹ kế video nộp trong kỳ',
};
export const BASIS_KEYS = ['views', 'orders', 'gmv', 'commission'];

const UNITS = { 'tỷ': 1e9, ty: 1e9, 'tỉ': 1e9, tr: 1e6, 'triệu': 1e6, trieu: 1e6, m: 1e6, k: 1e3, 'nghìn': 1e3, 'ngàn': 1e3 };

// "500tr", "1,2 tỷ", "1tr5", "1.200.000đ" → số. Trống → null (không đặt target). Sai định dạng / âm → NaN.
export function parseAmount(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : NaN;
  const s = String(v).normalize('NFC').toLowerCase().replace(/\s+/g, '').replace(/(vnđ|vnd|đồng|đ|₫)$/, '');
  if (!s) return null;
  const m = s.match(/^(\d+(?:[.,]\d+)*)(tỷ|tỉ|ty|triệu|trieu|tr|m|nghìn|ngàn|k)?(\d{1,3})?$/);
  if (!m) return NaN;
  const [, num, unit, tail] = m;
  const grouped = /^\d{1,3}([.,]\d{3})+$/.test(num);
  if (!unit) return grouped ? Number(num.replace(/[.,]/g, '')) : /^\d+([.,]\d{1,2})?$/.test(num) ? Math.round(Number(num.replace(',', '.'))) : NaN;
  if (tail && !/^\d+$/.test(num)) return NaN;
  // Có đơn vị: "," là thập phân; "." chỉ là phân nhóm khi đúng kiểu 1.200
  const base = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(num) ? num.replace(/\./g, '') : num;
  const n = Number(base.replace(',', '.'));
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * UNITS[unit] + (tail ? Number(`0.${tail}`) * UNITS[unit] : 0));
}

const DAY = 864e5;
const toUtc = s => Date.parse(`${s}T00:00:00Z`);
const iso = t => new Date(t).toISOString().slice(0, 10);
export const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(toUtc(s)) && iso(toUtc(s)) === s;
export const vnToday = (now = Date.now()) => iso(now + 7 * 36e5); // VN = UTC+7, không DST
export const daysInclusive = (start, end) => Math.round((toUtc(end) - toUtc(start)) / DAY) + 1;

export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  return { start: iso(Date.UTC(y, m - 1, 1)), end: iso(Date.UTC(y, m, 0)) };
}
export const prevMonthRange = start => monthRange(iso(toUtc(`${start.slice(0, 7)}-01`) - DAY).slice(0, 7));

// T = số ngày của kỳ, e = số ngày đã qua (tính cả hôm nay)
export function periodClock(start, end, today) {
  const T = daysInclusive(start, end);
  const e = Math.min(T, Math.max(0, daysInclusive(start, today)));
  return { T, e, ended: today > end };
}

export function evaluateMetric(metric, target, actual, { T, e, ended }) {
  const out = { ...metric, target, actual, pct: null, pace: null, tone: 'slate', status: 'Chưa đặt target', projection: null, needed: null };
  if (e === 0) out.status = 'Chưa bắt đầu';
  // actual = null: chưa có snapshot để tính số phát sinh trong kỳ
  if (actual === null) return { ...out, status: 'Chưa có dữ liệu' };
  // Chi theo cục (phí booking ghi khi chốt deal): không ngoại suy theo ngày
  if (e > 0 && !metric.lumpy && (e >= 3 || e === T)) out.projection = Math.round((actual / e) * T);
  if (target === null) return out;
  if (target > 0) out.pct = actual / target;
  if (metric.lumpy) {
    if (e === 0) return out;
    const tone = actual * 5 > target * 6 ? 'red' : actual > target ? 'amber' : 'green';
    return { ...out, tone, status: { green: 'Trong ngân sách', amber: 'Vượt ngân sách', red: 'Vượt quá 120%' }[tone] };
  }
  if (!ended) out.needed = Math.max(0, target - actual) / Math.max(1, T - e);
  if (e === 0) return out;
  if (target === 0) {
    const over = metric.cost && actual > 0;
    return { ...out, tone: over ? 'red' : 'slate', status: over ? 'Vượt' : '—' };
  }
  const pace = actual / ((target * e) / T);
  const tone = metric.cost
    ? (pace <= 1.05 ? 'green' : pace <= 1.2 ? 'amber' : 'red')
    : (pace >= 0.95 ? 'green' : pace >= 0.8 ? 'amber' : 'red');
  const status = metric.cost
    ? { green: 'Trong ngân sách', amber: 'Chi hơi nhanh', red: 'Chi vượt nhịp' }[tone]
    : { green: 'Đúng nhịp', amber: 'Hơi chậm', red: 'Chậm nhịp' }[tone];
  return { ...out, pace, tone, status };
}

// Sai lệch so với target của kỳ đã kết thúc: (thực tế − target) / target
export const forecastError = (target, actual) => (target > 0 && actual !== null && actual !== undefined ? (actual - target) / target : null);

// CIR / ROAS / lợi nhuận đóng góp. Chi phí đã gồm hoa hồng nên CIR hoà vốn = biên đóng góp trước hoa hồng.
export function economics(v, rules) {
  const gmv = v.gmv || 0;
  const cost = (v.sample_cost || 0) + (v.fee_cost || 0) + (v.commission || 0);
  const cm0 = contributionMargin(rules, 0);
  const cmAfter = contributionMargin(rules, gmv > 0 ? ((v.commission || 0) / gmv) * 100 : 0);
  if (v.gmv === null) { // chưa có dữ liệu GMV → không suy ra lãi/lỗ
    return { gmv: null, cost: (v.sample_cost || 0) + (v.fee_cost || 0), cir: null, roas: null, contribution: null, breakeven_cir: cm0, breakeven_roas: cm0 > 0 ? 1 / cm0 : null, breakeven_gmv: null };
  }
  return {
    gmv, cost,
    cir: gmv > 0 ? cost / gmv : null,
    roas: cost > 0 ? gmv / cost : null,
    contribution: Math.round(gmv * cm0 - cost),
    breakeven_cir: cm0,
    breakeven_roas: cm0 > 0 ? 1 / cm0 : null,
    breakeven_gmv: cmAfter > 0 ? Math.round(((v.sample_cost || 0) + (v.fee_cost || 0)) / cmAfter) : null,
  };
}

// Chất lượng snapshot của số "phát sinh trong kỳ"
export function snapshotNotes(q) {
  return [
    q.excluded && `${q.excluded} video cũ không có snapshot trước kỳ nên bị loại`,
    q.missing && `${q.missing} video nộp trong kỳ có số liệu nhưng chưa có snapshot (tính 0)`,
    q.stale && `${q.stale} video không có snapshot mới trong kỳ (tính 0)`,
    q.decreased && `${q.decreased} video có số luỹ kế giảm so với đầu kỳ (bị trừ)`,
  ].filter(Boolean);
}

const n = x => Math.round(x).toLocaleString('vi-VN');
const pc = x => `${Math.round(x * 100)}%`;

// Tối đa 4 cảnh báo theo luật; chất lượng dữ liệu luôn đứng đầu.
export function diagnose({ rows, clock, funnel, quality: q, econ, hasTarget, basis }) {
  const data = [];
  const snap = basis === 'period' ? snapshotNotes(q) : [];
  if (snap.length) data.push({ tone: 'amber', title: 'Số phát sinh trong kỳ chưa đầy đủ', text: `${snap.join('; ')}.` });
  if (q.videos && q.no_stats / q.videos >= 0.2) data.push({ tone: 'amber', title: `${q.no_stats}/${q.videos} video chưa có số liệu`, text: 'Views/GMV đang bằng 0 — import số liệu ở tab Video trước khi kết luận.' });
  if (q.samples && q.no_cost) data.push({ tone: 'amber', title: `${q.no_cost}/${q.samples} mẫu chưa nhập giá vốn`, text: 'Chi phí mẫu, CIR và lợi nhuận đang bị tính thấp hơn thực tế.' });
  if (q.videos && q.no_sample / q.videos >= 0.3) data.push({ tone: 'amber', title: `${q.no_sample}/${q.videos} video không gắn đơn mẫu`, text: 'Phễu cohort bên dưới sẽ thiếu các video này.' });
  if (q.no_campaign) data.push({ tone: 'amber', title: `${q.no_campaign} video trong kỳ chưa gắn chiến dịch nào`, text: 'Nếu thuộc chiến dịch này thì số thực tế đang thiếu.' });
  if (q.fee_undated) data.push({ tone: 'amber', title: `${q.fee_undated} deal đã chốt thiếu ngày chốt`, text: 'Phí của các deal này không được tính vào kỳ nào.' });

  const out = data.slice(0, 2);
  const by = Object.fromEntries(rows.map(r => [r.k, r]));
  if (!hasTarget) out.push({ tone: 'slate', title: 'Chưa đặt target cho kỳ này', text: 'Nhập ít nhất một target để xem tiến độ và dự phóng.' });
  if (econ.cir !== null && econ.cir > econ.breakeven_cir) {
    out.push({ tone: 'red', title: `Đang lỗ: CIR ${pc(econ.cir)} > hoà vốn ${pc(econ.breakeven_cir)}`, text: econ.breakeven_gmv ? `Với chi phí mẫu + phí hiện tại cần khoảng ${n(econ.breakeven_gmv)}đ GMV. Siết phí booking hoặc dồn mẫu cho creator ra đơn.` : 'Hoa hồng cao hơn biên đóng góp — giảm % hoa hồng.' });
  }
  if (by.fee_cost.tone === 'red') out.push({ tone: 'red', title: 'Phí booking vượt quá 120% ngân sách cả kỳ', text: 'Tạm hoãn chốt thêm deal có phí trong kỳ này.' });
  const overspend = rows.filter(r => r.cost && !r.lumpy && r.tone === 'red');
  if (overspend.length) out.push({ tone: 'red', title: `Chi vượt nhịp: ${overspend.map(r => r.l.toLowerCase()).join(', ')}`, text: 'Tạm hoãn gửi mẫu / chốt deal mới cho tới khi GMV theo kịp.' });
  if (!clock.ended) {
    const slow = ['samples', 'videos', 'gmv', 'orders', 'views'].map(k => by[k]).find(r => r.tone === 'red');
    if (slow) out.push({ tone: 'red', title: `${slow.l} chậm nhịp (${pc(slow.pace)})`, text: `Cần khoảng ${n(Math.ceil(slow.needed))}${slow.money ? 'đ' : ''}/ngày trong ${Math.max(1, clock.T - clock.e)} ngày còn lại.` });
  }
  const [sent, delivered, posted, ordered] = funnel;
  if (sent >= 5 && delivered / sent < 0.7) out.push({ tone: 'amber', title: `Mới ${pc(delivered / sent)} mẫu đã gửi tới tay creator`, text: 'Kiểm tra vận đơn đang giao / chưa cập nhật trạng thái.' });
  else if (delivered >= 5 && posted / delivered < 0.5) out.push({ tone: 'amber', title: `Chỉ ${pc(posted / delivered)} mẫu đã nhận ra video`, text: 'Nhắc hạn SLA và ưu tiên gửi mẫu cho creator có lịch sử đăng bài.' });
  else if (posted >= 5 && ordered / posted < 0.3) out.push({ tone: 'amber', title: `Chỉ ${pc(ordered / posted)} mẫu có video ra đơn`, text: 'Xem lại góc content, giỏ hàng và ưu đãi.' });
  return out.slice(0, 4);
}
