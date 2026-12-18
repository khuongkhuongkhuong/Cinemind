import { prisma } from '../config/prisma.js';

/** Các trường banner trả cho trang quản trị. */
const ADMIN_SELECT = { id: true, title: true, imageUrl: true, linkUrl: true, sortOrder: true, isActive: true, startAt: true, endAt: true };

/**
 * Thực thể Banner (banner quảng cáo): dữ liệu một dòng bảng Banner + hàm đọc/ghi bảng của chính nó (docs/04 mục 5.2, v1.34).
 * Các trường: id, title, imageUrl, linkUrl, sortOrder, isActive, startAt, endAt.
 */
export class Banner {
  /** @param {object} data các trường của bảng Banner (tùy `select`) */
  constructor(data) {
    Object.assign(this, data);
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG Banner (docs/04 v1.34). Mỗi hàm MỘT thao tác; tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /** Banner ĐANG HOẠT ĐỘNG và nằm trong khung thời gian hiển thị (nếu có), theo thứ tự hiển thị. @param {Date} now @returns {Promise<Banner[]>} */
  static async listActiveBanners(now, db = prisma) {
    return (await db.banner.findMany({
      where: {
        isActive: true,
        AND: [
          { OR: [{ startAt: null }, { startAt: { lte: now } }] },
          { OR: [{ endAt: null }, { endAt: { gte: now } }] },
        ],
      },
      select: { id: true, title: true, imageUrl: true, linkUrl: true },
      orderBy: { sortOrder: 'asc' },
    })).map((r) => new Banner(r));
  }

  /** Mọi banner (kể cả đang tắt / hết hạn) cho trang quản trị, theo thứ tự hiển thị. @returns {Promise<Banner[]>} */
  static async listAllBanners(db = prisma) {
    return (await db.banner.findMany({ select: ADMIN_SELECT, orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }] })).map((r) => new Banner(r));
  }

  /** Thêm banner. @returns {Promise<Banner>} */
  static async insertBanner(data, db = prisma) {
    return new Banner(await db.banner.create({ data, select: ADMIN_SELECT }));
  }

  /** @returns {Promise<Banner|null>} dòng đầy đủ */
  static async getBannerById(bannerId, db = prisma) {
    const row = await db.banner.findUnique({ where: { id: bannerId } });
    return row && new Banner(row);
  }

  /** Sửa banner (service quyết định trường nào đổi). @returns {Promise<Banner>} */
  static async updateBannerById(bannerId, data, db = prisma) {
    return new Banner(await db.banner.update({ where: { id: bannerId }, data, select: ADMIN_SELECT }));
  }

  /** Xóa banner. Không có thì lỗi Prisma P2025 đi xuyên ra. */
  static async deleteBannerById(bannerId, db = prisma) {
    return db.banner.delete({ where: { id: bannerId } });
  }
}
