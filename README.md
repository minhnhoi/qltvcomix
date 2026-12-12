# COMIX Rental

Ứng dụng thuê/mua quyền đọc truyện, frontend React + Vite và backend Express + MongoDB.

## Chạy nhanh

Yêu cầu Node.js 22.18+ hoặc 24+ kèm npm.

```sh
node setup.js
```
1.
![alt text](images/image.png)

2.
![alt text](images/image-1.png)

3.
![alt text](images/image-2.png)

4.
![alt text](images/image-3.png)

5.
![alt text](images/image-4.png)

6.
![alt text](images/image-7.png)

7.
![alt text](images/image-8.png)

8.
![alt text](images/image-9.png)

9.
![alt text](images/image-5.png)

10.
![alt text](images/image-6.png)

11.
![alt text](images/image-10.png)



Script tự cài dependency còn thiếu, tạo `backend/.env` nếu chưa có, chuẩn bị nội dung, chạy MongoDB replica set local, seed danh mục và chạy hai server. Với `.env` rỗng hoặc thiếu cấu hình, script bổ sung MongoDB local và khóa JWT ngẫu nhiên; các giá trị đã cấu hình được giữ nguyên. Nhấn Ctrl+C để dừng.

- Frontend mặc định: http://127.0.0.1:5173
- Backend: http://127.0.0.1:4000/api/health
- `node setup.js --check`: chạy thử khởi động rồi dừng các dịch vụ do script tạo.
- `node setup.js --help`: xem hướng dẫn.
- `npm run admin:create`: tạo tài khoản quản trị.

Lần đầu cần Internet để tải thư viện, MongoDB (nếu chưa cài) và nội dung còn thiếu.

Tại PayOS, cấu hình webhook là `https://<backend-public>/api/payments/payos/webhook`. Khi test local có thể dùng tunnel HTTPS trỏ tới cổng backend. Nút kiểm tra và polling trong trang vẫn có thể xác nhận thanh toán nếu chưa có webhook public; webhook giúp xử lý ngay cả khi người dùng đóng trình duyệt.

Đặt `CLIENT_ORIGIN` đúng origin frontend, `CLIENT_URL` là URL đầy đủ nếu chạy dưới đường dẫn con hoặc hash router. `setup.js` dành cho localhost; triển khai server dùng `npm run build` và `npm start`.

Luồng sử dụng: **Ví & giao dịch → Nạp tiền → chọn/nhập số tiền → Thanh toán → quét VietQR hoặc mở trang PayOS**. Khoảng nạp: 10.000–5.000.000 VNĐ, cho phép số nguyên bất kỳ. Đóng hộp thoại hoặc tải lại trang rồi chọn **Xem thanh toán** để mở lại đơn đang chờ. Số dư chỉ được cộng một lần sau khi backend xác minh đơn đã thanh toán.

Muốn thử ví mà không chuyển khoản: để trống cả ba khóa PayOS và đặt `DEMO_PAYMENTS=true`. Giao diện ghi rõ chế độ demo. Khi có đủ ba khóa, PayOS được ưu tiên; lỗi PayOS không chuyển sang cộng tiền demo. Cấu hình thiếu một trong ba khóa sẽ khóa tạo thanh toán mới.

Không đưa khóa PayOS vào frontend. Chi tiết tại [backend/PAYOS.md](backend/PAYOS.md).

## Email đăng ký và OTP

OTP gửi qua Resend bằng `RESEND_API_KEY` và `RESEND_FROM` trong `backend/.env`. `RESEND_FROM` phải thuộc domain đã xác minh và bật gửi trong Resend, ví dụ `COMIX RENTAL <noreply@domain-cua-ban.com>`. Địa chỉ Gmail cá nhân không dùng làm người gửi Resend được; các biến `SMTP_*` không được dùng trong luồng này.

Chạy `npm run mail:check --workspace backend` để kiểm tra khóa và domain qua API mà không gửi email. Lệnh cần khóa có quyền đọc domain; nếu dùng khóa chỉ gửi, kiểm tra trạng thái tại dashboard Resend. Sau khi sửa `.env`, dừng và chạy lại `node setup.js`. Khi Resend từ chối, log backend ghi loại lỗi, HTTP status và domain gửi; không ghi khóa API hay OTP.

## Đăng nhập Google và Facebook

OAuth chỉ hiện nút khi provider đã cấu hình đủ `client id` và `client secret`. Backend dùng Authorization Code, PKCE (Google), state chống CSRF và mã trao đổi dùng một lần; secret không đi vào frontend. Email provider được xác minh trước khi tạo tài khoản. Nếu email OAuth trùng tài khoản email hiện có, lần đăng nhập đầu tiên sẽ liên kết provider đó; một email đã liên kết provider khác sẽ bị chặn để tránh chiếm tài khoản.

State và mã trao đổi được ràng buộc với trình duyệt khởi tạo bằng cookie HttpOnly (`SameSite=Lax`, `Secure` ở production). Frontend khác site có thể gửi challenge SHA-256 của verifier lưu trong sessionStorage khi bắt đầu, rồi gửi verifier cùng mã trao đổi; callback vẫn phải có cookie. Mã đã dùng, hết hạn hoặc từ trình duyệt khác đều bị từ chối.
```

## Cấu trúc

```text
comix-rental/
  frontend/       # Giao diện, public assets, dist, kiểm thử trình duyệt
  backend/        # API, nội dung, script local, dist, kiểm thử backend
  setup.js        # Điểm chạy nhanh
  package.json    # npm workspaces và lệnh chung
  package-lock.json
```

`node_modules` do npm tạo. Nội dung đọc, MongoDB local và `.env` nằm trong `backend`.
```

Build tạo `frontend/dist` và `backend/dist`. Backend production phục vụ luôn frontend đã build. E2E dùng database tách biệt và email giả; kiểm thử PayOS backend giả lập merchant API với bộ xác minh chữ ký SDK thật, không chuyển tiền thật.

`npm test` nạp cấu hình kiểm thử trước cấu hình ứng dụng: origin 5173, session cookie, PayOS/OAuth tắt mặc định và thông tin email giả. Giá trị trong `.env` không được dùng làm khóa provider cho kiểm thử; bài kiểm thử provider tự cấu hình dữ liệu giả. E2E cố định origin/URL 4010 và session cookie.

Nguồn tích hợp: [PayOS Node SDK](https://github.com/payOSHQ/payos-lib-node), [PayOS API](https://payos.vn/docs/api/).
