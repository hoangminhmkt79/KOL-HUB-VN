# KOL Hub — luật làm việc cho AI agent

Next.js 14 (pages router) + Postgres. UI text tiếng Việt. Contract API: `docs/CONTRACT.md`.

## Learning loop (bắt buộc mỗi phiên có sửa code)
1. **Đọc** `agent-workspace/LESSONS.md` và `agent-workspace/BACKLOG.md` trước khi sửa.
2. **Làm** — chia việc theo lead trong `.claude/agents/`, mỗi file chỉ một người sửa tại một thời điểm.
3. **Kiểm** — `npm run build`, rồi `npm run smoke` trên server local + DB vứt đi.
4. **Học** — mỗi bug mới: thêm 1 check vào `scripts/smoke.js`; nếu là lỗi có thể lặp lại, thêm 1 dòng vào `LESSONS.md`.
5. **Ghi log** — 1 file `agent-workspace/logs/YYYY-MM-DD.md` theo mẫu trong `agent-workspace/README.md`; cập nhật `BACKLOG.md`.

## Bảo mật workspace
Repo **public**: không ghi PII (tên, SĐT, địa chỉ creator), secret, dữ liệu kinh doanh thật, hay cách khai thác lỗi chưa deploy bản vá.
