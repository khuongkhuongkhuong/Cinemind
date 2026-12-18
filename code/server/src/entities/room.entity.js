import { prisma } from '../config/prisma.js';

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

  // ĐỌC / GHI BẢNG Room (docs/04 v1.34). Tham số cuối `db = prisma` (truyền `tx` khi trong transaction), trừ lockRoom(tx, roomId).

  /**
   * Phòng chiếu theo id.
   * @param {string} roomId
   * @returns {Promise<Room|null>} thực thể Room, hoặc `null` nếu không có (người gọi tự kiểm tra `room.isUsable()` và chọn lỗi)
   */
  static async getRoomById(roomId, db = prisma) {
    const row = await db.room.findUnique({ where: { id: roomId } });
    return row && new Room(row);
  }

  /** Thêm một phòng vào rạp. */
  static async insertRoom({ cinemaId, name }, db = prisma) {
    return db.room.create({ data: { cinemaId, name } });
  }

  /** Chỉ đổi các trường khác `undefined`. */
  static async updateRoomById(roomId, data, db = prisma) {
    return db.room.update({ where: { id: roomId }, data });
  }

  /** Xóa một phòng. */
  static async deleteRoomById(roomId, db = prisma) {
    return db.room.delete({ where: { id: roomId } });
  }

  /**
   * Khóa tư vấn (advisory lock) theo phòng, tự nhả khi transaction kết thúc. Xếp hàng các thao tác thêm / sửa / hủy suất chiếu
   * trong cùng một phòng để "kiểm tra trùng giờ rồi mới ghi" không bị race. `tx` là BẮT BUỘC (khóa chỉ có nghĩa trong transaction).
   * @param {import('@prisma/client').Prisma.TransactionClient} tx
   * @param {string} roomId
   * @returns {Promise<number>}
   */
  static async lockRoom(tx, roomId) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${roomId}))`;
  }

  /** Phòng kèm rạp (chỉ id, tên) — cho sơ đồ ghế vật lý. @returns {Promise<Room|null>} */
  static async getRoomWithCinema(roomId, db = prisma) {
    const row = await db.room.findUnique({ where: { id: roomId }, select: { id: true, name: true, cinema: { select: { id: true, name: true } } } });
    return row && new Room(row);
  }
}
