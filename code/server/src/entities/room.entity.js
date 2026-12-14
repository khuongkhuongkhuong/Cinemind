/**
 * Thực thể Room (phòng chiếu): dữ liệu một dòng bảng Room + hàm nghiệp vụ thuần.
 * Các trường: id, cinemaId, name, isActive, và quan hệ `cinema` nếu truy vấn có kèm.
 */
export class Room {
  /** @param {object} data các trường của bảng Room (+ `cinema` nếu có kèm) */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Phòng dùng được không? Phòng bị ngưng, hoặc rạp chứa nó đã tắt (nếu có kèm rạp), thì không dùng được (v1.29).
   * Trường không có trong dữ liệu (truy vấn không `select`) được coi là "không bị tắt".
   * @returns {boolean}
   */
  isUsable() {
    return this.isActive !== false && this.cinema?.isActive !== false;
  }
}
