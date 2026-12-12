# Nạp ví qua PayOS

SDK chính thức: `@payos/node` 2.x. VietQR lấy từ response đã được SDK xác minh, render bằng `qrcode`.

## API

API ví yêu cầu đăng nhập. POST yêu cầu header `X-Requested-With: COMIX`; tạo/hủy đơn yêu cầu email đã xác minh.

| API | Tác dụng |
| --- | --- |
| `GET /api/wallet` | Số dư, lịch sử, 20 đơn gần nhất và chế độ thanh toán công khai |
| `POST /api/wallet/topup` | Body `{amount, key}`; tạo đơn PayOS hoặc nạp demo khi bật chủ động |
| `GET /api/wallet/orders/:id` | Kiểm tra quyền sở hữu, đối soát PayOS, trả trạng thái xác minh |
| `POST /api/wallet/orders/:id/cancel` | Body `{}`; hủy tại PayOS, vẫn ghi nhận nếu thanh toán hoàn tất trước thao tác hủy |
| `POST /api/payments/payos/webhook` | Webhook server-to-server, xác minh chữ ký SDK; không yêu cầu CSRF header trình duyệt |

`key` dài 8–100 ký tự, gồm chữ, số, `_`, `.`, `:`, `-`. Gửi lại cùng key/số tiền trả cùng đơn; khác số tiền trả 409. Client giữ key sau lỗi, tạo key mới khi đổi số tiền hoặc tạo đơn thành công.

Trạng thái: `pending`, `completed`, `cancelled`, `expired`. Link mặc định hết hạn sau 15 phút. Poll mỗi 5 giây; backend giới hạn đối soát cùng đơn. Thiếu tiền tiếp tục chờ. Khi PayOS xác nhận `PAID` và đủ tiền, ví nhận đúng số tiền đơn; phần dư không tự động cộng thêm.

MongoDB transaction đồng thời ghi trạng thái, cập nhật ví, thêm bút toán bất biến và thông báo. Unique key chặn cộng trùng khi webhook/polling chạy đồng thời. URL quay về và trạng thái từ trình duyệt không phải bằng chứng thanh toán.

Đơn PayOS và giao dịch tiền thật có `demo=false`. Tắt demo và cấu hình đủ ba khóa để nhận tiền thật. Số dư demo có sẵn không bị xóa/chuyển đổi; dùng database riêng cho thử nghiệm và vận hành.

## Cấu hình

1. Tạo, xác thực tài khoản/kênh thanh toán PayOS.
2. Điền `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` vào `.env`.
3. Đặt `DEMO_PAYMENTS=false`, chỉnh `CLIENT_ORIGIN`/`CLIENT_URL` theo frontend.
4. Khởi động backend, đặt webhook HTTPS public trong quản trị kênh PayOS.
5. Tạo đơn và thanh toán bằng ứng dụng ngân hàng. Đóng tab rồi mở lại mục ví để thử khôi phục đơn.

Mẫu webhook đã ký của PayOS được xác nhận mà không cộng tiền cho mã đơn không tồn tại. Lỗi merchant API trả 502, giữ nguyên đơn/số dư. Nếu mất response tạo đơn, backend khôi phục bằng chính orderCode đã lưu.

## Kiểm thử

`src/payments.test.ts` chạy MongoDB replica set trong database test, giả lập merchant API, tạo/xác minh chữ ký webhook bằng SDK thật. Bao phủ khôi phục đơn, idempotency, chữ ký sai, giả URL thành công, sai tiền/link, callback đồng thời, thiếu tiền, hủy/hết hạn, quyền sở hữu và cấu hình thiếu. Test không xác nhận việc liên kết ngân hàng của một tài khoản PayOS cụ thể.
