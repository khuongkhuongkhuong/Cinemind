/**
 * Thực thể Seat (ghế vật lý của phòng): dữ liệu một dòng bảng Seat + hàm nghiệp vụ thuần.
 * Các trường: id, roomId, row, number, type (STANDARD | VIP | COUPLE), pairCode, isActive.
 */
export class Seat {
  /** @param {object} data các trường của bảng Seat */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Ghế còn dùng được (chưa hỏng) không? Ghế hỏng không bán và hiện UNAVAILABLE trên sơ đồ.
   * @returns {boolean}
   */
  isBookable() {
    return this.isActive;
  }

  /**
   * Nhãn ghế hiển thị, ví dụ "A5".
   * @returns {string}
   */
  getLabel() {
    return `${this.row}${this.number}`;
  }

  /**
   * `other` có phải nửa còn lại ngay SAU ghế này trong một cặp ghế đôi không? (cùng `pairCode`, số ghế liền kề — BR-05)
   * @param {{ pairCode: string|null, number: number }} other
   * @returns {boolean}
   */
  isPairOf(other) {
    return Boolean(this.pairCode) && this.pairCode === other.pairCode && other.number === this.number + 1;
  }
}
