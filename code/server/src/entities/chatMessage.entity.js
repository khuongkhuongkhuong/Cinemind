import { prisma } from '../config/prisma.js';

/**
 * Thực thể ChatMessage (một tin trong phiên chat): dữ liệu một dòng bảng ChatMessage + hàm nghiệp vụ thuần.
 * Các trường: id, sessionId, role (USER | ASSISTANT | TOOL), content, toolName, toolInput, toolOutput, createdAt.
 */
export class ChatMessage {
  /** @param {object} data các trường của bảng ChatMessage */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Đổi sang tin theo giao diện LLM (xem ai/llm/index.js): USER -> user; ASSISTANT -> assistant (kèm toolCalls nếu có);
   * TOOL -> tool (kèm callId đã lưu).
   * @returns {{ role: 'user'|'assistant'|'tool', content: string, toolCalls?: object[], toolCallId?: string, name?: string }}
   */
  toLlmMessage() {
    if (this.role === 'USER') return { role: 'user', content: this.content };
    if (this.role === 'ASSISTANT') {
      return { role: 'assistant', content: this.content, ...(this.toolInput?.calls && { toolCalls: this.toolInput.calls }) };
    }
    return { role: 'tool', toolCallId: this.toolInput?.callId, name: this.toolName, content: this.content };
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG ChatMessage (docs/04 v1.34). Tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /** `take` tin MỚI NHẤT của phiên, theo thứ tự mới -> cũ (service đảo lại thành cũ -> mới). @returns {Promise<ChatMessage[]>} */
  static async getRecentMessages({ sessionId, take }, db = prisma) {
    return (await db.chatMessage.findMany({ where: { sessionId }, orderBy: { createdAt: 'desc' }, take })).map((r) => new ChatMessage(r));
  }

  /** Thời điểm của tin mới nhất (để tin kế tiếp luôn SAU nó). @returns {Promise<{ createdAt: Date }|null>} */
  static async getLastMessage(sessionId, db = prisma) {
    const row = await db.chatMessage.findFirst({ where: { sessionId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    return row && new ChatMessage(row);
  }

  /**
   * Ghi nhiều tin trong MỘT câu lệnh (tin của khách, các lượt gọi tool, câu trả lời).
   * @returns {Promise<number>} số tin đã ghi
   */
  static async insertMessages(rows, db = prisma) {
    return (await db.chatMessage.createMany({ data: rows })).count;
  }

  /**
   * Ghi một tin. @param {{ sessionId: string, role: string, content: string, createdAt: Date }} data
   * @returns {Promise<number>} số tin đã ghi
   */
  static async insertMessage(data, db = prisma) {
    return (await db.chatMessage.createMany({ data: [data] })).count;
  }

  /** Chỉ các tin KHÁCH nhìn thấy (USER và ASSISTANT; lượt gọi tool ẩn), cũ -> mới. @returns {Promise<ChatMessage[]>} */
  static async listVisibleMessages(sessionId, db = prisma) {
    return (await db.chatMessage.findMany({ where: { sessionId, role: { in: ['USER', 'ASSISTANT'] } }, orderBy: { createdAt: 'asc' } })).map((r) => new ChatMessage(r));
  }
}
