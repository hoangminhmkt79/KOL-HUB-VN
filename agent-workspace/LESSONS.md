# Lessons
Một dòng = một luật + nơi áp dụng. Luật nào đã được smoke/CI chặn hẳn thì có thể gỡ.

- Định danh công khai (@handle, SĐT) không đủ để ghi đè hồ sơ — chỉ gộp hồ sơ còn "Được mời" (`pages/api/creators`).
- So SĐT bằng 9 số cuối, không so chuỗi (+84 / 84 / 0).
- File import từ sàn: số có K/M/B/tr/tỷ, ngày dd/mm/yyyy giờ VN; ô trống không ghi đè; lấy đúng cột thời gian theo trạng thái.
- Ngày trong báo cáo bucket theo `Asia/Ho_Chi_Minh`, không theo giờ server.
- Một metric chỉ một định nghĩa: Overview, Campaigns, Forecast phải dùng cùng điều kiện (mẫu đã gửi, video không bị từ chối, % HH deal → campaign).
- Ràng buộc nghiệp vụ (slot, budget) phải chặn ở mọi đường ghi, không chỉ đường chính.
- Không tin dữ liệu chưa xác minh được (oEmbed lỗi → chờ duyệt tay, không auto-approve).
- Số video là luỹ kế: số theo kỳ = hiệu hai snapshot (`video_stats`); thiếu baseline thì loại và báo, không coi là 0. File cũ hơn chỉ ghi lịch sử; cột không suy ra được thì không ghi 0 thành mốc.
- Mọi đường ghi views/orders/gmv phải gọi `snapshotVideo`.
- Xoá một giá trị suy ra được (vd `cast_mode`) phải xoá cả dữ liệu nguồn, nếu không backfill lúc khởi động điền lại.
- Một phễu chỉ một đơn vị đếm (phiên hoặc hồ sơ); trộn đơn vị ra tỷ lệ > 100%.
- Nhiều agent sửa song song: chia file rõ ràng, rồi QC lại bản gộp — test riêng từng phần không bắt được lỗi ghép.
