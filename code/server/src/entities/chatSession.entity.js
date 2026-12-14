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
}
