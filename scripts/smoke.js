// Smoke test end-to-end: chạy với server local + DB VỨT ĐI. Mỗi bug đã sửa → thêm 1 check ở đây.
//   BASE_URL=http://localhost:3000 ADMIN_PASSWORD=... node scripts/smoke.js
const BASE = process.env.BASE_URL || 'http://localhost:3000';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error('Smoke test tạo dữ liệu rác — chỉ chạy với localhost.');

let cookie = '';
let failed = 0;
const run = String(Date.now()).slice(-6);
const ip = `10.${Math.random() * 250 | 0}.${Math.random() * 250 | 0}.${Math.random() * 250 | 0}`; // tránh dính rate limit lần chạy trước

async function call(method, path, body, admin = true) {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-real-ip': ip, ...(admin ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})), headers: r.headers };
}
function check(name, ok, got) {
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ` → ${JSON.stringify(got).slice(0, 200)}`}`);
}
const signup = (n, extra) => call('POST', '/api/creators', {
  quick: true, consent: true, name: `Smoke ${run}-${n}`, phone: `09${n}${run}0`.slice(0, 10), tiktok_link: `@smoke${run}${n}`, followers: '5k', ...extra,
}, false);
const listCreators = async q => (await call('GET', `/api/creators?search=${encodeURIComponent(q)}`)).body.creators || [];

// Đọc/sửa thẳng DB để kiểm tra video_stats — chỉ khi DATABASE_URL là localhost (CI có sẵn)
async function localDb() {
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL || '')) return null;
  const { Client } = require('pg');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  return db;
}

async function videoStats(creator) {
  const vnDay = back => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() - back * 864e5));
  const vid = `7${Date.now()}`.padEnd(19, '1');
  const sub = await call('POST', '/api/videos', { creator_id: creator.id, url: `https://www.tiktok.com/@smoke${run}/video/${vid}` });
  check('nộp video', sub.status === 201, sub.body);
  const id = sub.body.video?.id;
  const current = async () => {
    const v = (await call('GET', '/api/videos')).body.videos?.find(x => x.id === id);
    return v && [Number(v.views), Number(v.orders), Number(v.gmv)];
  };
  const imp = (stats, stat_date) => call('POST', '/api/videos/import', { rows: [{ 'Video ID': vid, ...stats }], stat_date });
  const is = (got, want) => JSON.stringify(got) === JSON.stringify(want);

  check('import chặn ngày tương lai', (await imp({ Views: '1' }, vnDay(-1))).status === 400);
  check('import chặn ngày sai', (await imp({ Views: '1' }, '2025-02-30')).status === 400 && (await imp({ Views: '1' }, '01/02/2025')).status === 400);

  const first = await imp({ Views: '100', Orders: '2', GMV: '200000' }, vnDay(3));
  check('import số liệu theo ngày', first.body.matched === 1 && is(await current(), [100, 2, 200000]), first.body);
  const now = await imp({ Views: '300', Orders: '5', GMV: '500000' });
  check('import không ghi ngày = hôm nay', now.body.stat_date === vnDay(0) && is(await current(), [300, 5, 500000]), now.body);
  const old = await imp({ Views: '150' }, vnDay(2));
  check('file cũ hơn không đè số mới', old.body.history_only === 1 && is(await current(), [300, 5, 500000]), [old.body, await current()]);

  const db = await localDb();
  if (!db) return console.log('- bỏ qua check bảng video_stats (đặt DATABASE_URL localhost để chạy)');
  try {
    const rows = async () => (await db.query(
      'SELECT stat_date::text AS d, views::int, orders, gmv::int FROM video_stats WHERE video_id=$1 ORDER BY stat_date', [id]
    )).rows.map(r => [r.d, r.views, r.orders, r.gmv]);
    const past = [[vnDay(3), 100, 2, 200000], [vnDay(2), 150, 2, 200000]];
    check('snapshot theo ngày, cột thiếu lấy từ ngày trước', is(await rows(), [...past, [vnDay(0), 300, 5, 500000]]), await rows());
    await call('PATCH', `/api/videos/${id}`, { views: 400, orders: 6, gmv: 600000 });
    check('sửa tay cập nhật snapshot hôm nay', is(await rows(), [...past, [vnDay(0), 400, 6, 600000]]), await rows());

    // Video có số từ trước khi có bảng snapshot
    await db.query('DELETE FROM video_stats WHERE video_id=$1', [id]);
    await imp({ Views: '50' }, vnDay(1));
    check('số cũ chưa có snapshot không bị file cũ đè', is(await current(), [400, 6, 600000]) && is(await rows(), [[vnDay(0), 400, 6, 600000]]), [await current(), await rows()]);
    // File cũ thiếu cột và không có snapshot trước → không được tạo mốc GMV = 0
    check('file cũ thiếu cột không tạo mốc 0', !(await rows()).some(r => r[0] === vnDay(1)), await rows());
    await imp({ Views: '60', Orders: '1', GMV: '70000' }, vnDay(1));
    check('file cũ đủ cột vẫn lưu lịch sử', is((await rows())[0], [vnDay(1), 60, 1, 70000]) && is(await current(), [400, 6, 600000]), await rows());

    await call('DELETE', `/api/videos/${id}`);
    check('xoá video xoá luôn snapshot', (await rows()).length === 0, await rows());
  } finally {
    await db.end();
  }
}

async function main() {
  const login = await call('POST', '/api/auth/login', { password: process.env.ADMIN_PASSWORD }, false);
  cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  check('admin login', login.status === 200, login.body);
  check('API admin chặn khi chưa đăng nhập', (await call('GET', '/api/admin/overview', null, false)).status === 401);

  const free = await signup(1, { cast_mode: 'free' });
  check('đăng ký Free cast', free.status === 201, free.body);
  check('đăng ký Có phí', (await signup(2, { cast_mode: 'paid', package_fee: '1500000' })).status === 201);
  const again = await signup(1, { name: 'Người khác' });
  check('không ghi đè hồ sơ đã có', again.status === 409, again.body);
  const num = `93${run}0`; // cùng một số, hai cách viết
  const intl = await signup(3, { phone: `+84${num}`, cast_mode: 'free' });
  const same = await signup(4, { phone: `0${num}`, cast_mode: 'free' });
  check('SĐT +84 và 0 là trùng nhau', intl.status === 201 && same.status === 409, [intl.status, same.status]);
  const bad = await signup(5, { followers: '9999999999', quick: false, niche: 'other', platform: 'TikTok', content_type: 'video' });
  check('input sai trả 4xx, không 500', bad.status < 500, bad.body);

  const all = await listCreators(`Smoke ${run}`);
  const [c1, c2] = [1, 2].map(n => all.find(c => c.name === `Smoke ${run}-${n}`));
  check('admin thấy creator mới', !!c1 && !!c2, all.map(c => c.name));
  check('cast_mode lưu đúng', c1?.cast_mode === 'free' && c2?.cast_mode === 'paid', [c1?.cast_mode, c2?.cast_mode]);

  const reset = await call('PATCH', `/api/creators/${c2.id}`, { cast_mode: '' });
  const unknown = await listCreators(`Smoke ${run}-2`);
  check('đặt cast về Chưa khai', reset.status === 200 && unknown.length === 1 && unknown[0].cast_mode === '', [reset.body, unknown[0]?.cast_mode]);

  const camp = { name: `Smoke camp ${run}`, deal_type: 'barter', slots: 1 };
  check('tạo campaign không vượt slot', (await call('POST', '/api/campaigns', { ...camp, creator_ids: [c1.id, c2.id] })).status === 400);
  const made = await call('POST', '/api/campaigns', camp);
  check('tạo campaign', made.status === 201, made.body);

  await call('PATCH', `/api/creators/${c1.id}`, { status: 'approved' });
  const deal = await call('POST', '/api/deals', { creator_id: c1.id, campaign_id: made.body.campaign?.id, deal_type: 'barter', fee: 0, videos: 1, commission_pct: 10 });
  check('gửi offer barter', deal.status === 201, deal.body);
  check('không xoá creator đã có deal', (await call('DELETE', `/api/creators/${c1.id}`)).status === 409);

  const month = { start: '2030-01-01', end: '2030-01-31' };
  const saved = await call('POST', '/api/forecasts', { ...month, campaign_id: made.body.campaign?.id, gmv: '500tr', videos: '20' });
  check('lưu forecast', saved.status === 200, saved.body);
  const read = await call('GET', `/api/forecasts?start=${month.start}&end=${month.end}&campaign_id=${made.body.campaign?.id}`);
  check('đọc forecast: 500tr = 500000000', read.body.forecast?.gmv === 500000000, read.body.forecast);
  check('forecast trả đủ 2 cách tính', !!read.body.bases?.period && !!read.body.bases?.cohort, Object.keys(read.body));

  await videoStats(c2);

  const track = step => call('POST', '/api/public/track', { step, source: 'direct' }, false);
  const before = (await call('GET', '/api/admin/funnel?days=1')).body.events || [];
  const count = (ev, step) => ev.filter(e => e.step === step).reduce((a, e) => a + e.n, 0);
  check('track bước hợp lệ', (await track('view')).status === 200);
  check('track từ chối bước lạ', (await track('hack')).status === 400);
  await track('success');
  const after = (await call('GET', '/api/admin/funnel?days=1')).body.events || [];
  check('funnel đếm view và success', count(after, 'view') === count(before, 'view') + 1 && count(after, 'success') === count(before, 'success') + 1, after);
  check('funnel admin cần đăng nhập', (await call('GET', '/api/admin/funnel', null, false)).status === 401);

  for (const p of ['/api/admin/overview', '/api/campaigns', '/api/deals', '/api/samples', '/api/videos']) {
    check(`GET ${p}`, (await call('GET', p)).status === 200);
  }
  console.log(failed ? `\n${failed} check FAIL` : '\nTất cả pass');
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
