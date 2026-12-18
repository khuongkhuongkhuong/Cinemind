# 04 — Hợp đồng API (API Contract)

> Phiên bản: 1.35 — cập nhật 18/12/2026 (xem mục 6) · Hệ thống: **Cinemind**
> Đây là **bản cam kết** giữa Backend (Người A) và Frontend (Người B). Muốn đổi bất kỳ điều gì: thống nhất với người kia → sửa file này **trước** → rồi mới sửa code.

## 1. Quy ước chung

| Hạng mục | Quy ước |
|---|---|
| Base URL | `/api/v1` (dev: `http://localhost:4000/api/v1`) |
| Định dạng | JSON, tên trường `camelCase` |
| ID | UUID dạng chuỗi |
| Thời gian | ISO 8601 UTC, ví dụ `"2026-10-02T12:45:00.000Z"`; client tự đổi sang giờ Việt Nam. Tham số ngày dùng `YYYY-MM-DD` theo giờ Việt Nam |
| Tiền | Số nguyên VND, ví dụ `154000` |
| Phân trang | `?page=1&pageSize=20` (mặc định 1 / 20, tối đa 100) |
| Xác thực | Header `Authorization: Bearer <accessToken>` |
| Enum | Đúng tên trong `schema.prisma` (ví dụ `NOW_SHOWING`, `F2D`, `PENDING`) |

### 1.1 Định dạng response thống nhất

**Thành công**
```json
{ "success": true, "data": { } }
```

**Thành công — danh sách có phân trang**
```json
{
  "success": true,
  "data": [ ],
  "meta": { "page": 1, "pageSize": 20, "total": 57, "totalPages": 3 }
}
```

**Lỗi**
```json
{
  "success": false,
  "error": {
    "code": "SEAT_UNAVAILABLE",
    "message": "Một số ghế vừa có người chọn, vui lòng chọn ghế khác.",
    "details": { "seatIds": ["5f0c...", "9a1b..."], "seatLabels": ["G7"] }
  }
}
```
- `code`: mã máy đọc — **frontend rẽ nhánh theo `code`, không theo `message`**.
- `message`: tiếng Việt, hiển thị được cho người dùng.
- `details`: tùy chọn, thông tin thêm (lỗi validate từng trường, danh sách ghế…).
- Ngoại lệ duy nhất: endpoint IPN của VNPay trả theo định dạng VNPay yêu cầu (mục 3.6).

### 1.2 Bảng mã lỗi

| HTTP | `code` | Khi nào |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body / query sai định dạng. `details.fields = { "email": "Email không hợp lệ" }` |
| 401 | `UNAUTHORIZED` | Thiếu token hoặc token không hợp lệ |
| 401 | `TOKEN_EXPIRED` | Access token hết hạn → client gọi `/auth/refresh` rồi thử lại |
| 401 | `INVALID_CREDENTIALS` | Sai email hoặc mật khẩu |
| 403 | `FORBIDDEN` | Không đủ quyền / không phải chủ đơn |
| 403 | `ACCOUNT_DISABLED` | Tài khoản bị khóa |
| 403 | `EMAIL_NOT_VERIFIED` | Chưa xác minh email nên chưa giữ ghế được (BR-40) |
| 404 | `NOT_FOUND` | Không tìm thấy tài nguyên |
| 409 | `EMAIL_EXISTS` | Đăng ký trùng email |
| 409 | `SEAT_UNAVAILABLE` ⭐ | Ghế vừa bị người khác giữ / bán. `details.seatIds`, `details.seatLabels` |
| 409 | `ORDER_NOT_PENDING` | Thao tác trên đơn không còn ở trạng thái chờ thanh toán |
| 409 | `SHOWTIME_OVERLAP` | Admin tạo suất trùng giờ trong cùng phòng. `details.conflictShowtimeId` |
| 409 | `RESOURCE_IN_USE` | Xóa dữ liệu đã có lịch sử (phim đã có suất, combo đã bán…) |
| 409 | `TICKET_ALREADY_USED` | Vé đã check-in. `details.checkedInAt` |
| 410 | `ORDER_EXPIRED` ⭐ | Đơn đã quá hạn giữ ghế |
| 422 | `SHOWTIME_CLOSED` | Suất đã hủy hoặc còn < 15 phút trước giờ chiếu (BR-04) |
| 422 | `SEAT_LIMIT_EXCEEDED` | Quá 8 ghế (BR-02) |
| 422 | `CODE_INVALID` | Mã xác minh / đặt lại mật khẩu sai, hết hạn hoặc đã nhập quá 5 lần (BR-41) |
| 422 | `COUPLE_SEAT_INCOMPLETE` | Chọn lẻ ghế đôi (BR-05) |
| 422 | `PROMO_INVALID` | Mã không dùng được. `details.reason`: `NOT_FOUND` \| `NOT_STARTED` \| `EXPIRED` \| `USAGE_LIMIT_REACHED` \| `MIN_ORDER_NOT_MET` \| `ALREADY_USED` |
| 422 | `TICKET_NOT_PAID` | Tra cứu vé của đơn chưa thanh toán |
| 422 | `CHECKIN_NOT_ALLOWED` | Ngoài khung giờ check-in (BR-34). `details.reason`: `TOO_EARLY` \| `TOO_LATE` |
| 429 | `RATE_LIMITED` | Gọi quá nhiều lần theo IP: đăng nhập 20 lần / 15 phút, đăng ký 20 lần / giờ, `/auth/refresh` 60 lần / 15 phút, đổi mật khẩu 10 lần / 15 phút |
| 503 | `AI_UNAVAILABLE` | Trợ lý AI tạm thời không dùng được (chưa cấu hình khóa, hoặc dịch vụ LLM lỗi / quá tải). Không lộ chi tiết kỹ thuật |
| 500 | `INTERNAL_ERROR` | Lỗi không mong đợi (không lộ chi tiết kỹ thuật ra ngoài) |

**Quy tắc chung về an toàn (v1.18):** body JSON tối đa 100 KB (lớn hơn → `413` với `code = VALIDATION_ERROR`); chuỗi chứa ký tự NUL (`\u0000`, `%00`) hoặc `%xx` hỏng trong URL → `400 VALIDATION_ERROR`. Mọi phản hồi có `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` và CSP chặn nhúng; các route `/auth`, `/me`, `/orders`, `/payments`, `/staff`, `/admin` trả `Cache-Control: no-store` (production thêm HSTS). Access token chỉ nhận thuật toán HS256.

### 1.3 Xác thực (JWT)

- **Access token**: sống 15 phút, trả trong body, client giữ trong bộ nhớ (biến/state), gửi qua header.
- **Refresh token**: sống 7 ngày, server đặt trong **cookie `httpOnly`** (JavaScript không đọc được → khó bị đánh cắp), `path=/api/v1/auth`.
- Client (Axios interceptor): nhận `401 TOKEN_EXPIRED` → gọi `POST /auth/refresh` → lưu access token mới → gửi lại request cũ. Refresh thất bại → chuyển về `/login`.
- Axios cần `withCredentials: true` để gửi cookie.
- **Rotation (v1.3):** mỗi lần `POST /auth/refresh` thành công, server thu hồi refresh token cũ và đặt cookie mới (token chỉ dùng được một lần). Response vẫn chỉ có `{ accessToken }`; client không cần xử lý thêm vì cookie do trình duyệt tự cập nhật.

### 1.4 Ký hiệu quyền

`Public` = ai cũng gọi được · `USER` = đã đăng nhập (mọi vai trò) · `Owner` = chủ đơn hàng · `STAFF` = STAFF hoặc ADMIN · `ADMIN` = chỉ ADMIN.

---

## 2. Danh sách endpoint

### 2.1 Xác thực

| Method | Path | Quyền | Body / Query | Response `data` | Lỗi chính |
|---|---|---|---|---|---|
| POST | `/auth/register` | Public | `{ email, password (≥ 8), fullName, phone? }` | `201 { user, accessToken }` + cookie | `VALIDATION_ERROR`, `EMAIL_EXISTS` |
| POST | `/auth/login` | Public | `{ email, password }` | `{ user, accessToken }` + cookie | `INVALID_CREDENTIALS`, `ACCOUNT_DISABLED`, `RATE_LIMITED` |
| POST | `/auth/refresh` | Cookie | — | `{ accessToken }` | `UNAUTHORIZED` |
| POST | `/auth/logout` | USER | — | `204` (thu hồi refresh token, xóa cookie) | — |
| GET | `/auth/me` | USER | — | `user` | `UNAUTHORIZED` |
| POST | `/auth/verify-email` | USER | `{ code }` | `user` (`emailVerified: true`) | `VALIDATION_ERROR`, `CODE_INVALID`, `RATE_LIMITED` |
| POST | `/auth/resend-code` | USER | — | `{ alreadyVerified }` | `RATE_LIMITED` (`details.retryAfterSec`) |
| POST | `/auth/forgot-password` | Public | `{ email }` | `{ sent: true }` — **luôn giống nhau** dù email có tồn tại hay không | `VALIDATION_ERROR`, `RATE_LIMITED` |
| POST | `/auth/reset-password` | Public | `{ email, code, newPassword (≥ 8) }` | `{ reset: true }` | `VALIDATION_ERROR`, `CODE_INVALID`, `RATE_LIMITED` |

**Xác minh email, quên mật khẩu (v1.31, BR-40 → BR-42):**
- Mọi `user` trả về (`register`, `login`, `me`, sửa hồ sơ) có thêm `emailVerified: boolean`. `register` tạo tài khoản **chưa xác minh** và gửi mã; gửi mail lỗi không làm đăng ký thất bại (dùng `resend-code`).
- `verify-email` đã xác minh rồi thì trả nguyên `user`. Khi sai: `details.attemptsLeft` (số lần còn lại, 0 = phải xin mã mới).
- `forgot-password` không tiết lộ email nào tồn tại: tài khoản không có / bị khóa / đang trong thời gian chờ đều nhận cùng phản hồi; việc gửi mail chạy sau khi đã trả lời. `reset-password` trả cùng một `CODE_INVALID` cho mọi nguyên nhân (không có `attemptsLeft`).
- `POST /orders` (và tool `hold_seats` của trợ lý AI) trả `403 EMAIL_NOT_VERIFIED` khi chưa xác minh.
- Email gửi qua SMTP Gmail (`MAIL_USER`, `MAIL_APP_PASSWORD`). Chưa cấu hình: chế độ dev **in mã ra log server**; production bắt buộc cấu hình.

### 2.2 Danh mục (công khai)

| Method | Path | Quyền | Query | Response `data` |
|---|---|---|---|---|
| GET | `/movies` | Public | `status`, `q`, `genreId`, `page`, `pageSize` | `MovieSummary[]` + `meta` |
| GET | `/movies/:slug` | Public | — | `MovieDetail` |
| GET | `/genres` | Public | — | `[{ id, name }]` |
| GET | `/cities` | Public | — | `[{ id, name }]` |
| GET | `/cinemas` | Public | `cityId` | `[{ id, name, address, cityId }]` |
| GET | `/movies/:movieId/showtimes` | Public | `date` (bắt buộc), `cityId` (bắt buộc) | Suất chiếu **nhóm theo rạp → định dạng** (mẫu 3.2) |
| GET | `/cinemas/:cinemaId/showtimes` | Public | `date` (bắt buộc) | Suất chiếu của một rạp **nhóm theo phim → định dạng** (mẫu 3.2b) (S) |
| GET | `/showtimes/:id` | Public | — | `ShowtimeDetail` (phim, rạp, phòng, giờ, định dạng, `isOpenForSale`) |
| GET | `/showtimes/:id/seats` | Public | — | **Sơ đồ ghế** (mẫu 3.3) |
| GET | `/combos` | Public | — | `[{ id, name, description, price, imageUrl }]` |
| GET | `/banners` | Public | — | `[{ id, title, imageUrl, linkUrl }]` (C) |

### 2.3 Đặt vé ⭐

| Method | Path | Quyền | Body | Response `data` | Lỗi chính |
|---|---|---|---|---|---|
| POST | `/orders` | USER | `{ showtimeId, seatIds: [] }` | `201 Order` (PENDING) — mẫu 3.4 | `SEAT_UNAVAILABLE`, `EMAIL_NOT_VERIFIED`, `SEAT_LIMIT_EXCEEDED`, `COUPLE_SEAT_INCOMPLETE`, `SHOWTIME_CLOSED`, `VALIDATION_ERROR` |
| GET | `/orders/:id` | Owner | — | `Order` | `NOT_FOUND`, `FORBIDDEN` |
| PUT | `/orders/:id/combos` | Owner | `{ items: [{ comboId, quantity }] }` — **thay cả danh sách**; `[]` = bỏ hết | `Order` (tổng tiền mới) | `ORDER_EXPIRED`, `ORDER_NOT_PENDING`, `VALIDATION_ERROR` |
| POST | `/orders/:id/promotion` | Owner | `{ code }` | `Order` | `PROMO_INVALID`, `ORDER_EXPIRED` |
| DELETE | `/orders/:id/promotion` | Owner | — | `Order` | `ORDER_EXPIRED` |
| POST | `/orders/:id/cancel` | Owner | — | `Order` (CANCELLED) | `ORDER_NOT_PENDING` |
| POST | `/orders/:id/payments` | Owner | `{ bankCode? }` | `201 { paymentId, txnRef, paymentUrl, expiresAt }` — mẫu 3.5 | `ORDER_EXPIRED`, `ORDER_NOT_PENDING` |
| GET | `/payments/:txnRef/status` | Owner | — | `{ orderId, orderStatus, paymentStatus }` — trang P07 hỏi định kỳ | `NOT_FOUND` |

### 2.4 Tài khoản của tôi

| Method | Path | Quyền | Body / Query | Response `data` |
|---|---|---|---|---|
| GET | `/me/orders` | USER | `status` (mặc định `PAID`), `page` | `OrderSummary[]` + `meta` ("Vé của tôi") |
| GET | `/me/orders/:code` | Owner | — | `Order` đầy đủ + `qrContent` — mẫu 3.7 |
| PATCH | `/me/profile` | USER | `{ fullName?, phone? }` | `user` (S) |
| PUT | `/me/password` | USER | `{ currentPassword, newPassword }` | `204` (S) |

**Hồ sơ & mật khẩu (v1.13):**
- `PATCH /me/profile` chỉ nhận `fullName` và `phone` (`null` = xóa số). Trường lạ như `role`, `email`, `points` bị từ chối `400 VALIDATION_ERROR` (không bị bỏ qua lặng lẽ). Body rỗng → 400.
- `PUT /me/password`: sai `currentPassword` → **`400 VALIDATION_ERROR`** với `details.fields.currentPassword` (không phải `401`, vì client dùng `401` để hiểu là hết phiên); `newPassword` phải ≥ 8 ký tự và khác mật khẩu cũ. Thành công trả `204` và **thu hồi mọi refresh token** (đăng xuất các thiết bị khác) nhưng đặt cookie refresh mới cho thiết bị đang dùng, nên client không cần làm gì thêm. Access token cũ còn dùng được tới khi hết hạn (tối đa 15 phút). Giới hạn 10 lần / 15 phút.

### 2.5 Thanh toán VNPay (server ↔ VNPay)

| Method | Path | Gọi bởi | Ghi chú |
|---|---|---|---|
| GET | `/payments/vnpay/ipn` | **VNPay** | Query `vnp_*` có chữ ký. Response theo định dạng VNPay (mục 3.6). Chỉ endpoint này được đổi đơn sang PAID |
| — | Return URL = `<client>/payment/result` | Trình duyệt | Trang P07 của frontend; đọc `vnp_TxnRef` trên URL rồi gọi `/payments/:txnRef/status` |
| POST | `/dev/payments/:txnRef/simulate` | Dev | `{ result: "SUCCESS" \| "FAILED" }` — **chỉ bật khi `NODE_ENV=development` VÀ `ENABLE_DEV_ROUTES=true`** (mặc định tắt; production từ chối khởi động nếu bật); giả lập IPN để test/demo khi không có mạng |

### 2.6 Nhân viên soát vé

| Method | Path | Quyền | Response `data` | Lỗi chính |
|---|---|---|---|---|
| GET | `/staff/tickets/:code` | STAFF | `{ order, canCheckIn, reason? }` | `NOT_FOUND` |
| POST | `/staff/tickets/:code/check-in` | STAFF | `Order` (có `checkedInAt`) — mẫu 3.8 | `TICKET_ALREADY_USED`, `TICKET_NOT_PAID`, `CHECKIN_NOT_ALLOWED` |

### 2.7 Quản trị (tiền tố `/admin`, quyền ADMIN)

| Nhóm | Endpoint | Ghi chú |
|---|---|---|
| Phim | `GET /admin/movies?q&status&page` · `POST /admin/movies` · `PUT /admin/movies/:id` · `PATCH /admin/movies/:id/status` `{ status }` · `DELETE /admin/movies/:id` | Xóa phim đã có suất → `RESOURCE_IN_USE`; dùng "Ngừng chiếu" (`ENDED`). Ảnh nhập dạng URL (upload file: C) |
| Thể loại | `GET/POST /admin/genres` · `PUT/DELETE /admin/genres/:id` | |
| Rạp, phòng | `GET /admin/cinemas` · `POST /admin/cinemas` `{ cityId, name, address, phone?, isActive? }` · `PUT /admin/cinemas/:id` (sửa một phần, cùng các trường) · `POST /admin/cinemas/:id/rooms` · `PUT /admin/rooms/:id` · `DELETE /admin/rooms/:id` (v1.29) · `GET /admin/rooms/:id/seats` | Tạo / sửa **rạp** (v1.20), quản lý **phòng** (v1.29) |
| Nhật ký | `GET /admin/audit-logs?actorId&entityType&page&pageSize` | v1.21 (FR-39). Xem mục "Nhật ký thao tác" bên dưới |
| Suất chiếu | `GET /admin/showtimes?cinemaId&roomId&date&page` · `POST /admin/showtimes` `{ movieId, roomId, startTime, format, audio, basePrice? }` · `POST /admin/showtimes/bulk` (v1.28) · `PUT /admin/showtimes/:id` · `PATCH /admin/showtimes/:id/cancel` | Server tự tính `endTime` (thời lượng + 15 phút dọn phòng) và `basePrice` từ bảng giá nếu không gửi. Trùng giờ → `SHOWTIME_OVERLAP`. Sửa / hủy suất đã bán vé → `RESOURCE_IN_USE` |
| Bảng giá | `GET /admin/pricing` → `{ priceRules[], surcharges[] }` · `PUT /admin/pricing` (cùng cấu trúc) | Không ảnh hưởng đơn / suất đã tạo (BR-14) |
| Đơn hàng | `GET /admin/orders?status&from&to&q&page` · `GET /admin/orders/:id` (kèm `payments[]`) · `PATCH /admin/orders/:id/refund` | `refund`: chỉ từ `REFUND_PENDING` → `REFUNDED` (ghi nhận hoàn tiền thủ công) |
| Combo | `GET/POST /admin/combos` · `PUT/DELETE /admin/combos/:id` | |
| Khuyến mãi | `GET/POST /admin/promotions` · `PUT/DELETE /admin/promotions/:id` | `code` tự viết hoa, duy nhất |
| Tài khoản | `GET /admin/users?q&role&page` · `POST /admin/users` (tạo STAFF) · `PATCH /admin/users/:id` `{ role?, isActive? }` | Admin không tự khóa / hạ quyền chính mình |
| Báo cáo | `GET /admin/reports/revenue?from&to&groupBy=day\|movie\|cinema` | `[{ key, label, revenue, ticketCount, orderCount }]` — chỉ tính đơn PAID |
| Banner | `GET/POST /admin/banners` · `PUT/DELETE /admin/banners/:id` | C |

Mọi endpoint danh sách admin trả `meta` phân trang; tạo mới trả `201`; xóa thành công trả `204`.

**Rạp & phòng (v1.19, chỉ đọc):** `GET /admin/cinemas` trả `[{ id, name, address, phone, isActive, city: { id, name }, rooms: [{ id, name, isActive, seatCount }] }]` (gồm cả rạp / phòng đã tắt) để chọn phòng khi tạo suất chiếu. `GET /admin/rooms/:id/seats` trả `{ room: { id, name, cinema: { id, name } }, rows[], seats: [{ id, row, number, label, type, pairCode, isActive }] }` — sơ đồ ghế **vật lý** (không có trạng thái đặt chỗ hay giá; chúng thuộc về từng suất chiếu). 

`phone` của **rạp** (v1.33): tùy chọn, 10 **hoặc 11** chữ số bắt đầu bằng 0 (số máy bàn rạp như `02838000001` có 11 chữ số). Số của người dùng / nhân viên vẫn đúng 10 chữ số.

**Quản lý phòng chiếu (v1.29, FR-32a):** cả ba trả (hoặc tác động lên) phòng dạng `{ id, name, isActive, seatCount }`.
- `POST /admin/cinemas/:id/rooms` `{ name, template }` → `201`. `name` 1–30 ký tự, duy nhất trong rạp. `template` ∈ `SMALL` (6 hàng × 10 ghế = 60) · `MEDIUM` (8 × 12 = 96, giống dữ liệu mẫu) · `LARGE` (10 × 14 = 140); hàng cuối là ghế đôi, các hàng đầu ghế thường, còn lại VIP (SMALL: 2 hàng thường; MEDIUM, LARGE: 3). Phòng và ghế được tạo trong **một transaction**. Rạp không tồn tại → `404`; trùng tên → `400 VALIDATION_ERROR` (`details.fields.name`).
- `PUT /admin/rooms/:id` `{ name?, isActive? }` (phải có ít nhất một trường; không nhận trường lạ) → `200`. **Ngưng phòng** (`isActive: false`) khi còn suất **chưa chiếu** đã có người mua/giữ vé → `409 RESOURCE_IN_USE`. Phòng ngưng: các suất của phòng **giữ nguyên** nhưng biến khỏi lịch chiếu của khách và đóng bán (`isOpenForSale = false`, giữ ghế → `422 SHOWTIME_CLOSED`); không tạo / chuyển suất vào được; mở lại thì các suất hiện trở lại. Rạp tắt cũng đóng bán như vậy.
- `DELETE /admin/rooms/:id` → `204`. Chỉ xóa phòng **chưa từng có suất chiếu** (kể cả đã hủy); ngược lại `409 RESOURCE_IN_USE` (dùng "ngưng"). Xóa cả ghế của phòng.
- Sơ đồ ghế của phòng đã tạo **không sửa được** (không có trình vẽ sơ đồ).

**Nhật ký thao tác (v1.21, FR-39):** mọi yêu cầu **ghi** (POST / PUT / PATCH / DELETE) dưới `/admin` **thành công** (mã 2xx), cùng `POST /staff/tickets/:code/check-in`, được ghi vào bảng `AuditLog`. `GET /admin/audit-logs` trả (mới nhất trước, có phân trang) `[{ id, createdAt, action, entityType, entityId, actor: { id, fullName, email } | null, details }]`; lọc theo `actorId`, `entityType`.
- `action` là **mẫu route**, vd `PATCH /admin/orders/:id/refund`; `entityType` là nhóm (`orders`, `users`, `movies`…); `entityId` lấy từ `:id` trên đường dẫn (hoặc `id` của đối tượng vừa tạo).
- `details` = `{ fields: [tên các trường body], values?: { role, isActive, status } }` — chỉ **tên** trường và ba giá trị không nhạy cảm; **không bao giờ** lưu giá trị mật khẩu hay nội dung body.
- Chỉ ghi yêu cầu **thành công**. Ghi nhật ký là "best-effort" **sau khi** trả phản hồi: nếu ghi lỗi thì chỉ log lỗi ở server, không làm hỏng thao tác của admin (đánh đổi đã chấp nhận). Nhật ký **chỉ thêm**, không có API sửa / xóa.

**Danh sách suất quản trị (v1.28):** mỗi phần tử của `GET /admin/showtimes` có thêm `bookedSeats` (số ghế đã bán hoặc đang được giữ còn hạn) để trang lịch đánh dấu suất đã có khách.

**Tạo suất hàng loạt (v1.28, FR-31b):** `POST /admin/showtimes/bulk`
```json
// Request
{ "movieId": "...", "roomId": "...", "dates": ["2026-11-28", "2026-11-29"], "times": ["09:00", "13:30"],
  "format": "F2D", "audio": "SUBTITLE", "basePrice": 90000, "dryRun": true }
// data
{ "dryRun": true, "okCount": 3, "skippedCount": 1, "items": [
  { "date": "2026-11-28", "time": "09:00", "startTime": "...", "endTime": "...", "basePrice": 90000, "result": "OK", "conflict": null },
  { "date": "2026-11-28", "time": "13:30", "startTime": "...", "endTime": "...", "basePrice": 90000, "result": "OVERLAP",
    "conflict": { "showtimeId": "...", "movieTitle": "...", "startTime": "...", "endTime": "..." } } ] }
```
- Ngày và giờ theo **giờ Việt Nam**; server ghép thành mỗi (ngày × giờ) một suất. `dates` 1–31 ngày, `times` 1–12 giờ, trùng lặp được gộp, tổng không quá **200** suất (`400 VALIDATION_ERROR`).
- `result`: `OK` (tạo được / đã tạo) · `PAST` (giờ đã qua) · `OVERLAP` (trùng suất đang có trong phòng, kèm `conflict`) · `BATCH_OVERLAP` (trùng một suất đứng trước trong chính lô này, `conflict.showtimeId = null`).
- `dryRun: true` chỉ xem trước, **không ghi gì** (`200`). `dryRun: false` (mặc định) tạo **các suất `OK`**, bỏ qua suất lỗi và liệt kê trong `items` (`201`). Chạy trong một transaction đã khóa theo phòng, nên kết quả tính lại tại thời điểm tạo, có thể khác bản xem trước.
- `basePrice` không gửi thì tra bảng giá cho từng ngày (ngày thường / cuối tuần). Cùng luật 15 phút dọn phòng như tạo một suất.

**Tạo / sửa rạp (v1.20):** `POST /admin/cinemas` → `201` + rạp (cùng dạng phần tử của `GET /admin/cinemas`, `rooms: []`). `PUT /admin/cinemas/:id` sửa một phần (phải có ít nhất một trường; không nhận trường lạ). `cityId` không tồn tại → `400 VALIDATION_ERROR` (`details.fields.cityId`); rạp không tồn tại → `404 NOT_FOUND`. **Tắt rạp** (`isActive: false`) khi rạp còn suất chiếu **chưa chiếu** đã có người mua/giữ vé → `409 RESOURCE_IN_USE` (hủy / hoàn tiền các đơn đó trước). Rạp tắt biến khỏi `GET /cinemas` và lịch chiếu của khách; suất / đơn cũ giữ nguyên để tra cứu. Chưa có thao tác xóa rạp (dùng "tắt"). Số điện thoại: `0` + 9 chữ số, hoặc `null` (không có).

**Phim (v1.14):** `POST /admin/movies` nhận `title`, `description`, `durationMin` (1–600), `ageRating`, `releaseDate` (`YYYY-MM-DD`) và tùy chọn `status` (mặc định `COMING_SOON`), `director`, `actors`, `language`, `posterUrl`, `trailerUrl`, `genreIds[]`; trả `MovieDetail` (mục 3.0). `slug` do server sinh từ tên (trùng thì thêm `-2`, `-3`...) và **không đổi** khi sửa tên; client gửi `slug` hoặc trường lạ → `400`. `posterUrl`/`trailerUrl` chỉ nhận `http(s)://` (chặn `javascript:`, `data:`). `PUT` sửa từng phần (không nhận `status`; có `genreIds` thì thay cả danh sách thể loại). `GET /admin/movies` thấy mọi trạng thái kể cả `ENDED`. Ràng buộc với lịch chiếu → `409 RESOURCE_IN_USE`: không đổi `durationMin` và không chuyển `ENDED` khi phim còn suất `OPEN` sắp tới; không xóa phim đã từng có suất (kể cả đã qua / đã hủy). `DELETE` thành công trả `204`.

**Tài khoản (v1.15):** `GET /admin/users?q&role&page` (tìm email / họ tên, không lộ mật khẩu). `POST /admin/users` **luôn tạo `STAFF`**, không nhận `role` (gửi → `400`); body `{ email, password (≥ 8), fullName, phone? }`; email trùng → `409 EMAIL_EXISTS`. `PATCH /admin/users/:id` nhận `{ role?, isActive? }` (trường lạ → `400`). Quy tắc → `403 FORBIDDEN`: admin không tự khóa hoặc tự đổi vai trò của chính mình; luôn phải còn ít nhất một admin đang hoạt động. Khóa tài khoản thu hồi mọi refresh token. **Hiệu lực:** `/admin/*` và `/staff/*` đọc lại vai trò và trạng thái từ DB ở mỗi request nên khóa / hạ quyền có hiệu lực **ngay** (token cũ nhận `403 FORBIDDEN` hoặc `403 ACCOUNT_DISABLED`); các route khách hàng thường vẫn chấp nhận access token cũ tới khi hết hạn (tối đa 15 phút).

**Thể loại, combo, khuyến mãi (v1.16):** body của mọi `POST`/`PUT` không chấp nhận trường lạ (`400`). Trùng tên thể loại / trùng mã khuyến mãi → `400 VALIDATION_ERROR` với `details.fields.name` / `details.fields.code` (để hiện ngay ở ô nhập). `DELETE` trả `204`; thể loại đang gắn phim, combo đã có trong đơn, mã khuyến mãi đã gắn vào đơn → `409 RESOURCE_IN_USE` (với combo và mã: chuyển `isActive = false` để ngừng bán / tắt mã). `GET /admin/genres` trả thêm `movieCount`; `GET /admin/combos` gồm cả combo đã ngừng bán (`GET /combos` công khai chỉ trả combo đang bán). Đổi giá combo không ảnh hưởng đơn đã tạo (BR-14). **Combo:** `{ name, price (VND, nguyên, 0–10.000.000), description?, imageUrl? (http/https), isActive? }`. **Khuyến mãi:** `{ code, name, discountType, discountValue, startAt, endAt, description?, maxDiscount?, minOrderValue?, usageLimit?, isActive? }`; `code` tự viết hoa, 3–30 ký tự `A-Z 0-9 - _`; `PERCENT` có `discountValue` 1–100, `maxDiscount` chỉ dùng với `PERCENT`, `endAt` phải sau `startAt`; `PUT` sửa từng phần, **không** đổi được `code` và `usedCount`, và các ràng buộc được kiểm tra trên dữ liệu sau khi trộn với bản cũ.

**Bảng giá và banner (v1.17):** `GET /admin/pricing` trả `{ priceRules: [{ format, dayType, basePrice }] (6 phần tử), surcharges: [{ seatType, surcharge }] (3 phần tử) }`. `PUT /admin/pricing` nhận **đúng cấu trúc đó, đủ 6 + 3 ô, mỗi ô đúng một lần** (thiếu / trùng / giá âm hoặc lẻ / trường lạ → `400`), ghi trong một transaction nên hoặc cả bảng đổi hoặc không gì đổi. Giá là số nguyên VND, 0–5.000.000. Phạm vi ảnh hưởng: suất chiếu **đã tạo** giữ nguyên `basePrice` và đơn đã tạo giữ nguyên giá (BR-14); giá gốc mới chỉ áp cho suất tạo **mới**; phụ thu loại ghế được đọc lúc giữ ghế nên áp cho đơn mới trên mọi suất. **Banner:** `{ title, imageUrl, linkUrl?, sortOrder?, isActive?, startAt?, endAt? }`; `imageUrl` / `linkUrl` chỉ nhận `http(s)://` hoặc đường dẫn nội bộ bắt đầu bằng một dấu `/` (cấm `//host`, `javascript:`, `data:`...); `endAt` phải sau `startAt` (kiểm tra sau khi trộn khi sửa từng phần); xóa → `204`. `GET /admin/banners` trả mọi banner; `GET /banners` công khai chỉ trả banner đang bật và trong khung thời gian, theo `sortOrder`.

**Suất chiếu (v1.10):** mỗi phần tử trả `{ id, startTime, endTime, format, audio, basePrice, status, movie: { id, title }, cinema: { id, name }, room: { id, name } }`. `startTime` nhận chuỗi ISO 8601 và phải ở tương lai. Trùng giờ = hai khoảng `[start, end)` chồng nhau trong cùng phòng, bỏ qua suất đã hủy; suất nối đuôi (bắt đầu đúng lúc suất trước kết thúc) **không** trùng. "Đã bán vé" (`RESOURCE_IN_USE`) = suất có đơn `PAID`, `REFUND_PENDING`, hoặc `PENDING` còn hạn giữ ghế. Hủy suất là đổi `status = CANCELLED` (không xóa); gọi lại trên suất đã hủy trả nguyên suất đó. Cả nhóm `/admin/*` chỉ ADMIN (STAFF nhận `403`).

**Đơn hàng (v1.11):** `GET /admin/orders` trả mỗi đơn `{ id, code, status, total, createdAt, paidAt, checkedInAt, user: { id, email, fullName }, seatLabels, showtime: { startTime, movieTitle, cinemaName } }`, mới nhất trước; `q` tìm theo mã đơn / email / họ tên (không phân biệt hoa-thường); `from`/`to` là `YYYY-MM-DD` giờ VN, `to` gồm cả ngày đó. `GET /admin/orders/:id` trả `Order` + `createdAt` (v1.30) + `user` + `payments[]` (không có dữ liệu thô của cổng thanh toán). `PATCH /admin/orders/:id/refund` chỉ nhận đơn `REFUND_PENDING`; đơn ở trạng thái khác (kể cả đã `REFUNDED`) → `409 ORDER_NOT_PENDING`. Hệ thống **không tự chuyển tiền**: admin hoàn qua VNPay rồi bấm ghi nhận.

**Báo cáo doanh thu (v1.12):** `GET /admin/reports/revenue?from&to&groupBy` — `from`/`to` là `YYYY-MM-DD` giờ VN, gồm cả ngày `to`; mặc định là 30 ngày kết thúc hôm nay; tối đa 366 ngày (quá hoặc `from > to` → `400 VALIDATION_ERROR`); `groupBy` ∈ `day` (mặc định) | `movie` | `cinema`. Chỉ tính đơn `PAID`, ngày tính theo `paidAt` (lúc thu tiền) theo giờ VN. `revenue` = tổng tiền khách thực trả (sau giảm giá), `ticketCount` = số ghế (ghế đôi tính 2), `orderCount` = số đơn. `day` trả đủ mọi ngày trong khoảng, ngày không có doanh thu có `revenue = 0` (để vẽ biểu đồ liên tục); `movie`/`cinema` chỉ liệt kê nhóm có doanh thu, xếp theo doanh thu giảm dần. Đơn `REFUND_PENDING`, `REFUNDED` không tính.

### 2.8 Trợ lý AI đặt vé (v1.22 — thiết kế, xem docs/07)

Mọi endpoint cần đăng nhập (USER trở lên). `userId` lấy từ token; phiên chat chỉ chủ phiên mới đọc / ghi được (người khác → `403`, không tồn tại → `404`). Giới hạn: **20 tin / phút** và **200 tin / ngày** mỗi tài khoản (`RATE_LIMITED`); tin nhắn ≤ 1000 ký tự.

| Method | Path | Quyền | Body / Query | Response `data` | Lỗi chính |
|---|---|---|---|---|---|
| POST | `/ai/chat` | USER | `{ sessionId?, text }` (không có `sessionId` = mở phiên mới) | `{ sessionId, reply }` — mẫu 3.9 | `VALIDATION_ERROR`, `RATE_LIMITED`, `AI_UNAVAILABLE`, `NOT_FOUND`, `FORBIDDEN` |
| POST | `/ai/confirm` | USER | `{ sessionId, actionId, approve }` | `{ reply }` — mẫu 3.9 | `NOT_FOUND` (không có việc chờ / đã dùng / hết hạn), `FORBIDDEN`, `AI_UNAVAILABLE`, và mã lỗi nghiệp vụ của thao tác (`SEAT_UNAVAILABLE`, `PROMO_INVALID`…) được **diễn đạt trong `reply`**, không trả lỗi HTTP |
| GET | `/ai/sessions/:id` | USER (chủ phiên) | — | `{ sessionId, status, messages[], pendingAction? }` (nạp lại khung chat sau khi tải lại trang) | `NOT_FOUND`, `FORBIDDEN` |
| DELETE | `/ai/sessions/:id` | USER (chủ phiên) | — | `{ sessionId, status: "CLOSED" }` (bắt đầu cuộc trò chuyện mới) | `NOT_FOUND`, `FORBIDDEN` |

**Quy tắc ⭐ (docs/07 mục 8):** tool thay đổi dữ liệu (`hold_seats`, `set_combos`, `apply_promotion`, `create_payment_link`, `cancel_order`) **không bao giờ** chạy từ lượt trò chuyện. LLM chỉ đề xuất → server tạo `pendingAction` với phần tóm tắt **do server sinh từ dữ liệu thật**; chỉ `POST /ai/confirm { approve: true }` của chính người dùng mới thực thi. Mỗi phiên tối đa một `pendingAction`, hết hạn sau 5 phút, mỗi `actionId` chỉ dùng một lần. Đơn tạo qua kênh này có `source = AI_CHAT`.

---

## 3. Mẫu request / response

### 3.0 `MovieSummary` và `MovieDetail` (v1.4)
```json
// MovieSummary — phần tử của GET /movies
{ "id": "m1...", "title": "Nhà Bà Tư", "slug": "nha-ba-tu", "posterUrl": null, "durationMin": 102,
  "ageRating": "T13", "status": "NOW_SHOWING", "releaseDate": "2026-09-12",
  "genres": [{ "id": "g1...", "name": "Hài" }], "trailerUrl": null }

// MovieDetail — GET /movies/:slug = MovieSummary + các trường sau
{ "description": "...", "director": "...", "actors": "A, B", "language": "Tiếng Việt" }
```
- (v1.27) `trailerUrl` chuyển lên `MovieSummary` để thẻ phim phát trailer ngay ở danh sách; `MovieDetail` vẫn có trường này vì gồm cả `MovieSummary`.
- `GET /movies`: sắp xếp `releaseDate` mới → cũ; `q` tìm theo tên không phân biệt dấu/hoa thường; `status` ∈ `NOW_SHOWING | COMING_SOON | ENDED`.
- `releaseDate` dạng `YYYY-MM-DD`.

### 3.1 `POST /auth/login`
```json
// Request
{ "email": "an.nguyen@example.com", "password": "matkhau123" }

// 200
{
  "success": true,
  "data": {
    "user": { "id": "2b1e...", "email": "an.nguyen@example.com", "fullName": "Nguyễn Văn An", "phone": "0901234567", "role": "USER", "points": 120 },
    "accessToken": "eyJhbGciOi..."
  }
}
// + Set-Cookie: refreshToken=...; HttpOnly; Path=/api/v1/auth; SameSite=Lax
```

### 3.2 `GET /movies/:movieId/showtimes?date=2026-10-02&cityId=...`
```json
{
  "success": true,
  "data": {
    "date": "2026-10-02",
    "cinemas": [
      {
        "cinema": { "id": "c1...", "name": "Cinemind Cầu Giấy", "address": "..." },
        "groups": [
          {
            "format": "F2D", "audio": "SUBTITLE",
            "showtimes": [
              { "id": "s1...", "startTime": "2026-10-02T02:30:00.000Z", "isOpenForSale": true },
              { "id": "s2...", "startTime": "2026-10-02T12:45:00.000Z", "isOpenForSale": true }
            ]
          }
        ]
      }
    ]
  }
}
```

### 3.2b `GET /cinemas/:cinemaId/showtimes?date=2026-10-02`

Chỉ suất `OPEN` của rạp đang hoạt động trong ngày (giờ VN), xếp theo giờ. Rạp không tồn tại hoặc đã tắt → `404 NOT_FOUND`.

```json
{
  "date": "2026-10-02",
  "cinema": { "id": "…", "name": "Cinemind Cầu Giấy", "address": "…" },
  "movies": [
    {
      "movie": { "id": "…", "title": "…", "slug": "…", "ageRating": "T13", "posterUrl": "…", "durationMin": 120 },
      "groups": [
        { "format": "F2D", "audio": "SUBTITLE", "showtimes": [{ "id": "…", "startTime": "2026-10-02T11:30:00.000Z", "isOpenForSale": true }] }
      ]
    }
  ]
}
```

### 3.3 `GET /showtimes/:id/seats` ⭐
```json
{
  "success": true,
  "data": {
    "showtime": {
      "id": "s2...", "startTime": "2026-10-02T12:45:00.000Z", "format": "F2D", "audio": "SUBTITLE",
      "isOpenForSale": true,
      "movie": { "id": "m1...", "title": "Tên phim", "ageRating": "T16", "posterUrl": "..." },
      "cinema": { "id": "c1...", "name": "Cinemind Cầu Giấy" },
      "room": { "id": "r3...", "name": "Phòng 3" }
    },
    "rows": ["A", "B", "C", "D", "E", "F", "G", "H"],
    "seats": [
      { "id": "x1...", "row": "A", "number": 1, "label": "A1", "type": "STANDARD", "pairCode": null, "status": "AVAILABLE", "price": 90000 },
      { "id": "x7...", "row": "G", "number": 7, "label": "G7", "type": "VIP", "pairCode": null, "status": "HELD", "price": 105000 },
      { "id": "x9...", "row": "G", "number": 8, "label": "G8", "type": "VIP", "pairCode": null, "status": "SOLD", "price": 105000 },
      { "id": "h1...", "row": "H", "number": 1, "label": "H1", "type": "COUPLE", "pairCode": "H1-2", "status": "AVAILABLE", "price": 200000 },
      { "id": "h2...", "row": "H", "number": 2, "label": "H2", "type": "COUPLE", "pairCode": "H1-2", "status": "AVAILABLE", "price": 200000 }
    ]
  }
}
```
- `ShowtimeDetail` (`GET /showtimes/:id`) chính là khối `showtime` ở trên (v1.5).
- `isOpenForSale` = suất `OPEN` **và** còn > 15 phút trước giờ chiếu (BR-04).
- `status`: `AVAILABLE` | `HELD` | `SOLD` | `UNAVAILABLE` (ghế hỏng). Lượt giữ quá hạn trả về `AVAILABLE`.
- Ghế đôi: `price` trên **mỗi** ghế của cặp là giá **cả cặp** (để hiển thị); khi giữ ghế, client gửi **cả hai** `seatId`. Trong `Order.seats`, mỗi ghế đôi có `price` = **một nửa** giá cặp, nên tổng luôn đúng.

### 3.4 `POST /orders` ⭐
```json
// Request
{ "showtimeId": "s2...", "seatIds": ["x5...", "x6..."] }

// 201
{
  "success": true,
  "data": {
    "id": "o1...",
    "code": "K7Q2M9XA",
    "status": "PENDING",
    "expiresAt": "2026-10-02T09:10:00.000Z",
    "showtime": { "id": "s2...", "startTime": "2026-10-02T12:45:00.000Z", "format": "F2D", "audio": "SUBTITLE",
                  "movie": { "title": "Tên phim", "ageRating": "T16", "posterUrl": "..." },
                  "cinema": { "name": "Cinemind Cầu Giấy" }, "room": { "name": "Phòng 3" } },
    "seats": [
      { "seatId": "x5...", "label": "G5", "type": "VIP", "price": 105000 },
      { "seatId": "x6...", "label": "G6", "type": "VIP", "price": 105000 }
    ],
    "combos": [],
    "promotion": null,
    "seatTotal": 210000,
    "comboTotal": 0,
    "discount": 0,
    "total": 210000,
    "paidAt": null,
    "checkedInAt": null
  }
}

// 409 — ghế vừa bị lấy
{
  "success": false,
  "error": {
    "code": "SEAT_UNAVAILABLE",
    "message": "Ghế G6 vừa có người chọn, vui lòng chọn ghế khác.",
    "details": { "seatIds": ["x6..."], "seatLabels": ["G6"] }
  }
}
```
> **Quy tắc combo / khuyến mãi (v1.8):** server tự tính mọi khoản tiền; giá combo chốt vào đơn lúc chọn. Mã khuyến mãi không phân biệt hoa/thường, áp trên tổng vé + combo. Nếu sau khi đổi combo mà mã không còn đủ điều kiện (vd dưới mức tối thiểu) thì **mã tự bị gỡ** (response có `promotion: null`). Đổi combo/mã **sau khi đã tạo link thanh toán** làm link cũ lệch số tiền: IPN của link đó không ghi `PAID` mà chuyển đơn `REFUND_PENDING` (client nên tạo giao dịch mới).

> Cấu trúc `Order` này dùng chung cho mọi endpoint trả về đơn hàng. Sau `PUT /combos` hoặc `POST /promotion`, `combos` có dạng `[{ comboId, name, quantity, unitPrice, subtotal }]` và `promotion` có dạng `{ code, name, discount }`.

### 3.5 `POST /orders/:id/payments`
```json
// 201
{
  "success": true,
  "data": {
    "paymentId": "p1...",
    "txnRef": "K7Q2M9XA-1",
    "paymentUrl": "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_Amount=...",
    "expiresAt": "2026-10-02T09:10:00.000Z"
  }
}
```
Client chuyển hướng: `window.location.href = paymentUrl`.

### 3.6 `GET /payments/vnpay/ipn` (VNPay gọi)
Response **theo định dạng VNPay**, không theo mục 1.1:

| Tình huống | Response |
|---|---|
| Xử lý xong (thành công hoặc ghi nhận thất bại) | `{ "RspCode": "00", "Message": "Confirm Success" }` |
| Không tìm thấy giao dịch | `{ "RspCode": "01", "Message": "Order not found" }` |
| Đã xác nhận trước đó (IPN lặp) | `{ "RspCode": "02", "Message": "Order already confirmed" }` |
| Sai số tiền | `{ "RspCode": "04", "Message": "Invalid amount" }` |
| Sai chữ ký | `{ "RspCode": "97", "Message": "Invalid signature" }` |

> Đã đối chiếu tài liệu VNPay v2.1.0 (v1.6): chữ ký HMAC-SHA512 trên các tham số `vnp_*` sắp theo tên, `vnp_Amount` = VND × 100; thanh toán chỉ thành công khi **cả** `vnp_ResponseCode` và `vnp_TransactionStatus` đều là `00`. `RspCode` 00 và 02 làm VNPay ngừng gọi lại; 01/04/97/99 thì VNPay gọi lại tối đa 10 lần, cách 5 phút. `txnRef` có dạng `<mã đơn>-<lần thứ n>`.

### 3.7 `GET /me/orders/:code`
Trả `Order` (như 3.4) với `status: "PAID"`, `paidAt`, và thêm:
```json
{ "qrContent": "CINEMIND:K7Q2M9XA" }
```
- `qrContent` chỉ có khi đơn `PAID`; các trạng thái khác trả `null` (v1.7). Mã đơn không phải của mình → `404 NOT_FOUND` (không lộ sự tồn tại của mã). Mã không phân biệt hoa/thường.

**`OrderSummary`** (phần tử của `GET /me/orders`, v1.7) — gọn hơn `Order`:
```json
{ "id": "o1...", "code": "K7Q2M9XA", "status": "PAID", "total": 210000, "createdAt": "...", "paidAt": "...", "checkedInAt": null,
  "seatLabels": ["G5", "G6"],
  "showtime": { "id": "s2...", "startTime": "...", "format": "F2D", "audio": "SUBTITLE",
                "movie": { "title": "...", "ageRating": "T16", "posterUrl": null }, "cinema": { "name": "..." }, "room": { "name": "Phòng 3" } } }
```
`GET /me/orders?status=PAID&page=1&pageSize=20`: `status` ∈ các trạng thái đơn (mặc định `PAID`), sắp theo `createdAt` mới → cũ.

Frontend tự vẽ QR từ `qrContent` (thư viện QR phía client); nhân viên quét được chuỗi → lấy phần mã sau dấu `:`.

### 3.8 `POST /staff/tickets/:code/check-in`
```json
// 200
{ "success": true, "data": { "code": "K7Q2M9XA", "checkedInAt": "2026-10-02T12:32:10.000Z", "seats": ["G5", "G6"], "...": "các trường Order khác" } }

// 409
{ "success": false, "error": { "code": "TICKET_ALREADY_USED", "message": "Vé đã được sử dụng lúc 19:32.", "details": { "checkedInAt": "2026-10-02T12:32:10.000Z" } } }
```

**`GET /staff/tickets/:code`** (v1.9) trả `{ order, canCheckIn, reason? }`. Khi `canCheckIn = false`, `reason` ∈ `NOT_PAID` | `ALREADY_USED` | `TOO_EARLY` | `TOO_LATE` | `SHOWTIME_CANCELLED`. Khung giờ hợp lệ (BR-34): từ 30 phút trước đến 30 phút sau giờ bắt đầu suất (gồm cả hai đầu mút).

**Tham số `:code`** chấp nhận cả mã trần (`K7Q2M9XA`) lẫn nội dung QR (`CINEMIND:K7Q2M9XA`), không phân biệt hoa/thường, để máy quét dán thẳng vào được.

**Lỗi của `POST .../check-in`:** `TICKET_NOT_PAID` (422) · `TICKET_ALREADY_USED` (409, `details.checkedInAt`) · `CHECKIN_NOT_ALLOWED` (422, `details.reason` ∈ `TOO_EARLY` | `TOO_LATE` | `SHOWTIME_CANCELLED`). Hai nhân viên quét cùng một vé cùng lúc: đúng một người thành công.

### 3.9 `POST /ai/chat` và `POST /ai/confirm` — `reply`

```json
{
  "text": "Mình chuẩn bị giữ ghế G7, G8 cho suất 19:45. Bạn xác nhận nhé?",
  "pendingAction": {
    "actionId": "…uuid…",
    "tool": "hold_seats",
    "summary": "Giữ ghế G7, G8 (VIP) — Vùng Tối, Cinemind Cầu Giấy, Phòng 2, 19:45 T6 30/10/2026. Tổng: 210.000đ. Ghế được giữ 10 phút.",
    "expiresAt": "2026-10-30T12:35:00.000Z"
  }
}
```

Các trường tùy lúc (đều do **server** điền từ dữ liệu thật, không phải do LLM viết): `order` (cấu trúc `Order` chung, mẫu 3.4) khi đã có đơn, `paymentUrl` khi đã tạo link thanh toán. Luôn có `text`.

---

## 4. Hướng dẫn làm song song

| Việc | Người A (Backend) | Người B (Frontend) |
|---|---|---|
| Ngày 1 | Dựng khung server, middleware response / lỗi theo mục 1.1–1.2 | Dựng khung client, Axios instance + interceptor theo mục 1.3 |
| Dữ liệu giả | — | Dùng **MSW (Mock Service Worker)** — thư viện chặn request trong trình duyệt và trả JSON đúng mẫu mục 3. Khi backend xong endpoint nào, tắt mock endpoint đó |
| Thứ tự endpoint | Auth → Danh mục → **Sơ đồ ghế → Giữ ghế → Thanh toán** → Vé của tôi → Staff → Admin | Cùng thứ tự để ghép sớm luồng cốt lõi |
| IPN khi chạy local | VNPay không gọi được `localhost` → dùng đường hầm (ngrok / cloudflared) **hoặc** `/dev/payments/:txnRef/simulate` | Trang P07 không cần biết sự khác biệt |
| Đổi hợp đồng | Báo người kia → sửa file này → ghi vào mục 6 | Như bên trái |

## 5. Kiến trúc và cấu trúc thư mục

### 5.1 Monorepo

```
DoAn_2026/
├── code/            # Toàn bộ mã nguồn
│   ├── client/      # React (Người B làm chủ)
│   └── server/      # Express + Prisma (Người A làm chủ)
├── docs/            # Tài liệu thiết kế — sửa khi cả hai đồng ý
├── CLAUDE.md        # (Giai đoạn 6)
├── README.md        # Cách cài đặt, chạy, tài khoản demo
└── .gitignore       # node_modules, .env, dist
```
Mỗi thư mục `client/`, `server/` có `package.json` riêng, chạy độc lập.
> Từ v1.2: mọi đường dẫn `client/…`, `server/…` trong các tài liệu `docs/` và `CLAUDE.md` được hiểu là nằm **trong `code/`** (ví dụ `code/server/src/app.js`).

### 5.2 Server — các lớp và trách nhiệm

```mermaid
flowchart LR
    R[routes<br/>URL → middleware → controller] --> C[controllers<br/>đọc req, gọi 1 service, trả res]
    C --> S[services<br/>nghiệp vụ, transaction, điều phối]
    S --> E[entities<br/>dữ liệu + đọc / ghi bảng của chính nó]
    E --> P[(Prisma / PostgreSQL)]
    S --> L[lib<br/>vnpay, jwt, password, code]
    J[jobs<br/>dọn đơn hết hạn] --> S
    AI[ai/ — Giai đoạn sau<br/>AI Agent gọi service như tool] -.-> S
```

| Lớp | Được làm | **Không** được làm |
|---|---|---|
| `routes/` | Khai báo method + path, gắn middleware (`requireAuth`, `requireRole`, `validate`) | Viết logic |
| `controllers/` | Lấy `req.params / body / query / user`, gọi **một** hàm service, trả `res` theo định dạng chuẩn | Import Prisma; tính toán nghiệp vụ |
| `services/` | Logic nghiệp vụ, mở transaction (qua `runInTransaction` của `config/prisma.js`), kiểm tra luật BR, **điều phối** các lớp thực thể và các service khác, dịch lỗi CSDL (vd `P2002`) sang `AppError`; **đọc / ghi dữ liệu bằng cách gọi hàm truy vấn của lớp thực thể** (v1.34); nhận **tham số thuần** (`userId`, `showtimeId`…), trả **object thuần**, lỗi thì `throw new AppError(code)` | Đụng tới `req`, `res`, cookie, header; tự viết truy vấn Prisma cho bảng đã chuyển sang lớp thực thể; gọi hàm truy vấn của thực thể **khác** (phải gọi service phụ trách thực thể đó) |
| `entities/` (lớp thực thể, v1.32; v1.34 thêm đọc / ghi) | **Dữ liệu** (các cột của bảng) + **hàm nghiệp vụ** tính trên chính dữ liệu đó (`showtime.isOpenForSale(now)`, `seat.getLabel()`…) + **hàm đọc / ghi bảng của chính nó** dạng `static async` (`Seat.findSeatsInRoom(...)`, `Order.insertOrder(...)`; v1.34). Hàm khởi tạo nhận một object; hàm đọc trả về **đối tượng thực thể** do chính lớp tạo | Truy vấn bảng của **thực thể khác**; import service / controller / `ai/`; mở transaction (việc của service). Được `throw new AppError(...)` khi luật nghiệp vụ bị vi phạm |
| `lib/` | Tiện ích kỹ thuật không chứa luật nghiệp vụ | Truy cập DB |

**Quy ước truy vấn trong lớp thực thể (v1.34 — theo nhận xét GVHD về biểu đồ tuần tự: "tất cả những hàm nơi khác gọi đến thì lớp này phải thực hiện hàm nào đó chứ"; lớp thực thể tự đọc / ghi dữ liệu của mình, giống ví dụ `Room.checkDuplicateRoom()` / `Room.addRoom()` trong bài giảng):**
- Lịch sử: v1.23 thêm tầng `dao/`; v1.26 bỏ `dao/`, dồn truy vấn vào service (`@internal`); **v1.34 chuyển hàm truy vấn từ service sang lớp thực thể của bảng đó** (Active Record). Không thêm lại tầng DAO / repository.
- Hàm truy vấn là **hàm `static async`** của lớp thực thể, mỗi hàm **một thao tác** đọc / ghi, tên theo động từ như cũ (`get*` đọc theo khóa, có thể trả `null`; `find*` tìm theo điều kiện; `list*` nhiều dòng; `insert*`; `mark*` / `set*` cập nhật; `delete*`; `count*`), có JSDoc `@returns`. Hàm đọc trả về **đối tượng thực thể** (`rows.map((r) => new Seat(r))`), service không tự `new Xxx(row)` cho kết quả này.
- **Tham số cuối của mọi hàm truy vấn là `db = prisma`**: truyền `tx` khi chạy trong transaction, nên mọi bước của một nghiệp vụ nhiều bước (giữ ghế, xác nhận IPN, tạo suất) dùng **cùng một `tx`**. Ngoại lệ duy nhất: `Room.lockRoom(tx, roomId)` (khóa tư vấn theo phòng) vì `tx` là bắt buộc. Khóa tư vấn theo tài khoản `Order.lockUserOrders(userId, tx)` giữ nguyên khóa số.
- **Lớp thực thể chỉ truy vấn bảng của chính nó** (`Order` chỉ `order`, `Ticket` chỉ `ticket`…; `include` quan hệ để nạp dữ liệu thành phần thì được). Cần dữ liệu bảng khác → service gọi service / thực thể tương ứng. Thực thể được import `prisma` từ `config/prisma.js`, được import thực thể khác để dựng quan hệ lồng; **không** import service / controller / `ai/`.
- **Service giữ**: luồng nghiệp vụ, mở transaction (`runInTransaction`, `withRoomLock`), gọi service khác, dịch lỗi CSDL, kiểm tra quyền. Hàm public của service (vd `userService.addPoints`) vẫn giữ để service khác gọi; thân hàm chỉ còn gọi sang thực thể. Service không gọi `prisma.<bảng>` / `tx.<bảng>` / `$queryRaw` cho bảng đã chuyển.
- Chỉ **service** (và thực thể) được gọi hàm truy vấn của lớp thực thể; `controllers/`, `routes/`, `middlewares/`, `ai/` không gọi.
- Cập nhật có điều kiện (`updateMany` + kiểm `count`: soát vé, giành giao dịch IPN, hủy đơn) trả về `count`; phần nghiệp vụ (service) quyết định nghĩa của `count = 0`. **Giữ nguyên thân hàm khi chuyển** — các cơ chế chống tranh chấp (UNIQUE `Ticket(showtimeId, occupiedSeatId)`, UPDATE có điều kiện, khóa tư vấn) không đổi.
- Lỗi của CSDL (vd `P2002` khi vi phạm UNIQUE) **đi xuyên qua hàm truy vấn** và được hàm nghiệp vụ của service bắt để dịch sang `AppError`.
- Transaction: `runInTransaction(work, options)` nằm ở `config/prisma.js`; không ai gọi `prisma.$transaction` trực tiếp.
- **Đã chuyển hết (v1.35):** không service nào còn gọi `prisma.<bảng>` / `tx.<bảng>` / `$queryRaw` / `$executeRaw`; mọi truy vấn nằm trong lớp thực thể (test kiến trúc kiểm toàn bộ `src/` ngoài `entities/`). Các service `admin*`, `report`, `audit`, `catalog` gọi hàm của lớp thực thể; khi cần bảng thuộc miền khác thì gọi hàm public của service đó (vd `adminPromotion` đếm đơn qua `order.service.countOrdersOfPromotion`). Hàm đọc có `select` riêng cho trang quản trị trả dữ liệu thô (không dựng thực thể) khi thực thể có `toJSON` làm mất trường (vd `User`).

**Quy tắc trách nhiệm của service (v1.24 — theo nhận xét GVHD 18/11: "lớp showtime gọi nhiều hàm không liên quan showtime"):**
- Mỗi service **phụ trách một thực thể** (kèm thành phần hợp thành nếu có) và **tên service = tên thực thể**. Service **chỉ dùng hàm truy vấn của lớp thực thể mình phụ trách** (cột "Bảng (model) được truy vấn" bên dưới là các bảng của những thực thể đó).
- Cần dữ liệu / thao tác trên thực thể khác → **gọi service phụ trách thực thể đó**. Hàm service được gọi bên trong transaction của service khác nhận thêm tham số cuối `db` (truyền `tx`).
- Bảng phân công:

| Service | Bảng (model) được truy vấn | Gọi service khác |
|---|---|---|
| `showtime.service` | `Showtime` | `movie`, `room`, `pricing`, `ticket`, `seat`, `catalog` |
| `seat.service` | `Seat` — sơ đồ ghế, kiểm tra ghế khi giữ, gợi ý ghế, xem trước giữ ghế | `showtime`, `ticket`, `pricing` |
| `ticket.service` | `Ticket` — trạng thái ghế theo suất, giữ / nhả / bán vé | — |
| `order.service` | `Order`, `OrderCombo` — giữ ghế, hủy, chọn combo, mã, **soát vé**. `OrderCombo` là thành phần hợp thành của `Order` (Cascade) nên ở lại đây | `showtime`, `seat`, `ticket`, `pricing`, `promotion`, `user`, `combo` |
| `combo.service` | `Combo` (danh mục) — `getActiveCombos(comboIds)` lấy giá combo đang bán | — |
| `payment.service` | `Payment` | `order` |
| `pricing.service` | `PriceRule`, `SeatTypeSurcharge` | — |
| `auth.service` | `RefreshToken` — thành phần của phiên đăng nhập | `user`, `emailCode` |
| `emailCode.service` | `EmailCode` — cấp và kiểm mã 6 số | — |
| `user.service` | `User` | — |
| `promotion.service` | `Promotion` — luật dùng mã nhận **số lượt đã dùng** do `order.service` đếm (không tự đọc bảng `Order`) | — |
| `movie.service` | `Movie` | — |
| `room.service` | `Room` — thêm / sửa / xóa phòng (v1.29) | `catalog` (rạp), `seat`, `showtime` |
| `chat.service` | `ChatSession`, `ChatMessage` (thành phần hợp thành của phiên) | `order` (qua `ai/tools.js`: `showtime`, `seat`, `order`, `payment`) |
| `catalog.service` | `Cinema`, `City`, danh mục phim / thể loại / combo / banner cho khách (đọc) | — |
| `adminCatalog.service`, `adminBanner.service`, `adminCinema.service`, `adminMovie.service`, `adminPricing.service`, `adminPromotion.service`, `adminOrder.service`, `adminUser.service`, `report.service`, `audit.service` | Quản trị: `Genre`, `Combo`, `Banner`, `Cinema`, `Movie`, `PriceRule` / `SeatTypeSurcharge`, `Promotion`, `Order`, `User`, `AuditLog`; báo cáo doanh thu | `order`, `showtime`, `ticket`, `auth`, `catalog` |

> Vì service không phụ thuộc HTTP, AI Agent gọi thẳng `orderService.holdSeats({ userId, showtimeId, seatIds })` y như controller (NFR-18).

**Ví dụ luồng `POST /orders`:**
`order.routes.js` → `requireAuth` → `validate(createOrderSchema)` → `orderController.create` → `orderService.holdSeats({ userId, showtimeId, seatIds })` → trả `Order` → controller trả `201`.

### 5.3 Server — cây thư mục

```
server/
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   ├── seed.js
│   └── seed-data/            # movies.json, cinemas.json, ...
├── src/
│   ├── server.js             # khởi động: listen + bật jobs
│   ├── app.js                # tạo Express app: cors, cookie, json, routes, errorHandler
│   ├── config/
│   │   ├── env.js            # đọc + kiểm tra biến môi trường
│   │   └── prisma.js         # một PrismaClient dùng chung + runInTransaction (v1.26)
│   ├── routes/
│   │   ├── index.js          # gắn tất cả router vào /api/v1
│   │   ├── auth.routes.js    catalog.routes.js   showtime.routes.js
│   │   ├── order.routes.js   payment.routes.js   me.routes.js
│   │   ├── staff.routes.js   dev.routes.js
│   │   └── admin/            # movie, showtime, pricing, order, combo, promotion, user, report...
│   ├── controllers/          # cùng tên với routes: *.controller.js (+ admin/)
│   ├── services/
│   │   ├── auth.service.js
│   │   ├── catalog.service.js      # phim, thể loại, rạp, combo
│   │   ├── showtime.service.js     # lịch chiếu, tạo / sửa / hủy suất (chặn trùng giờ)
│   │   ├── seat.service.js         # (v1.24) sơ đồ ghế, kiểm tra ghế khi giữ, gợi ý ghế
│   │   ├── ticket.service.js   ⭐  # (v1.24) vé: trạng thái ghế theo suất, giữ / nhả / bán vé
│   │   ├── pricing.service.js      # BR-11 → BR-13
│   │   ├── order.service.js    ⭐  # (v1.24, đổi tên từ booking.service) holdSeats, cancelOrder, setCombos, getOrder, soát vé
│   │   ├── promotion.service.js    # validate + áp mã
│   │   ├── payment.service.js  ⭐  # createPayment, confirmPayment (IPN)
│   │   ├── movie.service.js  room.service.js   # (v1.24) đọc phim / phòng cho tạo suất
│   │   ├── combo.service.js        # (v1.25) danh mục combo (giá combo đang bán)
│   │   ├── user.service.js
│   │   └── report.service.js
│   ├── validators/           # schema kiểm tra body/query: auth.schema.js, order.schema.js, ...
│   ├── middlewares/          # auth.js, validate.js, errorHandler.js, rateLimit.js
│   ├── jobs/
│   │   └── expireOrders.job.js
│   ├── lib/                  # vnpay.js, jwt.js, password.js, code.js, time.js
│   └── utils/                # AppError.js, errorCodes.js, response.js
├── tests/                    # booking.concurrency.test.js, payment.ipn.test.js, ...
├── .env.example
└── package.json
```

**Biến môi trường (`.env.example`):** `PORT`, `NODE_ENV`, `DATABASE_URL`, `CLIENT_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `VNP_TMN_CODE`, `VNP_HASH_SECRET`, `VNP_URL`, `VNP_RETURN_URL`.

### 5.4 Client — cây thư mục

```
client/
├── src/
│   ├── main.jsx                  # bật MSW khi VITE_ENABLE_MOCK=true
│   ├── App.jsx
│   ├── routes/
│   │   ├── router.jsx            # khai báo toàn bộ route (05-ui-pages.md)
│   │   ├── RequireAuth.jsx
│   │   └── RequireRole.jsx
│   ├── api/
│   │   ├── axios.js              # instance + interceptor refresh token
│   │   ├── auth.api.js  catalog.api.js  booking.api.js  me.api.js  staff.api.js
│   │   └── admin/                # *.api.js
│   ├── hooks/                    # TanStack Query: useMovies, useShowtimes, useSeatMap, useOrder, ...
│   ├── mocks/                    # MSW
│   │   ├── browser.js
│   │   ├── handlers/             # mỗi nhóm endpoint một file
│   │   └── data/                 # JSON đúng mẫu mục 3
│   ├── context/
│   │   └── AuthContext.jsx       # user + accessToken (trong bộ nhớ)
│   ├── pages/
│   │   ├── home/  movies/  cinemas/  auth/  account/
│   │   ├── booking/              # SeatSelectionPage ⭐, CheckoutPage ⭐, PaymentResultPage
│   │   ├── staff/                # CheckInPage
│   │   └── admin/                # MoviesPage, ShowtimesPage, ...
│   ├── components/
│   │   ├── ui/                   # Button, Modal, Spinner, Toast, EmptyState, ErrorState
│   │   ├── layout/               # Header, Footer, AdminLayout
│   │   ├── movie/                # MovieCard, AgeBadge, ShowtimePicker
│   │   ├── booking/              # SeatMap ⭐, SeatLegend, Countdown, OrderSummary, ComboPicker
│   │   └── admin/                # DataTable, FormModal (khuôn dùng chung)
│   ├── constants/                # enums.js (giống server), queryKeys.js
│   └── utils/                    # format.js (tiền, giờ VN), errorMessages.js (code → câu hiển thị)
├── .env.example                  # VITE_API_URL, VITE_ENABLE_MOCK
└── package.json
```

| Quy tắc client | Lý do |
|---|---|
| `pages` không gọi Axios trực tiếp: `page → hook → api` | Đổi API chỉ sửa một chỗ; dễ thay mock |
| `SeatMap`, `OrderSummary` là component "thuần": nhận props, phát sự kiện | Dễ test, dễ tái dùng (cả cho giao diện chat AI sau này) |
| Mọi lỗi hiển thị qua `errorMessages.js` theo `error.code` | Thống nhất câu chữ |

### 5.5 Thư viện phụ đề xuất (cần nhóm duyệt — ngoài stack đã chốt)

| Phía | Thư viện | Dùng cho |
|---|---|---|
| Server | `bcrypt`, `jsonwebtoken`, `cookie-parser`, `cors` | Băm mật khẩu, JWT, cookie |
| Server | `zod` | Kiểm tra dữ liệu đầu vào (`validators/`) |
| Server | `node-cron` | Tác vụ dọn đơn mỗi phút |
| Server | `express-rate-limit` | Giới hạn đăng nhập sai |
| Server | `vitest` + `supertest` | Test API, test giữ ghế đồng thời |
| Client | `msw` | Dữ liệu giả theo hợp đồng |
| Client | `react-hook-form` + `zod` | Form đăng ký, form admin |
| Client | `qrcode.react` | Vẽ QR vé |
| Client | `dayjs` | Định dạng giờ Việt Nam |

### 5.6 Chia việc để không sửa trùng file

| Vùng | Chủ sở hữu | Người kia muốn sửa |
|---|---|---|
| `server/**` | Người A | Mở issue / nhắn, không tự sửa |
| `client/**` | Người B | Như trên |
| `docs/04-api-contract.md` | Chung | Đề xuất → thống nhất → sửa → ghi mục 6 |
| `docs/` khác, `README.md` | Chung | Sửa trong nhánh riêng, người kia review |

Bên trong mỗi phía, chia **theo nhóm chức năng** (mỗi nhóm một file routes / controller / service / page) → hai nhánh tính năng hiếm khi đụng cùng file.

## 6. Lịch sử thay đổi hợp đồng

| Ngày | Phiên bản | Thay đổi | Người đề xuất |
|---|---|---|---|
| 02/10/2026 | 1.0 | Bản đầu tiên | — |
| 02/10/2026 | 1.1 | Làm rõ giá ghế đôi trong sơ đồ ghế và trong đơn | Rà soát Giai đoạn 6 |
| 01/10/2026 | 1.2 | Mục 5.1: gom `client/`, `server/` vào thư mục `code/` (không đổi API) | Người A |
| 01/10/2026 | 1.3 | Mục 1.3: refresh token xoay vòng (rotation); response không đổi | Người A |
| 01/10/2026 | 1.4 | Mục 3.0: định nghĩa MovieSummary / MovieDetail (bổ sung, không đổi endpoint) | Người A |
| 01/10/2026 | 1.5 | Mục 3.3: định nghĩa ShowtimeDetail, isOpenForSale (bổ sung) | Người A |
| 01/10/2026 | 1.6 | Mục 3.6: ghi rõ điều kiện thành công, ý nghĩa RspCode, dạng txnRef sau khi đối chiếu VNPay v2.1.0 (không đổi endpoint) | Người A |
| 01/10/2026 | 1.7 | Mục 3.7: định nghĩa OrderSummary, qrContent chỉ khi PAID, quy ước 404 (bổ sung) | Người A |
| 01/10/2026 | 1.8 | Mục 3.4: quy tắc combo/khuyến mãi (tự gỡ mã, lệch tiền sau khi tạo link) — bổ sung | Người A |
| 01/10/2026 | 1.9 | Mục 3.8: định nghĩa reason của tra cứu vé, mã lỗi check-in, :code nhận cả nội dung QR — bổ sung | Người A |
| 01/10/2026 | 1.10 | Mục 2.7: định nghĩa trả về, luật trùng giờ và "đã bán vé" của suất chiếu admin — bổ sung | Người A |
| 01/10/2026 | 1.11 | Mục 2.7: định nghĩa trả về của đơn hàng admin và quy tắc hoàn tiền — bổ sung | Người A |
| 01/10/2026 | 1.12 | Mục 2.7: định nghĩa chi tiết báo cáo doanh thu (mặc định, giới hạn, cách tính) — bổ sung | Người A |
| 01/10/2026 | 1.13 | Mục 2.4: quy tắc hồ sơ và đổi mật khẩu (mã lỗi, thu hồi refresh token) — bổ sung | Người A |
| 01/10/2026 | 1.14 | Mục 2.7: quy tắc quản lý phim (slug, URL, ràng buộc với lịch chiếu) — bổ sung | Người A |
| 01/10/2026 | 1.15 | Mục 2.7: quản lý tài khoản; vai trò đọc lại từ DB trên /admin và /staff — bổ sung | Người A |
| 01/10/2026 | 1.16 | Mục 2.7: quy tắc thể loại, combo, khuyến mãi (xóa, ràng buộc, trường) — bổ sung | Người A |
| 01/10/2026 | 1.17 | Mục 2.7: quy tắc bảng giá (đủ ô, phạm vi ảnh hưởng) và banner (URL an toàn) — bổ sung | Người A |
| 02/10/2026 | 1.18 | Mục 1.2, 2.5: giới hạn tốc độ, 413, header bảo mật, cổng giả lập cần ENABLE_DEV_ROUTES; sửa dòng lịch sử 1.9 bị lặp (rà soát bảo mật) | Người A |
| 02/10/2026 | 1.19 | Mục 2.7: định nghĩa GET /admin/cinemas và GET /admin/rooms/:id/seats (chỉ đọc) — bổ sung | Người A |
| 02/10/2026 | 1.20 | Mục 2.2, 2.7, 3.2b: GET /cinemas/:id/showtimes; POST/PUT /admin/cinemas (quy tắc tắt rạp) — bổ sung | Người A |
| 02/10/2026 | 1.21 | Mục 2.7: nhật ký thao tác quản trị `GET /admin/audit-logs` (FR-39; bảng `AuditLog`, docs/03) — bổ sung | Người A |
| 29/10/2026 | 1.22 | Mục 1.2, 2.8, 3.9: kênh trợ lý AI (`/ai/chat`, `/ai/confirm`, `/ai/sessions/:id`), mã lỗi `AI_UNAVAILABLE` (503), xác nhận do server cưỡng chế (docs/07 v2.0) — bổ sung | Người A |
| 14/11/2026 | 1.23 | Mục 5.2, 5.3: thêm tầng `dao/` (services → dao → Prisma); DAO chỉ truy vấn, tham số cuối `db = prisma`; thực thể không chứa hàm truy vấn (theo nhận xét của giảng viên về biểu đồ lớp / tuần tự). **Không đổi API** — bổ sung kiến trúc | Người A |
| 21/11/2026 | 1.24 | Mục 5.2, 5.3: quy tắc trách nhiệm service (mỗi service một thực thể); `booking.service` → `order.service` (nhận cả soát vé), thêm `seat.service`, `movie.service`, `room.service`, `ticket.service` phụ trách vé; `seatLock.dao` → `ticket.dao` (docs/03 v1.3: bỏ `SeatLock`, vé là lớp trung gian Suất chiếu – Ghế). **Không đổi endpoint, request, response** | Theo nhận xét GVHD 18/11 |
| 21/11/2026 | 1.25 | Mục 5.2, 5.3: thêm `combo.service` (chỉ phụ trách `Combo`, import `combo.dao`); `order.service` giữ Order + OrderCombo + soát vé, gọi `combo.service` để lấy giá combo (một chiều `order → combo`, không vòng). Sửa lỗi ở bảng v1.24: `combo.dao` không thuộc `order.service`. **Không đổi endpoint** | Theo trả lời của bên báo cáo (TraLoi_TachService_Tuan8) |
| 23/11/2026 | 1.26 | Mục 5.2, 5.3: **bỏ tầng `dao/`** — hàm truy vấn chuyển vào service cùng thực thể (`@internal`, tham số cuối `db = prisma`); `runInTransaction` ở `config/prisma.js`, `lockRoom` ở `showtime.service`; bảng phân công đổi cột "DAO được import" thành "Bảng được truy vấn"; `promotion.service` không tự đọc bảng `Order`. **Không đổi endpoint, request, response** | Theo nhận xét GVHD tuần 9 (Hình 3.11) |
| 26/11/2026 | 1.27 | Mục 3.0: thêm `trailerUrl` vào `MovieSummary` (thẻ phim ở trang chủ / danh sách có nút phát trailer). Chỉ thêm trường, không phá client cũ | Người A + B |
| 26/11/2026 | 1.28 | Mục 2.7: thêm `POST /admin/showtimes/bulk` (tạo suất hàng loạt, có xem trước, FR-31b); `GET /admin/showtimes` thêm `bookedSeats` (FR-31a). Chỉ thêm, không phá client cũ | Người A + B |
| 27/11/2026 | 1.29 | Mục 2.7, 5.2: quản lý phòng chiếu (`POST /admin/cinemas/:id/rooms`, `PUT` / `DELETE /admin/rooms/:id`, FR-32a); phòng ngưng hoặc rạp tắt thì suất đóng bán. Chỉ thêm endpoint, không phá client cũ | Người A + B |
| 27/11/2026 | 1.30 | Mục 2.7: `GET /admin/orders/:id` thêm `createdAt` (trang chi tiết đơn cần hiển thị; thiếu trường này làm trang quản trị lỗi). Chỉ thêm trường | Người A + B |
| 27/11/2026 | 1.31 | Mục 1.2, 2.1, 5.2: xác minh email và quên mật khẩu (4 endpoint `/auth/...`, mã `EMAIL_NOT_VERIFIED`, `CODE_INVALID`, `user.emailVerified`, `emailCode.service`). `POST /orders` thêm lỗi `EMAIL_NOT_VERIFIED` | Người A + B |
| 11/12/2026 | 1.32 | Mục 5.2: thêm thư mục `server/src/entities/` — lớp thực thể (Showtime, Movie, Room, Seat, Ticket, SeatTypeSurcharge, PriceRule… làm theo đợt) có hàm nghiệp vụ thuần; service tạo đối tượng thực thể ngay trong hàm truy vấn của mình và gọi hàm của thực thể thay cho hàm tính toán cũ (theo nhận xét GVHD về biểu đồ tuần tự: "lớp này phải thực hiện hàm nào đó"). Không đổi endpoint, request, response, mã lỗi | Theo YeuCau_Code_LopThucThe |
| 14/12/2026 | 1.33 | Mục 2.7: `phone` của rạp nhận 10 hoặc 11 chữ số (trước chỉ 10, khiến không lưu được rạp có số máy bàn). Chỉ nới quy tắc, không phá client cũ | Người A + B |
| 16/12/2026 | 1.34 | Mục 5.2: **chuyển hàm đọc / ghi bảng từ service sang lớp thực thể** (`static async`, tham số cuối `db = prisma`, giữ nguyên thân hàm và các cơ chế chống tranh chấp); service giữ nghiệp vụ, transaction, điều phối, dịch lỗi; thực thể được import Prisma, chỉ truy vấn bảng của mình. Làm theo từng thực thể. Theo nhận xét GVHD về biểu đồ tuần tự ("lớp này phải thực hiện hàm nào đó"). **Không đổi endpoint, request, response, mã lỗi** | Người A |
| 18/12/2026 | 1.35 | Mục 5.2: **hoàn tất chuyển truy vấn sang lớp thực thể** — thêm 6 lớp `Combo`, `Genre`, `City`, `Cinema`, `Banner`, `AuditLog`; chuyển nốt truy vấn của `admin*`, `report`, `audit`, `catalog`, `combo`; `Movie` đọc / ghi cả bảng nối `MovieGenre`. Không service nào còn gọi Prisma trực tiếp. **Không đổi endpoint, request, response, mã lỗi** | Người A |
