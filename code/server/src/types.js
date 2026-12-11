// =============================================================================================
// KIỂU DỮ LIỆU CÓ TÊN (JSDoc @typedef) — CHỈ LÀ CHÚ THÍCH, KHÔNG CHỨA LOGIC, không có mã chạy.
// Mục đích: mỗi hàm service trả về một kiểu có tên (thay vì "object" chung chung) để tài liệu / biểu đồ lớp / biểu đồ tuần tự
// ghi đúng kiểu trả về. Đặt tên khớp với hợp đồng API (docs/04 mục 3) và mô hình Prisma (docs/03).
// Cách dùng trong service: `@returns {Promise<SeatMap>}` — tên kiểu ghi để ĐỌC / làm tài liệu. Lưu ý: vì file này có `export {}`
// nên trình soạn thảo chỉ tự nhận kiểu khi viết đầy đủ `import('../types.js').SeatMap`; chưa bật kiểm tra kiểu (không có jsconfig).
// =============================================================================================

export {};

// ---------------------------------------------------------------------------------------------
// 1. Bản ghi Prisma của từng thực thể (model). Đây chính là các "lớp thực thể" của biểu đồ lớp.
// ---------------------------------------------------------------------------------------------

/** @typedef {import('@prisma/client').User} User */
/** @typedef {import('@prisma/client').RefreshToken} RefreshToken */
/** @typedef {import('@prisma/client').EmailCode} EmailCode */
/** @typedef {import('@prisma/client').Movie} Movie */
/** @typedef {import('@prisma/client').Cinema} Cinema */
/** @typedef {import('@prisma/client').Room} Room */
/** @typedef {import('@prisma/client').Seat} Seat */
/** @typedef {import('@prisma/client').Showtime} Showtime */
/** @typedef {import('@prisma/client').PriceRule} PriceRule */
/** @typedef {import('@prisma/client').SeatTypeSurcharge} SeatTypeSurcharge */
/** @typedef {import('@prisma/client').Order} Order */
/** @typedef {import('@prisma/client').Ticket} Ticket */
/** @typedef {import('@prisma/client').OrderCombo} OrderCombo */
/** @typedef {import('@prisma/client').Combo} Combo */
/** @typedef {import('@prisma/client').Promotion} Promotion */
/** @typedef {import('@prisma/client').Payment} Payment */
/** @typedef {import('@prisma/client').ChatSession} ChatSession */
/** @typedef {import('@prisma/client').ChatMessage} ChatMessage */

/**
 * Showtime đọc kèm phim + phòng + rạp (`SHOWTIME_INCLUDE` của showtime.service) — đầu vào của `toDetail`.
 * @typedef {Showtime & {
 *   movie: { id: string, title: string, ageRating: string, posterUrl: string|null },
 *   room: { id: string, name: string, isActive: boolean, cinema: { id: string, name: string, isActive: boolean } }
 * }} ShowtimeWithDetail
 */

/**
 * Order đọc kèm vé (mỗi vé có suất), combo và khuyến mãi (`ORDER_INCLUDE` của order.service) — đầu vào của `new Order(row).toDto()`.
 * @typedef {Order & {
 *   tickets: Array<Ticket & { showtime: { id: string, startTime: Date, status: string, format: string, audio: string,
 *     movie: { title: string, ageRating: string, posterUrl: string|null }, room: { name: string, cinema: { name: string } } } }>,
 *   combos: Array<OrderCombo & { combo: { name: string } }>,
 *   promotion: { code: string, name: string }|null
 * }} OrderWithDetail
 */

// ---------------------------------------------------------------------------------------------
// 2. Chọn và giữ ghế: sơ đồ ghế, giá ghế, đơn (docs/04 mục 3.3, 3.4)
// ---------------------------------------------------------------------------------------------

/**
 * Chi tiết một suất chiếu (hợp đồng API mục 3.3). Do `showtime.toDetail` dựng từ `ShowtimeWithDetail`.
 * @typedef {object} ShowtimeDetail
 * @property {string} id
 * @property {Date} startTime
 * @property {Date} endTime
 * @property {'F2D'|'F3D'|'IMAX'} format
 * @property {string} audio
 * @property {boolean} isOpenForSale Còn mở bán (BR-04): chưa hủy, còn trước giờ chiếu 15 phút, phòng và rạp còn hoạt động
 * @property {{ id: string, title: string, ageRating: string, posterUrl: string|null }} movie
 * @property {{ id: string, name: string }} cinema
 * @property {{ id: string, name: string }} room
 */

/**
 * Một ghế trên sơ đồ ghế, kèm trạng thái và giá.
 * @typedef {object} SeatMapItem
 * @property {string} id
 * @property {string} row
 * @property {number} number
 * @property {string} label Ví dụ "E6"
 * @property {'STANDARD'|'VIP'|'COUPLE'} type
 * @property {string|null} pairCode Chỉ ghế đôi
 * @property {'AVAILABLE'|'HELD'|'SOLD'|'UNAVAILABLE'} status
 * @property {number} price VND; ghế đôi: giá CẢ CẶP (hợp đồng mục 3.3)
 */

/**
 * Sơ đồ ghế của một suất (kết quả `seat.getSeatMap`).
 * @typedef {object} SeatMap
 * @property {ShowtimeDetail} showtime
 * @property {string[]} rows Các hàng theo thứ tự
 * @property {SeatMapItem[]} seats
 */

/**
 * Kết quả nội bộ `seat.loadSeatMap` (dùng chung cho getSeatMap / suggestSeats / previewHold để chỉ đọc suất MỘT lần).
 * @typedef {object} LoadedSeatMap
 * @property {SeatMap} map
 * @property {number} basePrice Giá gốc của suất (VND)
 */

/**
 * Trạng thái các ghế đang bị chiếm của một suất: seatId -> 'HELD'|'SOLD'. Ghế không có trong Map là trống.
 * @typedef {Map<string, 'HELD'|'SOLD'>} SeatStatusMap
 */

/**
 * Một ghế đang bị người khác chiếm (báo lỗi SEAT_UNAVAILABLE).
 * @typedef {object} TakenSeat
 * @property {string} seatId
 * @property {string} label
 */

/**
 * Giá của MỘT ghế.
 * @typedef {object} SeatPrice
 * @property {string} id seatId
 * @property {number} price VND; ghế đôi: MỘT NỬA giá cặp (ghế lẻ nhận phần dư)
 * @property {number} [pairPrice] Chỉ ghế đôi: giá cả cặp
 */

/**
 * Kết quả tính giá nhiều ghế (`pricing.calcSeatPrices` / `pricing.priceSeats`).
 * @typedef {object} SeatPricing
 * @property {SeatPrice[]} seats
 * @property {number} total Tổng tiền ghế (VND)
 */

/**
 * Bảng phụ thu theo loại ghế: loại ghế -> thực thể SeatTypeSurcharge (`table.VIP.surcharge` = 15000).
 * @typedef {Record<'STANDARD'|'VIP'|'COUPLE', import('./entities/seatTypeSurcharge.entity.js').SeatTypeSurcharge>} SurchargeTable
 */

/**
 * Giá gốc của suất tra từ bảng giá (`pricing.getBasePrice`).
 * @typedef {object} BasePriceResult
 * @property {number} basePrice
 * @property {'WEEKDAY'|'WEEKEND'} dayType
 */

/**
 * Kết quả kiểm tra TRƯỚC transaction giữ ghế (`order.validateRequest`).
 * @typedef {object} HoldRequest
 * @property {ShowtimeWithDetail} showtime Suất còn mở bán
 * @property {Seat[]} seats Ghế đã kiểm hợp lệ (thuộc phòng, không hỏng, ghế đôi đủ cặp)
 * @property {SeatPricing} priced Giá do server tính
 */

/**
 * Đơn hàng theo hợp đồng API mục 3.4 (`Order.toDto()` của entities/order.entity.js) — "Order DTO". Suất của đơn lấy qua vé.
 * @typedef {object} OrderDto
 * @property {string} id
 * @property {string} code Mã đơn / mã vé
 * @property {'PENDING'|'PAID'|'CANCELLED'|'EXPIRED'|'REFUND_PENDING'|'REFUNDED'} status
 * @property {Date} expiresAt Hạn giữ ghế
 * @property {{ id: string, startTime: Date, format: string, audio: string, movie: object, cinema: { name: string }, room: { name: string } }} showtime
 * @property {Array<{ seatId: string, label: string, type: string, price: number }>} seats Giá đã chốt vào Ticket
 * @property {Array<{ comboId: string, name: string, quantity: number, unitPrice: number, subtotal: number }>} combos
 * @property {{ code: string, name: string, discount: number }|null} promotion
 * @property {number} seatTotal
 * @property {number} comboTotal
 * @property {number} discount
 * @property {number} total
 * @property {Date|null} paidAt
 * @property {Date|null} checkedInAt
 */

/**
 * Đơn kèm nội dung QR — "Vé của tôi" theo mã (`order.getMyOrderByCode`).
 * @typedef {OrderDto & { qrContent: string|null }} TicketDetailDto `qrContent` = "CINEMIND:<mã>" khi đã PAID, ngược lại null
 */

/**
 * Một dòng trong danh sách đơn của tôi (hợp đồng API mục 3.7).
 * @typedef {object} OrderSummary
 * @property {string} id
 * @property {string} code
 * @property {string} status
 * @property {number} total
 * @property {Date} createdAt
 * @property {Date|null} paidAt
 * @property {Date|null} checkedInAt
 * @property {string[]} seatLabels
 * @property {{ id: string, startTime: Date, format: string, audio: string, movie: object, cinema: { name: string }, room: { name: string } }} showtime
 */

/**
 * Trang kết quả phân trang.
 * @template T
 * @typedef {object} Page
 * @property {T[]} items
 * @property {{ page: number, pageSize: number, total: number, totalPages: number }} meta
 */

/**
 * Gợi ý ghế liền nhau (`seat.suggestSeats`).
 * @typedef {object} SeatSuggestion
 * @property {string[]} seatIds
 * @property {string[]} labels
 * @property {string} row
 * @property {string} seatType
 * @property {number} totalPrice VND, do server tính bằng đúng hàm tính giá của đặt vé
 */

/**
 * Xem trước một yêu cầu giữ ghế, KHÔNG ghi gì (`seat.previewHold`) — trợ lý AI dùng dựng tóm tắt xác nhận.
 * @typedef {object} HoldPreview
 * @property {{ id: string, movieTitle: string, cinemaName: string, roomName: string, startTime: Date, startTimeLocal: string, dateLocal: string, format: string, audio: string }} showtime
 * @property {Array<{ id: string, label: string, type: string }>} seats
 * @property {number} totalPrice
 */

// ---------------------------------------------------------------------------------------------
// 3. Thanh toán VNPay (docs/04 mục 3.6)
// ---------------------------------------------------------------------------------------------

/**
 * Giao dịch vừa tạo kèm link thanh toán (`payment.createPayment`).
 * @typedef {object} PaymentLink
 * @property {string} paymentId
 * @property {string} txnRef Mã giao dịch gửi VNPay: "<mã đơn>-<lần thứ n>"
 * @property {string} paymentUrl URL VNPay đã ký
 * @property {Date} expiresAt Hạn thanh toán = hạn giữ ghế (BR-30)
 */

/**
 * Phản hồi IPN theo định dạng VNPay (`payment.confirmPayment` / `simulateIpn`). Không ném lỗi nghiệp vụ.
 * @typedef {object} IpnResponse
 * @property {'00'|'01'|'02'|'04'|'97'} RspCode 00 thành công · 01 không thấy đơn · 02 đã xác nhận · 04 sai số tiền · 97 sai chữ ký
 * @property {string} Message
 */

/**
 * Trạng thái giao dịch cho trang kết quả (`payment.getPaymentStatus`) — CHỈ ĐỌC.
 * @typedef {object} PaymentStatusDto
 * @property {string} orderId
 * @property {string} orderStatus
 * @property {'PENDING'|'SUCCESS'|'FAILED'} paymentStatus
 */

/**
 * Chủ đơn và trạng thái đơn (`order.getOrderStatus`).
 * @typedef {object} OrderStatusInfo
 * @property {string} userId
 * @property {string} status
 */

// ---------------------------------------------------------------------------------------------
// 4. Soát vé (docs/04 mục 3.8)
// ---------------------------------------------------------------------------------------------

/**
 * Vé có vào rạp được không (`Order.evaluateCheckIn(now)`, hàm thuần của entity).
 * @typedef {{ canCheckIn: true } | { canCheckIn: false, reason: 'NOT_PAID'|'ALREADY_USED'|'SHOWTIME_CANCELLED'|'TOO_EARLY'|'TOO_LATE' }} CheckInVerdict
 */

/**
 * Kết quả tra cứu vé để soát (`order.lookupForCheckIn`).
 * @typedef {{ order: OrderDto } & CheckInVerdict} CheckInLookup
 */

// ---------------------------------------------------------------------------------------------
// 5. Xác thực: đăng ký, đăng nhập, làm mới phiên, xác minh email, quên mật khẩu (docs/04 mục 3.1)
// ---------------------------------------------------------------------------------------------

/**
 * Người dùng công khai: KHÔNG có passwordHash (`auth.toPublicUser`).
 * @typedef {object} PublicUser
 * @property {string} id
 * @property {string} email
 * @property {string} fullName
 * @property {string|null} phone
 * @property {'USER'|'STAFF'|'ADMIN'} role
 * @property {number} points
 * @property {boolean} emailVerified
 */

/**
 * Cặp token. refreshToken chỉ đi vào cookie httpOnly (controller tách ra, không trả trong body).
 * @typedef {object} TokenPair
 * @property {string} accessToken JWT sống 15 phút
 * @property {string} refreshToken Chuỗi ngẫu nhiên sống 7 ngày; DB chỉ lưu bản băm
 */

/**
 * Kết quả đăng ký / đăng nhập.
 * @typedef {{ user: PublicUser } & TokenPair} AuthResult
 */

/**
 * Cấp mã email (`emailCode.issueCode`).
 * @typedef {{ issued: true, code: string } | { issued: false, retryAfterSec: number }} IssueCodeResult
 */

/**
 * Kiểm mã email (`emailCode.consumeCode`). `attemptsLeft = 0`: phải xin mã mới.
 * @typedef {{ ok: true } | { ok: false, attemptsLeft: number }} ConsumeCodeResult
 */

/**
 * Kết quả gửi lại mã xác minh (`auth.resendVerificationCode`).
 * @typedef {object} ResendResult
 * @property {boolean} alreadyVerified
 */

/**
 * Kết quả yêu cầu quên mật khẩu (`auth.requestPasswordReset`): hàm trả về NGAY, `done` chỉ để test chờ.
 * @typedef {object} ResetRequestHandle
 * @property {Promise<void>} done
 */

// ---------------------------------------------------------------------------------------------
// 6. Quản lý suất chiếu (docs/04 mục 2.7)
// ---------------------------------------------------------------------------------------------

/**
 * Suất chiếu cho trang quản trị (`showtime.toAdminShowtime`, từ `ADMIN_SELECT`).
 * @typedef {object} AdminShowtime
 * @property {string} id
 * @property {Date} startTime
 * @property {Date} endTime Giờ kết thúc phim + 15 phút dọn phòng
 * @property {string} format
 * @property {string} audio
 * @property {number} basePrice
 * @property {'OPEN'|'CANCELLED'} status
 * @property {{ id: string, title: string }} movie
 * @property {{ id: string, name: string }} cinema
 * @property {{ id: string, name: string }} room
 */

/**
 * Một dòng của danh sách suất cho quản trị: `AdminShowtime` kèm số ghế đã bán / đang giữ.
 * @typedef {AdminShowtime & { bookedSeats: number }} AdminShowtimeListItem
 */

/**
 * Suất đang xung đột trong lô tạo hàng loạt.
 * @typedef {object} BulkConflict
 * @property {string|null} showtimeId null nếu trùng với suất đứng trước TRONG CÙNG lô
 * @property {string|null} movieTitle
 * @property {Date} startTime
 * @property {Date} endTime
 */

/**
 * Một suất ứng viên trong lô tạo hàng loạt, kèm kết quả xét.
 * @typedef {object} BulkShowtimeItem
 * @property {string} date YYYY-MM-DD (giờ VN)
 * @property {string} time HH:mm (giờ VN)
 * @property {Date} startTime
 * @property {Date} endTime
 * @property {number} basePrice
 * @property {'OK'|'PAST'|'OVERLAP'|'BATCH_OVERLAP'} result
 * @property {BulkConflict|null} conflict
 */

/**
 * Kết quả tạo suất hàng loạt (`showtime.createShowtimesBulk`).
 * @typedef {object} BulkShowtimeResult
 * @property {boolean} dryRun true = chỉ xem trước, chưa ghi gì
 * @property {number} okCount
 * @property {number} skippedCount
 * @property {BulkShowtimeItem[]} items
 */

/**
 * Lịch chiếu của một phim trong một ngày, nhóm theo rạp (`showtime.listShowtimesByMovie`, hợp đồng mục 3.2).
 * @typedef {object} MovieSchedule
 * @property {string} date
 * @property {Array<{ cinema: { id: string, name: string, address: string }, groups: Array<{ format: string, audio: string,
 *   showtimes: Array<{ id: string, startTime: Date, isOpenForSale: boolean }> }> }>} cinemas
 */

/**
 * Lịch chiếu của một rạp trong một ngày, nhóm theo phim (`showtime.listShowtimesByCinema`).
 * @typedef {object} CinemaSchedule
 * @property {string} date
 * @property {object} cinema
 * @property {Array<{ movie: object, groups: Array<{ format: string, audio: string,
 *   showtimes: Array<{ id: string, startTime: Date, isOpenForSale: boolean }> }> }>} movies
 */

/**
 * Một suất trong kết quả tìm kiếm phẳng cho trợ lý AI (`showtime.findShowtimes`).
 * @typedef {object} ShowtimeSearchItem
 * @property {string} showtimeId
 * @property {string} movieId
 * @property {string} movieTitle
 * @property {string} cinemaId
 * @property {string} cinemaName
 * @property {Date} startTime
 * @property {string} startTimeLocal HH:mm giờ VN
 * @property {string} dateLocal YYYY-MM-DD giờ VN
 * @property {string} format
 * @property {string} audio
 * @property {number} basePrice
 * @property {number} availableSeatCount
 */

// ---------------------------------------------------------------------------------------------
// 7. Trợ lý AI (docs/07, docs/04 mục 3.9)
// ---------------------------------------------------------------------------------------------

/**
 * Việc chờ khách xác nhận, bản trả cho client (không có `input` thô).
 * @typedef {object} PendingActionDto
 * @property {string} actionId
 * @property {string} tool Tên tool ghi (hold_seats, set_combos, apply_promotion, create_payment_link, cancel_order)
 * @property {string} summary Tóm tắt do SERVER dựng từ dữ liệu thật
 * @property {string} expiresAt ISO, 5 phút
 */

/**
 * Việc chờ xác nhận đầy đủ, lưu trong `ChatSession.state.pendingAction` (`agent.handleToolCall`).
 * @typedef {PendingActionDto & { input: object, createdAt: string }} PendingAction
 */

/**
 * Kết quả một tin nhắn gửi trợ lý (`chat.chat`).
 * @typedef {object} ChatReply
 * @property {string} sessionId
 * @property {{ text: string, pendingAction: PendingActionDto|null }} reply
 */

/**
 * Kết quả khi khách bấm Xác nhận / Hủy (`chat.confirm`). Thất bại nghiệp vụ nằm trong `reply.text`.
 * @typedef {object} ConfirmReply
 * @property {{ text: string, order?: OrderDto, paymentUrl?: string }} reply
 */

/**
 * Khung chat nạp lại sau khi tải trang (`chat.getSession`).
 * @typedef {object} ChatSessionView
 * @property {string} sessionId
 * @property {string} status
 * @property {Array<{ role: 'USER'|'ASSISTANT', text: string, createdAt: Date }>} messages
 * @property {PendingActionDto|null} pendingAction
 */

/**
 * Một lời gọi tool do mô hình đề nghị.
 * @typedef {object} LlmToolCall
 * @property {string} id
 * @property {string} name
 * @property {object} input
 */

/**
 * Một tin trong cuộc hội thoại theo giao diện LLM trung lập (ai/llm/index.js).
 * @typedef {{ role: 'user', content: string }
 *   | { role: 'assistant', content: string, toolCalls?: LlmToolCall[] }
 *   | { role: 'tool', toolCallId: string, name: string, content: string }} LlmMessage
 */

/**
 * Kết quả MỘT lần gọi mô hình (`GeminiLlm.complete`).
 * @typedef {object} LlmOutput
 * @property {string} text
 * @property {LlmToolCall[]} toolCalls
 * @property {{ inputTokens: number, outputTokens: number }} usage
 */

/**
 * Kết quả một lượt Agent (`agent.runAgentTurn`).
 * @typedef {object} AgentTurnResult
 * @property {string} text Câu trả lời cuối
 * @property {PendingAction|null} pendingAction
 * @property {LlmMessage[]} newMessages Tin phát sinh trong lượt (để lưu ChatMessage)
 * @property {{ inputTokens: number, outputTokens: number }} usage
 * @property {number} steps
 */
