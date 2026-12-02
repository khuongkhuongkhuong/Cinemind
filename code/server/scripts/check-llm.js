// Kiểm tra nhanh trợ lý AI đã nối được với mô hình thật chưa (tốn một vài token). Chạy: npm run ai:check
// Gửi một câu hỏi ngắn kèm một công cụ giả; in kết quả. KHÔNG bao giờ in khóa API.
import { env } from '../src/config/env.js';
import { createConfiguredLlm } from '../src/ai/llm/factory.js';

const ai = createConfiguredLlm(env);
if (!ai) {
  console.error('Chưa có khóa: thêm ANTHROPIC_API_KEY hoặc GEMINI_API_KEY vào code/server/.env (xem .env.example).');
  process.exit(1);
}
console.log(`Đang thử: ${ai.label}`);
const tools = [{
  name: 'list_combos', description: 'Danh sách combo bắp nước đang bán của rạp',
  inputSchema: { type: 'object', properties: { limit: { type: 'integer', description: 'Số combo tối đa', minimum: 1, maximum: 10 } }, additionalProperties: false },
}];
try {
  const started = Date.now();
  const first = await ai.llm.complete({ system: 'Bạn là trợ lý đặt vé xem phim Cinemind. Trả lời ngắn gọn bằng tiếng Việt.', messages: [{ role: 'user', content: 'Rạp đang bán combo gì vậy?' }], tools, maxTokens: 300 });
  console.log(`Lượt 1 (${Date.now() - started} ms): gọi công cụ: ${first.toolCalls.map((c) => `${c.name}(${JSON.stringify(c.input)})`).join(', ') || 'không'}; chữ: ${first.text || '(trống)'}; token vào / ra: ${first.usage?.inputTokens} / ${first.usage?.outputTokens}`);
  if (first.toolCalls.length === 0) { console.log('Mô hình không gọi công cụ: thử lại hoặc đổi mô hình (AI_MODEL / GEMINI_MODEL).'); process.exit(0); }
  const call = first.toolCalls[0];
  const second = await ai.llm.complete({
    system: 'Bạn là trợ lý đặt vé xem phim Cinemind. Trả lời ngắn gọn bằng tiếng Việt.',
    messages: [
      { role: 'user', content: 'Rạp đang bán combo gì vậy?' },
      { role: 'assistant', content: first.text, toolCalls: first.toolCalls },
      { role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify([{ name: 'Combo Đôi', price: 99000 }, { name: 'Combo Solo', price: 69000 }]) },
    ],
    tools, maxTokens: 300,
  });
  console.log(`Lượt 2: ${second.text || '(trống)'}`);
  console.log(second.text ? 'OK: gọi công cụ hai lượt chạy được.' : 'Cảnh báo: lượt 2 không có chữ.');
} catch (error) {
  console.error(`Lỗi: ${error.name ?? 'Error'}: ${String(error.message).replaceAll(env.ANTHROPIC_API_KEY ?? '\u0000', '***').replaceAll(env.GEMINI_API_KEY ?? '\u0000', '***')}`);
  process.exit(1);
}
