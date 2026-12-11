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
}
