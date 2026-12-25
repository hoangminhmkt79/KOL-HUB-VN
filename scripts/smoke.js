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
const listCreators = async q => (await call('GET', `/api/creators?q=${encodeURIComponent(q)}`)).body.creators || [];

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

  for (const p of ['/api/admin/overview', '/api/campaigns', '/api/deals', '/api/samples', '/api/videos']) {
    check(`GET ${p}`, (await call('GET', p)).status === 200);
  }
  console.log(failed ? `\n${failed} check FAIL` : '\nTất cả pass');
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
