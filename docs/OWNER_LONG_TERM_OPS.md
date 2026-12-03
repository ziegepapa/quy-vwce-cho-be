# Quy trình vận hành dài hạn (owner)

Tài liệu này **không** thay H4/H5 behavioral proof. Nó đóng các hạng mục vận hành mà owner/CI có thể làm ngay.

## 1. H4 / H5 — trạng thái

| Hạng mục | Trạng thái | Việc cần |
|----------|------------|----------|
| H4 RLS hành vi (A/B/anonymous) | **BLOCKED** | Staging Supabase + anon/service credentials; không dùng production data |
| H5 migration reset/upgrade | **BLOCKED** | Controlled DB + ordered baseline; repo hiện có `schema.sql` + `002_…` (SQL Editor) |

Static policy: `docs/H4-RLS-EVIDENCE.md`, `supabase/schema.sql`.

## 2. Diễn tập backup thật (bắt buộc định kỳ)

1. **Thiết bị A:** Cài đặt → Dữ liệu → **Sao lưu JSON** → lưu file an toàn (không commit Git).
2. Ghi lại: số giao dịch, tổng góp, số dư hiển thị (Overview).
3. **Thiết bị B** (hoặc xóa dữ liệu local trên A sau khi đã có bản sao): Cài đặt → **Khôi phục dữ liệu** → chọn file.
4. So khớp: giao dịch, Overview, Settings kế hoạch.
5. Nếu lệch: **không** ghi đè thêm; giữ file backup và kiểm tra conflict/sync trước khi thao tác tiếp.

CI backup round-trip **không** thay bước này.

## 3. Checklist production sau mỗi deploy

Trên **iPhone Safari / PWA** (và desktop nếu tiện):

- [ ] App load (`/#/` hoặc start URL)
- [ ] PWA: thông báo cập nhật chỉ khi owner xác nhận (không force reload bất ngờ)
- [ ] Quote / giá VWCE hiển thị, không lỗi feed
- [ ] Overview: số liệu và data health hợp lý
- [ ] Transactions: danh sách, lọc, sheet không bị dock che
- [ ] Settings: 3 tab Chung / Giá / Dữ liệu; plan sheet mở được; bảng năm hiện
- [ ] PDF import (nếu dùng): sheet trên dock, nút reachable

CI: workflow `Production Health` (`verify:production`, `MAX_QUOTE_AGE_DAYS=7`).

## 4. Quote feed

- Workflow: `.github/workflows/update-vwce-price.yml`
  - T2–T6, 17:17–21:17 UTC (18:17–22:17 mùa đông / 19:17–23:17 mùa hè, giờ Berlin).
- Chỉ chạy cập nhật sau 18:00 Berlin; không ghi giá chưa đóng phiên. Cả VWCE và VALL phải đúng phiên đã đóng mới được tạo PR dữ liệu.
- Nếu thiếu phiên: xem Actions → **Update VWCE price**; chỉ dispatch sau 18:00 Berlin. Phân biệt lỗi nguồn, thiếu phiên và chưa phát hành. SUCCESS yêu cầu giá khớp trên main và Pages.

## 5. Đồng bộ & conflict (nhiều thiết bị)

1. Cài đặt → **Dữ liệu**.
2. Xem health: pending / conflict / dead outbox.
3. **Xử lý conflict thủ công** (owner chọn bản ghi) — app **không** auto-merge.
4. Dead outbox: chỉ revive khi đã hiểu nguyên nhân.
5. **Đăng xuất chỉ khi** không còn blocker sync/recovery (banner/recovery phải xong).

## 6. Chất lượng giao dịch

- Inbox “cần rà soát”: thiếu note, thiếu quantity, oversell, …
- Ưu tiên severity **action** trước.
- Nhập đủ chứng từ (PDF TR / thủ công); không để tồn đọng lâu.

## 7. Settings / Horizon

- Bảng kế hoạch năm = **minh họa thực tế từ góp + pha**, không phải lệnh mua/bán.
- **Không** đưa lại control “Preview chuyển đổi/năm” 8/12/16%.
- Giả định mô phỏng chỉ ảnh hưởng preview, không sửa ledger.
- **40 năm chỉ là cửa sổ tính của bộ mô phỏng, không phải vòng đời của app, kế hoạch, ETF hay ngày bán**. Chế độ C tìm mốc đạt mục tiêu tối đa 40 năm; nếu chưa đạt, kết quả là chưa xác định trong cửa sổ đó, không phải "40 năm là kết thúc". Không tự kéo dài phép dự báo vượt ngưỡng khi chưa có chính sách mô hình và kiểm thử. App/sổ đầu tư vẫn tồn tại không thời hạn cố định.

## 8. CSP

- CSP hiện là **meta** trong `index.html` (phù hợp GitHub Pages).
- Không phải HTTP response header cứng — giới hạn đã biết; không block ship.
