import { prisma } from '../config/prisma.js';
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

  // ĐỌC / GHI BẢNG Promotion (docs/04 v1.34). Tham số cuối `db = prisma` (truyền `tx` khi trong transaction).

  /**
   * Tìm mã theo chuỗi người dùng nhập (không phân biệt hoa/thường, bỏ khoảng trắng).
   * @param {{ code: string }} params
   * @returns {Promise<Promotion|null>} thực thể Promotion hoặc null
   */
  static async findPromotionByCode({ code }, db = prisma) {
    const row = await db.promotion.findUnique({ where: { code: code.trim().toUpperCase() } });
    return row && new Promotion(row);
  }

  /**
   * Ghi nhận một lượt dùng mã khi đơn thanh toán thành công (BR-24): tăng `usedCount` nguyên tử bằng `increment` của CSDL.
   * Gọi trong transaction của order (truyền `tx`).
   * @param {string} promotionId
   * @returns {Promise<number>} số dòng đã cập nhật
   */
  static async recordUsage(promotionId, db = prisma) {
    return (await db.promotion.updateMany({ where: { id: promotionId }, data: { usedCount: { increment: 1 } } })).count;
  }

  /** Mọi mã khuyến mãi, mới nhất trước. @returns {Promise<Promotion[]>} */
  static async listPromotions(db = prisma) {
    return (await db.promotion.findMany({ orderBy: [{ startAt: 'desc' }, { code: 'asc' }] })).map((r) => new Promotion(r));
  }

  /** Thêm mã. UNIQUE `code` ở DB là trọng tài: trùng thì lỗi P2002 đi xuyên ra cho service dịch. @returns {Promise<Promotion>} */
  static async insertPromotion(data, db = prisma) {
    return new Promotion(await db.promotion.create({ data }));
  }

  /** @returns {Promise<Promotion|null>} */
  static async getPromotionById(promotionId, db = prisma) {
    const row = await db.promotion.findUnique({ where: { id: promotionId } });
    return row && new Promotion(row);
  }

  /** Mã có tồn tại không (chỉ đọc `id`). @returns {Promise<boolean>} */
  static async promotionExists(promotionId, db = prisma) {
    return (await db.promotion.findUnique({ where: { id: promotionId }, select: { id: true } })) !== null;
  }

  /** Sửa mã (service quyết định trường nào đổi). @returns {Promise<Promotion>} */
  static async updatePromotionById(promotionId, data, db = prisma) {
    return new Promotion(await db.promotion.update({ where: { id: promotionId }, data }));
  }

  /** Xóa mã. */
  static async deletePromotionById(promotionId, db = prisma) {
    return db.promotion.delete({ where: { id: promotionId } });
  }
}
