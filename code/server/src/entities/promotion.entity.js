import { AppError } from '../utils/AppError.js';

const promoError = (reason) => new AppError('PROMO_INVALID', { details: { reason } });

/**
 * Thực thể Promotion (mã khuyến mãi): dữ liệu một dòng bảng Promotion + hàm nghiệp vụ thuần.
 * Các trường: id, code, name, discountType (PERCENT | FIXED), discountValue, maxDiscount, minOrderValue, startAt, endAt,
 * usageLimit, usedCount, isActive.
 */
export class Promotion {
  /** @param {object} data các trường của bảng Promotion */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Mã còn dùng được không (BR-22)? Không ghi gì vào DB; lượt dùng chỉ bị trừ khi thanh toán (BR-24).
   * @param {{ subtotal: number, usedByUser: number, now?: Date }} params
   *   `usedByUser`: số đơn ĐÃ THANH TOÁN của tài khoản này đã dùng mã (không tính đơn đang áp mã), do order.service đếm.
   * @throws {AppError} PROMO_INVALID với details.reason ∈ NOT_FOUND | NOT_STARTED | EXPIRED | USAGE_LIMIT_REACHED | MIN_ORDER_NOT_MET | ALREADY_USED
   */
  assertUsable({ subtotal, usedByUser, now = new Date() }) {
    if (!this.isActive) throw promoError('NOT_FOUND');
    if (now < this.startAt) throw promoError('NOT_STARTED');
    if (now > this.endAt) throw promoError('EXPIRED');
    if (this.usageLimit != null && this.usedCount >= this.usageLimit) throw promoError('USAGE_LIMIT_REACHED');
    if (subtotal < this.minOrderValue) throw promoError('MIN_ORDER_NOT_MET');
    if (usedByUser > 0) throw promoError('ALREADY_USED'); // mỗi tài khoản dùng 1 lần
  }

  /**
   * Số tiền giảm trên tổng vé + combo (BR-21, BR-23): PERCENT = subtotal × % làm tròn xuống, không vượt `maxDiscount`;
   * FIXED = số tiền cố định. Không bao giờ giảm quá tổng tiền.
   * @param {number} subtotal
   * @returns {number}
   */
  calcDiscount(subtotal) {
    let discount = this.discountType === 'PERCENT'
      ? Math.floor((subtotal * this.discountValue) / 100)
      : this.discountValue;
    if (this.discountType === 'PERCENT' && this.maxDiscount != null) discount = Math.min(discount, this.maxDiscount);
    return Math.max(0, Math.min(discount, subtotal));
  }
}
