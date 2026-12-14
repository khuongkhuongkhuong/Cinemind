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
}
