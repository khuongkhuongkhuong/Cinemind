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
}
