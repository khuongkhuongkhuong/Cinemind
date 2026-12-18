import { prisma } from '../config/prisma.js';

/**
 * Thực thể City (thành phố): dữ liệu một dòng bảng City + hàm đọc/ghi bảng của chính nó (docs/04 mục 5.2, v1.34).
 * Các trường: id, name.
 */
export class City {
  /** @param {object} data các trường của bảng City (tùy `select`) */
  constructor(data) {
    Object.assign(this, data);
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG City (docs/04 v1.34). Mỗi hàm MỘT thao tác; tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /** Mọi thành phố, chỉ id + tên, theo tên. @returns {Promise<City[]>} */
  static async listCities(db = prisma) {
    return (await db.city.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } })).map((r) => new City(r));
  }

  /** Mọi thành phố, chỉ id + tên, không sắp xếp (dựng bảng tra cứu theo tên). @returns {Promise<City[]>} */
  static async findAllCities(db = prisma) {
    return (await db.city.findMany({ select: { id: true, name: true } })).map((r) => new City(r));
  }

  /** Thành phố có tồn tại không (chỉ đọc `id`). @returns {Promise<boolean>} */
  static async cityExists(cityId, db = prisma) {
    return (await db.city.findUnique({ where: { id: cityId }, select: { id: true } })) !== null;
  }
}
