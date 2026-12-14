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
}
