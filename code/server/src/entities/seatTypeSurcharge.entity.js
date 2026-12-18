import { prisma } from '../config/prisma.js';

/**
 * Thực thể SeatTypeSurcharge (phụ thu theo loại ghế): dữ liệu một dòng bảng + hàm tính giá thuần.
 * Các trường: seatType (STANDARD | VIP | COUPLE), surcharge (Int, VND).
 */
export class SeatTypeSurcharge {
  /** @param {{ seatType: string, surcharge: number }} data */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Giá một ghế STANDARD / VIP (BR-11): giá gốc + phụ thu.
   * @param {number} basePrice
   * @returns {number}
   */
  applyTo(basePrice) {
    return basePrice + this.surcharge;
  }

  /**
   * Giá CẢ CẶP ghế đôi (BR-13): giá gốc × 2 + phụ thu đôi.
   * @param {number} basePrice
   * @returns {number}
   */
  pairPrice(basePrice) {
    return basePrice * 2 + this.surcharge;
  }

  // ĐỌC / GHI BẢNG SeatTypeSurcharge (docs/04 v1.34). Tham số cuối `db = prisma` (truyền `tx` khi trong transaction).

  /**
   * Toàn bộ phụ thu theo loại ghế (BR-13).
   * @returns {Promise<SeatTypeSurcharge[]>}
   */
  static async getAllSurcharges(db = prisma) {
    return (await db.seatTypeSurcharge.findMany()).map((r) => new SeatTypeSurcharge(r));
  }

  /** Ghi một ô phụ thu: có loại ghế thì sửa, chưa có thì thêm. @param {{ seatType: string, surcharge: number }} row */
  static async upsertSurcharge({ seatType, surcharge }, db = prisma) {
    return db.seatTypeSurcharge.upsert({ where: { seatType }, update: { surcharge }, create: { seatType, surcharge } });
  }
}
