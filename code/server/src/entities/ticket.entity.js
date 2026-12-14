/**
 * Thực thể Ticket (vé = một ghế của một suất, thuộc một đơn): dữ liệu một dòng bảng Ticket + hàm nghiệp vụ thuần.
 * Các trường: id, orderId, showtimeId, seatId, seatLabel, seatType, price, status (HELD | SOLD | RELEASED),
 * occupiedSeatId, và quan hệ `order` (chỉ cần `expiresAt` cho `getOccupyStatus`).
 */
export class Ticket {
  /** @param {object} data các trường của bảng Ticket (+ `order` nếu có kèm) */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Vé này đang chiếm ghế theo nghĩa nào? SOLD -> 'SOLD'; HELD mà đơn còn hạn -> 'HELD';
   * HELD của đơn đã quá hạn thì coi như ghế trống ("dọn lười") -> null.
   * @param {Date} now
   * @returns {'SOLD'|'HELD'|null}
   */
  getOccupyStatus(now) {
    if (this.status === 'SOLD') return 'SOLD';
    if (this.status === 'HELD' && this.order.expiresAt > now) return 'HELD';
    return null;
  }

  /**
   * Dữ liệu cập nhật khi BÁN vé: SOLD + `occupiedSeatId = seatId` (cột của UNIQUE chống trùng ghế).
   * @returns {{ status: 'SOLD', occupiedSeatId: string }}
   */
  toSoldData() {
    return { status: 'SOLD', occupiedSeatId: this.seatId };
  }
}
