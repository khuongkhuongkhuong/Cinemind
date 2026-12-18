import { prisma } from '../config/prisma.js';

/**
 * Thực thể Cinema (rạp chiếu): dữ liệu một dòng bảng Cinema + hàm đọc/ghi bảng của chính nó (docs/04 mục 5.2, v1.34).
 * Các trường: id, cityId, name, address, phone, isActive; khi đọc kèm quan hệ thì có `city`, `rooms`.
 */
export class Cinema {
  /** @param {object} data các trường của bảng Cinema (tùy `select`) */
  constructor(data) {
    Object.assign(this, data);
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG Cinema (docs/04 v1.34). Mỗi hàm MỘT thao tác; tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /** Rạp ĐANG HOẠT ĐỘNG, có thể lọc theo thành phố, theo tên. @param {{ cityId?: string }} filter @returns {Promise<Cinema[]>} */
  static async listActiveCinemas({ cityId } = {}, db = prisma) {
    return (await db.cinema.findMany({
      where: { isActive: true, ...(cityId && { cityId }) },
      select: { id: true, name: true, address: true, cityId: true },
      orderBy: { name: 'asc' },
    })).map((r) => new Cinema(r));
  }

  /** Rạp ĐANG HOẠT ĐỘNG thuộc các thành phố đã cho, theo tên. @param {string[]} cityIds @returns {Promise<Cinema[]>} */
  static async listActiveCinemasInCities(cityIds, db = prisma) {
    return (await db.cinema.findMany({
      where: { isActive: true, cityId: { in: cityIds } },
      select: { id: true, name: true, address: true, cityId: true },
      orderBy: { name: 'asc' },
    })).map((r) => new Cinema(r));
  }

  /** Rạp theo id, kể cả đang tắt (chỉ đọc `id`). @returns {Promise<Cinema|null>} */
  static async findCinemaById(cinemaId, db = prisma) {
    const row = await db.cinema.findUnique({ where: { id: cinemaId }, select: { id: true } });
    return row && new Cinema(row);
  }

  /** Rạp ĐANG HOẠT ĐỘNG theo id (rạp đã tắt coi như không có). @returns {Promise<Cinema|null>} chỉ id, tên, địa chỉ */
  static async getActiveCinemaSummary(cinemaId, db = prisma) {
    const row = await db.cinema.findFirst({ where: { id: cinemaId, isActive: true }, select: { id: true, name: true, address: true } });
    return row && new Cinema(row);
  }

  /** Mọi rạp (kể cả đã tắt) kèm thành phố và các phòng (kèm số ghế `_count.seats`), cho trang quản trị. @returns {Promise<Cinema[]>} */
  static async listCinemasWithRooms(db = prisma) {
    return (await db.cinema.findMany({
      orderBy: [{ city: { name: 'asc' } }, { name: 'asc' }],
      include: {
        city: { select: { id: true, name: true } },
        rooms: { orderBy: { name: 'asc' }, include: { _count: { select: { seats: true } } } },
      },
    })).map((r) => new Cinema(r));
  }

  /** Thêm rạp. @returns {Promise<Cinema>} kèm `city` */
  static async insertCinema({ cityId, name, address, phone, isActive }, db = prisma) {
    return new Cinema(await db.cinema.create({
      data: { cityId, name, address, phone: phone ?? null, ...(isActive !== undefined && { isActive }) },
      include: { city: { select: { id: true, name: true } } },
    }));
  }

  /** Chỉ id và trạng thái hoạt động của rạp. @returns {Promise<Cinema|null>} */
  static async getCinemaState(cinemaId, db = prisma) {
    const row = await db.cinema.findUnique({ where: { id: cinemaId }, select: { id: true, isActive: true } });
    return row && new Cinema(row);
  }

  /** Sửa rạp (service quyết định trường nào đổi). */
  static async updateCinemaById(cinemaId, data, db = prisma) {
    return db.cinema.update({ where: { id: cinemaId }, data });
  }
}
