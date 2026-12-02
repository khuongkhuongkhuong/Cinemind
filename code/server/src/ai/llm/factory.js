import { createAnthropicLlm } from './anthropic.js';
import { createGeminiLlm } from './gemini.js';

/**
 * Chọn nhà cung cấp LLM theo cấu hình: `AI_PROVIDER` nếu có; không thì lấy bên nào có khóa (ưu tiên Anthropic).
 * Khóa chỉ được đọc ở đây và trong config/env.js; không bao giờ đưa vào `label` (được in ra log khởi động).
 * @param {object} env cấu hình đã kiểm tra (config/env.js)
 * @returns {{ llm: { complete: Function }, label: string } | null} null nếu không có khóa nào: trợ lý TẮT, phần còn lại vẫn chạy
 */
export function createConfiguredLlm(env) {
  const provider = env.AI_PROVIDER ?? (env.ANTHROPIC_API_KEY ? 'anthropic' : env.GEMINI_API_KEY ? 'gemini' : null);
  if (provider === 'anthropic' && env.ANTHROPIC_API_KEY) {
    return {
      llm: createAnthropicLlm({ apiKey: env.ANTHROPIC_API_KEY, model: env.AI_MODEL, effort: env.AI_EFFORT, refusalFallback: env.AI_REFUSAL_FALLBACK }),
      label: `Anthropic, mô hình ${env.AI_MODEL}, effort ${env.AI_EFFORT}`,
    };
  }
  if (provider === 'gemini' && env.GEMINI_API_KEY) {
    return { llm: createGeminiLlm({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL }), label: `Gemini, mô hình ${env.GEMINI_MODEL}` };
  }
  return null; // chọn nhà cung cấp nào mà thiếu khóa của nó cũng coi như chưa cấu hình
}
