import { prisma } from '../config/prisma.js';

/**
 * Thực thể User (người dùng): dữ liệu một dòng bảng User + hàm nghiệp vụ thuần.
 * Các trường: id, email, passwordHash, fullName, phone, role (USER | STAFF | ADMIN), points, isActive, emailVerifiedAt, createdAt.
 *
 * ⚠ `passwordHash` chỉ để service kiểm mật khẩu. `toJSON()` và `toPublicUser()` KHÔNG BAO GIỜ chứa nó,
 * nên lỡ `res.json(user)` cũng không lộ.
 */
export class User {
  /** @param {object} data các trường của bảng User */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Email đã xác minh chưa (BR-40)?
   * @returns {boolean}
   */
  isEmailVerified() {
    return Boolean(this.emailVerifiedAt);
  }

  /**
   * Tài khoản còn được đăng nhập / dùng không (chưa bị khóa)?
   * @returns {boolean}
   */
  canLogin() {
    return this.isActive;
  }

  /**
   * Chỉ các trường an toàn trả ra ngoài — tuyệt đối không có passwordHash.
   * @returns {{ id: string, email: string, fullName: string, phone: string|null, role: string, points: number, emailVerified: boolean }}
   */
  toPublicUser() {
    return {
      id: this.id, email: this.email, fullName: this.fullName, phone: this.phone, role: this.role, points: this.points,
      emailVerified: this.isEmailVerified(),
    };
  }

  /**
   * Khi bị `JSON.stringify` / `res.json`: chỉ trả bản công khai.
   * @returns {ReturnType<User['toPublicUser']>}
   */
  toJSON() {
    return this.toPublicUser();
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG User (docs/04 v1.34). Tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /**
   * Người dùng theo email (đăng nhập).
   * @param {string} email
   * @returns {Promise<User|null>} dòng User (có passwordHash — chỉ dùng nội bộ để kiểm mật khẩu, không trả ra ngoài), hoặc null
   */
  static async findUserByEmail(email, db = prisma) {
    const row = await db.user.findUnique({ where: { email } });
    return row && new User(row);
  }

  /**
   * Người dùng theo id.
   * @param {string} userId
   * @returns {Promise<User|null>} dòng User hoặc null
   */
  static async getUserById(userId, db = prisma) {
    const row = await db.user.findUnique({ where: { id: userId } });
    return row && new User(row);
  }

  /**
   * Tạo người dùng mới. Không kiểm tra trùng email trước: UNIQUE(email) là trọng tài, lỗi Prisma P2002 đi xuyên ra ngoài
   * để người gọi (auth.register) dịch sang EMAIL_EXISTS.
   * @param {{ email: string, passwordHash: string, fullName: string, phone: string|null, emailVerifiedAt?: Date|null }} data
   *   Không gửi `emailVerifiedAt` = coi như đã xác minh (mặc định của cột); đăng ký công khai PHẢI gửi `null`.
   * @returns {Promise<User>} User vừa tạo
   */
  static async createUser(data, db = prisma) {
    return new User(await db.user.create({ data }));
  }

  /**
   * Cập nhật các trường của một người dùng theo id (hồ sơ cá nhân). Chỉ đổi các trường có trong `data`.
   * @param {string} userId
   * @param {object} data
   * @returns {Promise<User>} User sau khi cập nhật
   */
  static async updateUserById(userId, data, db = prisma) {
    return new User(await db.user.update({ where: { id: userId }, data }));
  }

  /**
   * Ghi mật khẩu đã băm mới. Gọi trong transaction của auth (đổi mật khẩu kèm thu hồi refresh token).
   * @param {{ userId: string, passwordHash: string }} params
   * @returns {Promise<number>} số người dùng đã cập nhật
   */
  static async setPassword({ userId, passwordHash }, db = prisma) {
    return (await db.user.updateMany({ where: { id: userId }, data: { passwordHash } })).count;
  }

  /**
   * Đánh dấu email đã xác minh (đã xác minh rồi thì giữ nguyên thời điểm cũ).
   * @param {{ userId: string, now?: Date }} params
   * @returns {Promise<number>} số người dùng đã cập nhật (0 nếu đã xác minh từ trước)
   */
  static async markEmailVerified({ userId, now = new Date() }, db = prisma) {
    return (await db.user.updateMany({ where: { id: userId, emailVerifiedAt: null }, data: { emailVerifiedAt: now } })).count;
  }

  /**
   * Cộng điểm thưởng (BR-25) bằng `increment` nguyên tử của CSDL. Gọi trong transaction thanh toán (truyền `tx`).
   * @param {{ userId: string, points: number }} params
   * @returns {Promise<number>} số dòng đã cập nhật
   */
  static async addPoints({ userId, points }, db = prisma) {
    return (await db.user.updateMany({ where: { id: userId }, data: { points: { increment: points } } })).count;
  }

  /**
   * Vai trò và trạng thái HIỆN TẠI của tài khoản trong DB (không tin vai trò ghi trong access token).
   * @param {{ userId: string }} params
   * @returns {Promise<{ role: string, isActive: boolean } | null>} null nếu tài khoản không còn tồn tại
   */
  static async getAccountState({ userId }, db = prisma) {
    return db.user.findUnique({ where: { id: userId }, select: { role: true, isActive: true } });
  }
}
