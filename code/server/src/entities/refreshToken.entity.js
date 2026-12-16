import { prisma } from '../config/prisma.js';

/**
 * Thực thể RefreshToken (refresh token đã BĂM của một phiên đăng nhập): dữ liệu một dòng bảng + hàm đọc / ghi bảng.
 * Các trường: id, userId, tokenHash, expiresAt, revokedAt, createdAt. Không bao giờ lưu token gốc.
 */
export class RefreshToken {
  /** @param {object} data các trường của bảng RefreshToken */
  constructor(data) {
    Object.assign(this, data);
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG RefreshToken (docs/04 v1.34). Tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /**
   * Lưu refresh token (chỉ bản BĂM, không bao giờ lưu token gốc).
   * @returns {Promise<number>} số dòng đã ghi
   */
  static async insertRefreshToken({ userId, tokenHash, expiresAt }, db = prisma) {
    return (await db.refreshToken.createMany({ data: [{ userId, tokenHash, expiresAt }] })).count;
  }

  /**
   * ⭐ Thu hồi token NẾU còn hiệu lực (chưa thu hồi, chưa hết hạn) trong MỘT câu cập nhật có điều kiện:
   * hai request cùng lúc với cùng token thì chỉ một cái có count = 1 (mỗi refresh token dùng được đúng một lần).
   * @returns {Promise<number>} 1 nếu vừa thu hồi được, 0 nếu token không hợp lệ / đã bị dùng
   */
  static async revokeIfValid({ tokenHash, now }, db = prisma) {
    return (await db.refreshToken.updateMany({ where: { tokenHash, revokedAt: null, expiresAt: { gt: now } }, data: { revokedAt: now } })).count;
  }

  /**
   * @returns {Promise<RefreshToken|null>} bản ghi RefreshToken (không kèm user: user thuộc `user.service`)
   */
  static async findToken(tokenHash, db = prisma) {
    const row = await db.refreshToken.findUnique({ where: { tokenHash } });
    return row && new RefreshToken(row);
  }

  /**
   * Thu hồi một token (đăng xuất). Không có / đã thu hồi thì không làm gì.
   * @returns {Promise<number>} số dòng đã thu hồi
   */
  static async revokeToken({ tokenHash, now }, db = prisma) {
    return (await db.refreshToken.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt: now } })).count;
  }

  /**
   * Thu hồi MỌI token còn hiệu lực của một user (đăng xuất mọi thiết bị).
   * @returns {Promise<number>}
   */
  static async revokeAllOfUser({ userId, now }, db = prisma) {
    return (await db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } })).count;
  }
}
