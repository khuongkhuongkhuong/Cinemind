import { AppError } from '../utils/AppError.js';
import { Ticket } from './ticket.entity.js';
import { Payment } from './payment.entity.js';
import { Promotion } from './promotion.entity.js';

/**
 * Thực thể Order (đơn hàng): dữ liệu một dòng bảng Order + hàm nghiệp vụ thuần.
 * Các trường: id, code, userId, status, source, expiresAt, seatTotal, comboTotal, discount, total, promotionId, paidAt,
 * checkedInAt, checkedInById, và quan hệ `tickets` (Ticket[]), `combos`, `promotion` (Promotion), `payments` (Payment[]).
 *
 * ⚠ Hàm ở đây chỉ TÍNH / KIỂM TRA. Việc chuyển trạng thái (PAID, CANCELLED, check-in...) vẫn là các câu UPDATE có điều kiện
 * trong order.service để DB làm trọng tài chống tranh chấp (CLAUDE.md, bất biến IPN).
 */
export class Order {
  /** BR-34: soát vé được từ 30 phút trước đến 30 phút sau giờ bắt đầu. */
  static CHECKIN_WINDOW_MS = 30 * 60_000;
  /** BR-25: 1 điểm thưởng / 10.000đ thực trả. */
  static POINT_UNIT = 10_000;

  /** @param {object} data các trường của bảng Order (+ quan hệ nếu truy vấn có kèm) */
  constructor(data) {
    Object.assign(this, data);
    if (data.tickets) this.tickets = data.tickets.map((t) => new Ticket(t));
    if (data.promotion) this.promotion = new Promotion(data.promotion);
    if (data.payments) this.payments = data.payments.map((p) => new Payment(p));
  }

  /**
   * Đơn đã hết hạn giữ ghế chưa? (`expiresAt <= now`)
   * @param {Date} now
   * @returns {boolean}
   */
  isExpired(now) {
    return this.expiresAt <= now;
  }

  /**
   * Đơn có thanh toán được bởi `userId` lúc `now` không: đúng chủ, còn PENDING, còn hạn giữ ghế.
   * @param {string} userId
   * @param {Date} now
   * @throws {AppError} FORBIDDEN | ORDER_NOT_PENDING | ORDER_EXPIRED
   */
  assertPayableBy(userId, now) {
    if (!this.isOwnedBy(userId)) throw new AppError('FORBIDDEN');
    if (this.status !== 'PENDING') throw new AppError('ORDER_NOT_PENDING');
    if (this.isExpired(now)) throw new AppError('ORDER_EXPIRED');
  }

  /**
   * Đơn có phải của `userId` không? (userId luôn lấy từ token, không từ body)
   * @param {string} userId
   * @returns {boolean}
   */
  isOwnedBy(userId) {
    return this.userId === userId;
  }

  /**
   * IPN thành công có được xác nhận cho đơn này không? Chỉ PENDING / EXPIRED / CANCELLED mới đi tiếp;
   * đơn đã PAID / REFUND_* thì khoản thu này là thu thừa (admin hoàn tiền thủ công).
   * @returns {boolean}
   */
  canBeConfirmed() {
    return ['PENDING', 'EXPIRED', 'CANCELLED'].includes(this.status);
  }

  /**
   * Số tiền đã thu có KHỚP tổng đơn hiện tại không? (khách đổi combo / mã sau khi tạo link thì tổng đổi, không khớp)
   * @param {number} amount VND
   * @returns {boolean}
   */
  isAmountMatched(amount) {
    return this.total === amount;
  }

  /**
   * Điểm thưởng của đơn (BR-25): làm tròn xuống theo `total`.
   * @returns {number}
   */
  calcPoints() {
    return Math.floor(this.total / Order.POINT_UNIT);
  }

  /**
   * Vé này có vào rạp được không, và nếu không thì vì sao? Một chỗ duy nhất quyết định luật check-in.
   * Thứ tự: chưa trả tiền -> đã dùng -> suất bị hủy -> ngoài khung giờ. Suất đọc ở `tickets[0].showtime`.
   * @param {Date} now
   * @returns {{ canCheckIn: boolean, reason?: 'NOT_PAID'|'ALREADY_USED'|'SHOWTIME_CANCELLED'|'TOO_EARLY'|'TOO_LATE' }}
   */
  evaluateCheckIn(now) {
    if (this.status !== 'PAID') return { canCheckIn: false, reason: 'NOT_PAID' };
    if (this.checkedInAt) return { canCheckIn: false, reason: 'ALREADY_USED' };
    const { showtime } = this.tickets[0];
    if (showtime.status !== 'OPEN') return { canCheckIn: false, reason: 'SHOWTIME_CANCELLED' };
    const delta = now.getTime() - showtime.startTime.getTime(); // âm = chưa tới giờ chiếu
    if (delta < -Order.CHECKIN_WINDOW_MS) return { canCheckIn: false, reason: 'TOO_EARLY' };
    if (delta > Order.CHECKIN_WINDOW_MS) return { canCheckIn: false, reason: 'TOO_LATE' };
    return { canCheckIn: true };
  }

  /**
   * Đơn đầy đủ (kèm `tickets[].showtime`, `combos`, `promotion`) -> cấu trúc `Order` dùng chung (04-api-contract mục 3.4).
   * Suất nằm ở vé; mọi vé của một đơn cùng một suất.
   * @returns {object} OrderDto
   */
  toDto() {
    const { showtime } = this.tickets[0];
    return {
      id: this.id,
      code: this.code,
      status: this.status,
      expiresAt: this.expiresAt,
      showtime: {
        id: showtime.id,
        startTime: showtime.startTime,
        format: showtime.format,
        audio: showtime.audio,
        movie: showtime.movie,
        cinema: { name: showtime.room.cinema.name },
        room: { name: showtime.room.name },
      },
      seats: this.tickets.map((s) => ({ seatId: s.seatId, label: s.seatLabel, type: s.seatType, price: s.price })),
      combos: this.combos.map((c) => ({
        comboId: c.comboId, name: c.combo.name, quantity: c.quantity, unitPrice: c.unitPrice, subtotal: c.quantity * c.unitPrice,
      })),
      promotion: this.promotion ? { code: this.promotion.code, name: this.promotion.name, discount: this.discount } : null,
      seatTotal: this.seatTotal,
      comboTotal: this.comboTotal,
      discount: this.discount,
      total: this.total,
      paidAt: this.paidAt,
      checkedInAt: this.checkedInAt,
    };
  }
}
