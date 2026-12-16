import { prisma } from '../config/prisma.js';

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

  // ===========================================================================================
  // ĐỌC / GHI BẢNG Seat (docs/04 v1.34). Mỗi hàm MỘT thao tác; tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /**
   * Toàn bộ ghế của một phòng, theo hàng rồi số.
   * @returns {Promise<Seat[]>}
   */
  static async getSeatsOfRoom(roomId, db = prisma) {
    return (await db.seat.findMany({ where: { roomId }, orderBy: [{ row: 'asc' }, { number: 'asc' }] })).map((r) => new Seat(r));
  }

  /**
   * Các ghế (trong danh sách id) THUỘC phòng đã cho; ghế không thuộc phòng thì không có trong kết quả.
   * @returns {Promise<Seat[]>}
   */
  static async findSeatsInRoom({ roomId, seatIds }, db = prisma) {
    return (await db.seat.findMany({ where: { id: { in: seatIds }, roomId } })).map((r) => new Seat(r));
  }

  /** Thêm nhiều ghế trong một câu lệnh. */
  static async insertSeats(rows, db = prisma) {
    return db.seat.createMany({ data: rows });
  }

  /** Xóa mọi ghế của một phòng. */
  static async deleteSeatsOfRoom(roomId, db = prisma) {
    return db.seat.deleteMany({ where: { roomId } });
  }

  /**
   * Số ghế DÙNG ĐƯỢC (chưa hỏng) của mỗi phòng.
   * @param {string[]} roomIds
   * @returns {Promise<Map<string, number>>} roomId -> số ghế
   */
  static async countActiveSeatsByRoom(roomIds, db = prisma) {
    const rows = await db.seat.groupBy({ by: ['roomId'], where: { roomId: { in: roomIds }, isActive: true }, _count: { _all: true } });
    return new Map(rows.map((c) => [c.roomId, c._count._all]));
  }
}
