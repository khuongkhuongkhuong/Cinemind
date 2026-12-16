import { prisma } from '../config/prisma.js';

/**
 * Thực thể ChatSession (phiên trò chuyện với trợ lý AI): dữ liệu một dòng bảng ChatSession + hàm nghiệp vụ thuần.
 * Các trường: id, userId, status (ACTIVE | CLOSED), state (JSON: pendingAction, currentOrderId), createdAt, lastActiveAt.
 */
export class ChatSession {
  /** @param {object} data các trường của bảng ChatSession */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Phiên có phải của `userId` không? (userId luôn lấy từ token)
   * @param {string} userId
   * @returns {boolean}
   */
  isOwnedBy(userId) {
    return this.userId === userId;
  }

  /**
   * Phiên còn mở không (chưa đóng)?
   * @returns {boolean}
   */
  isActive() {
    return this.status === 'ACTIVE';
  }

  /**
   * Trạng thái phiên dạng object (cột JSON có thể rỗng / sai kiểu thì coi là `{}`).
   * @returns {{ pendingAction?: object|null, currentOrderId?: string }}
   */
  getState() {
    return this.state && typeof this.state === 'object' ? this.state : {};
  }

  /**
   * Việc đang chờ khách xác nhận. `actionId` (nếu có) phải khớp; `now` (nếu có) thì việc phải còn hạn.
   * `confirm` chỉ truyền `actionId` (việc hết hạn vẫn phải được GỠ rồi mới báo lỗi); `getSession` chỉ truyền `now`.
   * @param {{ actionId?: string, now?: Date }} [filter]
   * @returns {{ actionId: string, tool: string, summary: string, expiresAt: string|Date, input: object }|null}
   */
  getPendingAction({ actionId, now } = {}) {
    const pending = this.getState().pendingAction;
    if (!pending) return null;
    if (actionId !== undefined && pending.actionId !== actionId) return null;
    if (now && new Date(pending.expiresAt) <= now) return null;
    return pending;
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG ChatSession (docs/04 v1.34). Tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /** @returns {Promise<ChatSession|null>} */
  static async getSessionById(sessionId, db = prisma) {
    const row = await db.chatSession.findUnique({ where: { id: sessionId } });
    return row && new ChatSession(row);
  }

  /** Mở phiên trò chuyện mới của một user (trạng thái ACTIVE, state rỗng theo schema). */
  static async insertSession(userId, db = prisma) {
    return new ChatSession(await db.chatSession.create({ data: { userId } }));
  }

  /**
   * Ghi lại trạng thái phiên (việc chờ xác nhận, đơn đang giữ…) và thời điểm hoạt động.
   * @returns {Promise<number>} số phiên đã cập nhật
   */
  static async updateSessionState({ sessionId, state, lastActiveAt }, db = prisma) {
    return (await db.chatSession.updateMany({ where: { id: sessionId }, data: { state, ...(lastActiveAt && { lastActiveAt }) } })).count;
  }

  /**
   * ⭐ "Nhận phần" việc chờ xác nhận bằng MỘT câu cập nhật có điều kiện: chỉ ghi khi `lastActiveAt` còn đúng giá trị đã đọc.
   * 10 request xác nhận song song thì chỉ một request có count = 1 và được thực thi thao tác; các request còn lại count = 0.
   * @param {{ sessionId: string, expectedLastActiveAt: Date, state: object, lastActiveAt: Date }} params
   * @returns {Promise<number>} 1 nếu nhận phần được, 0 nếu đã có request khác nhận trước
   */
  static async claimPendingAction({ sessionId, expectedLastActiveAt, state, lastActiveAt }, db = prisma) {
    return (await db.chatSession.updateMany({ where: { id: sessionId, lastActiveAt: expectedLastActiveAt }, data: { state, lastActiveAt } })).count;
  }

  /**
   * Đóng phiên (CLOSED) và ghi state mới (đã gỡ việc chờ).
   * @returns {Promise<number>} số phiên đã cập nhật
   */
  static async markSessionClosed({ sessionId, state }, db = prisma) {
    return (await db.chatSession.updateMany({ where: { id: sessionId }, data: { status: 'CLOSED', state } })).count;
  }
}
