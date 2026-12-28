import { useState } from 'react';
import { api, useLoad } from '../ui';
import { FIELDS, SOURCES } from '../../lib/funnel';
import { fmtNum } from '../../lib/constants';

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

export default function SignupFunnel() {
  const [days, setDays] = useState(30);
  const { data, error } = useLoad(() => api(`/api/admin/funnel?days=${days}`), [days]);
  const sum = (step, pick = () => true) => (data?.events || []).filter(e => e.step === step && pick(e)).reduce((a, e) => a + e.n, 0);
  const approved = cast => (data?.approved || []).filter(a => !cast || a.cast_mode === cast).reduce((a, r) => a + r.n, 0);
  const steps = [['Mở trang', sum('view')], ['Bắt đầu điền', sum('start')], ['Bấm gửi', sum('submit')], ['Lưu thành công', sum('success')], ['Được duyệt (hồ sơ)', approved()]];
  const errors = Object.entries(FIELDS).map(([k, l]) => [l, sum(`err_${k}`)]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const sources = Object.entries(SOURCES).map(([k, l]) => [l, sum('view', e => e.source === k), sum('success', e => e.source === k)]).filter(([, v, s]) => v || s);

  return (
    <div className="card">
      <div className="card-title">Funnel đăng ký (landing)
        <span className="row" style={{ gap: 6 }}>{[7, 30, 90].map(d => <button key={d} className={`chip${days === d ? ' on' : ''}`} onClick={() => setDays(d)}>{d} ngày</button>)}</span>
      </div>
      {error && <div className="alert alert-error small">{error}</div>}
      {data && !data.since && <div className="empty">Chưa có dữ liệu — bắt đầu đếm từ khi có khách mở trang đăng ký.</div>}
      {data?.since && (
        <div className="stack" style={{ gap: 12 }}>
          {steps.map(([l, v], i) => (
            <div key={l} className="funnel-row">
              <div className="small bold">{l}</div>
              <div><div className="funnel-bar" style={{ width: `${Math.max(1, Math.min(100, (v / Math.max(1, steps[0][1])) * 100))}%`, opacity: 1 - i * 0.12 }} /></div>
              <div className="tnum small" style={{ textAlign: 'right' }}><b>{fmtNum(v)}</b>{i > 0 && <span className="muted"> · {pct(v, steps[i - 1][1])}</span>}</div>
            </div>
          ))}
          <div className="small">
            {[['free', '🎁 Free cast'], ['paid', '💰 Có phí']].map(([c, l]) => {
              const s = sum('submit', e => e.cast_mode === c); const ok = sum('success', e => e.cast_mode === c);
              return <div key={c}><b>{l}</b>: {fmtNum(s)} gửi → {fmtNum(ok)} thành công ({pct(ok, s)}) → {fmtNum(approved(c))} được duyệt</div>;
            })}
          </div>
          {sources.length > 0 && <div className="small">{sources.map(([l, v, s]) => <div key={l}>{l}: {fmtNum(v)} mở trang → {fmtNum(s)} đăng ký ({pct(s, v)})</div>)}</div>}
          {errors.length > 0 && <div className="small muted">Ô hay bị lỗi khi bấm gửi: {errors.map(([l, n]) => `${l} (${n})`).join(' · ')}{sum('server_err') ? ` · Server từ chối / trùng (${sum('server_err')})` : ''}</div>}
          <div className="xs muted">Đếm theo phiên trình duyệt từ {data.since.split('-').reverse().join('/')}, không lưu thông tin cá nhân. Mỗi bước tính 1 lần / phiên. "Được duyệt" lấy theo trạng thái hiện tại.</div>
        </div>
      )}
    </div>
  );
}
