import { prisma } from '../config/prisma.js';

/**
 * Thực thể EmailCode (mã 6 số gửi qua email, BR-41): dữ liệu một dòng bảng EmailCode + hàm nghiệp vụ thuần.
 * Các trường: id, userId, purpose (VERIFY_EMAIL | RESET_PASSWORD), codeHash, expiresAt, attempts, sentAt, sendCount, windowStart.
 *
 * ⚠ Các hàm chỉ ĐỌC / TÍNH. Việc tăng lượt nhập, thay mã, xóa mã vẫn là câu UPDATE / DELETE có điều kiện trong
 * emailCode.service (để DB làm trọng tài khi nhiều yêu cầu đến cùng lúc).
 */
export class EmailCode {
  static TTL_MS = 10 * 60_000; // mã hết hạn sau 10 phút
  static COOLDOWN_MS = 60_000; // hai lần cấp mã cách nhau ít nhất 60 giây
  static WINDOW_MS = 60 * 60_000; // cửa sổ đếm số mã đã cấp
  static MAX_PER_WINDOW = 5; // tối đa 5 mã mỗi cửa sổ
  static MAX_ATTEMPTS = 5; // tối đa 5 lượt nhập mỗi mã

  /** @param {object} data các trường của bảng EmailCode */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Còn mấy lượt nhập mã?
   * @returns {number}
   */
  attemptsLeft() {
    return Math.max(0, EmailCode.MAX_ATTEMPTS - this.attempts);
  }

  /**
   * Cửa sổ đếm số mã đã cấp đã sang cửa sổ mới chưa (thì được đếm lại từ 1)?
   * @param {Date} now
   * @returns {boolean}
   */
  isInNewWindow(now) {
    return now.getTime() - this.windowStart.getTime() >= EmailCode.WINDOW_MS;
  }

  /**
   * Còn phải chờ bao nhiêu ms nữa mới được xin mã mới (0 nếu đã được)?
   * @param {Date} now
   * @returns {number}
   */
  cooldownLeftMs(now) {
    return Math.max(0, this.sentAt.getTime() + EmailCode.COOLDOWN_MS - now.getTime());
  }

  /**
   * Đã qua 60 giây kể từ lần gửi trước, được xin mã mới chưa?
   * @param {Date} now
   * @returns {boolean}
   */
  canResend(now) {
    return this.cooldownLeftMs(now) === 0;
  }

  /**
   * Đã dùng hết số mã cho phép trong cửa sổ hiện tại chưa? (xin mã liên tục không cho đoán thêm vô hạn)
   * @param {Date} now
   * @returns {boolean}
   */
  isQuotaUsedUp(now) {
    return !this.isInNewWindow(now) && this.sendCount >= EmailCode.MAX_PER_WINDOW;
  }

  /**
   * Số ms còn lại của cửa sổ hiện tại (để báo `retryAfterSec` khi hết hạn mức).
   * @param {Date} now
   * @returns {number}
   */
  windowLeftMs(now) {
    return this.windowStart.getTime() + EmailCode.WINDOW_MS - now.getTime();
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG EmailCode (docs/04 v1.34). Các câu UPDATE / DELETE có điều kiện để DB làm trọng tài khi nhiều yêu cầu đến cùng lúc.
  // Tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /** @returns {Promise<EmailCode|null>} */
  static async findCode({ userId, purpose }, db = prisma) {
    const row = await db.emailCode.findUnique({ where: { userId_purpose: { userId, purpose } } });
    return row && new EmailCode(row);
  }

  /** Ghi mã mới. UNIQUE(userId, purpose) trùng thì P2002 đi xuyên ra. @returns {Promise<number>} số mã đã ghi */
  static async insertCode(data, db = prisma) {
    return (await db.emailCode.createMany({ data: [data] })).count;
  }

  /**
   * Thay mã NẾU chưa ai thay từ lúc đọc (so `sentAt`).
   * @returns {Promise<number>}
   */
  static async replaceCode({ id, previousSentAt, data }, db = prisma) {
    return (await db.emailCode.updateMany({ where: { id, sentAt: previousSentAt }, data })).count;
  }

  /**
   * Tăng số lượt nhập NẾU mã còn hạn và còn lượt.
   * @returns {Promise<number>}
   */
  static async countAttempt({ userId, purpose, now }, db = prisma) {
    return (await db.emailCode.updateMany({
      where: { userId, purpose, expiresAt: { gt: now }, attempts: { lt: EmailCode.MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } },
    })).count;
  }

  /** @returns {Promise<number>} */
  static async deleteMatchingCode({ userId, purpose, codeHash }, db = prisma) {
    return (await db.emailCode.deleteMany({ where: { userId, purpose, codeHash } })).count;
  }

  /** Xóa mọi mã của một người dùng theo mục đích. */
  static async deleteCodes({ userId, purpose }, db = prisma) {
    return db.emailCode.deleteMany({ where: { userId, purpose } });
  }
}
