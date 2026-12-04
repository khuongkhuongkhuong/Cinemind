import { createGeminiLlm } from './gemini.js';

/**
 * Nối trợ lý AI với mô hình thật (Gemini) khi có khóa. Khóa chỉ được đọc ở đây, trong config/env.js và server.js;
 * không bao giờ đưa vào `label` (được in ra log khởi động).
 * @param {object} env cấu hình đã kiểm tra (config/env.js)
 * @returns {{ llm: { complete: Function }, label: string } | null} null nếu không có khóa: trợ lý TẮT, phần còn lại vẫn chạy
 */
export function createConfiguredLlm(env) {
  if (!env.GEMINI_API_KEY) return null;
  return { llm: createGeminiLlm({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL }), label: `Gemini, mô hình ${env.GEMINI_MODEL}` };
}
