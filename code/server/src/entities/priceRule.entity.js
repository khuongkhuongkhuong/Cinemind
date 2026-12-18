import { prisma } from '../config/prisma.js';

/**
 * Thực thể PriceRule (bảng giá gốc theo định dạng + loại ngày, BR-12): dữ liệu một dòng bảng + hàm thuần.
 * Các trường: id, format (F2D | F3D | IMAX), dayType (WEEKDAY | WEEKEND), basePrice (Int, VND).
 */
export class PriceRule {
  /** @param {object} data các trường của bảng PriceRule */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Kết quả tra giá gốc trả cho người gọi.
   * @returns {{ basePrice: number, dayType: 'WEEKDAY'|'WEEKEND' }}
   */
  toBasePriceResult() {
    return { basePrice: this.basePrice, dayType: this.dayType };
  }

  // ĐỌC / GHI BẢNG PriceRule (docs/04 v1.34). Tham số cuối `db = prisma` (truyền `tx` khi trong transaction).

  /**
   * Dòng bảng giá gốc theo định dạng + loại ngày (BR-12).
   * @param {{ format: 'F2D'|'F3D'|'IMAX', dayType: 'WEEKDAY'|'WEEKEND' }} key
   * @returns {Promise<PriceRule|null>}
   */
  static async findPriceRule({ format, dayType }, db = prisma) {
    const row = await db.priceRule.findUnique({ where: { format_dayType: { format, dayType } } });
    return row && new PriceRule(row);
  }

  /** Toàn bộ bảng giá gốc (BR-12). @returns {Promise<PriceRule[]>} */
  static async getAllPriceRules(db = prisma) {
    return (await db.priceRule.findMany()).map((r) => new PriceRule(r));
  }

  /** Ghi một ô bảng giá gốc: có (format, dayType) thì sửa, chưa có thì thêm. @param {{ format: string, dayType: string, basePrice: number }} rule */
  static async upsertPriceRule({ format, dayType, basePrice }, db = prisma) {
    return db.priceRule.upsert({ where: { format_dayType: { format, dayType } }, update: { basePrice }, create: { format, dayType, basePrice } });
  }
}
