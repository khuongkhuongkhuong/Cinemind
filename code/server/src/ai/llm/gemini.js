/**
 * Bộ chuyển (adapter) Google Gemini cho giao diện LLM trung lập (xem `llm/index.js`): `complete({ system, messages, tools, maxTokens })`.
 * Gọi thẳng REST `generateContent` bằng `fetch` (không thêm thư viện). Vòng lặp công cụ vẫn do `ai/agent.js` điều khiển: module này chỉ
 * dịch qua lại giữa hai dạng tin nhắn và gọi API, nên mọi bảo đảm an toàn (tool ghi chỉ tạo đề xuất chờ xác nhận...) giữ nguyên.
 *
 * ⚠️ Viết theo tài liệu `generateContent` và kiểm bằng `fetch` GIẢ; chưa chạy với khóa thật. Có khóa rồi hãy chạy `npm run ai:check`
 * để xác nhận tên mô hình và định dạng yêu cầu trước khi demo.
 */

import { randomUUID } from 'node:crypto';

export const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest'; // bí danh trỏ bản Flash Lite mới nhất: nhanh (< 1 giây). "gemini-flash-latest" thử ngày 02/12/2026 bị quá tải / chậm; đổi bằng GEMINI_MODEL
export const REFUSAL_TEXT = 'Mình không thể hỗ trợ yêu cầu này. Bạn thử diễn đạt khác, hoặc đặt vé trực tiếp trên trang nhé.';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const SIGNATURE_SEPARATOR = '|';
const RETRY_STATUSES = new Set([429, 500, 503]); // quá tải / hết hạn mức tạm thời: thử lại một lần

// Gemini chỉ nhận một phần của JSON Schema (OpenAPI). Giữ các từ khóa được hỗ trợ, bỏ phần còn lại (additionalProperties, $schema, uuid...).
const KEEP = ['description', 'enum', 'required', 'minimum', 'maximum', 'minItems', 'maxItems', 'minLength', 'maxLength', 'nullable'];
const TYPES = { object: 'OBJECT', string: 'STRING', integer: 'INTEGER', number: 'NUMBER', boolean: 'BOOLEAN', array: 'ARRAY' };

/** JSON Schema của công cụ -> lược đồ Gemini (tên kiểu viết HOA, bỏ từ khóa không được hỗ trợ). */
export function toGeminiSchema(schema) {
  if (!schema || typeof schema !== 'object') return { type: 'STRING' };
  const variants = schema.anyOf ?? schema.oneOf;
  if (variants) { // "X hoặc null" (zod .nullable()) -> X + nullable
    const real = variants.filter((v) => v.type !== 'null');
    return { ...toGeminiSchema(real[0] ?? {}), ...(real.length < variants.length && { nullable: true }) };
  }
  const out = {};
  const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== 'null') : schema.type;
  if (type) out.type = TYPES[type] ?? 'STRING';
  if (Array.isArray(schema.type) && schema.type.includes('null')) out.nullable = true;
  for (const key of KEEP) if (schema[key] !== undefined) out[key] = schema[key];
  if (schema.format === 'date-time' || schema.format === 'enum') out.format = schema.format;
  if (schema.properties) out.properties = Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, toGeminiSchema(v)]));
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (out.type === 'OBJECT' && !out.properties) out.properties = {};
  return out;
}

/** Công cụ nội bộ `{ name, description, inputSchema }` -> một khối `functionDeclarations`. Công cụ không tham số thì bỏ `parameters`. */
export function toGeminiTools(tools) {
  if (!tools.length) return undefined;
  return [{
    functionDeclarations: tools.map((t) => {
      const parameters = toGeminiSchema(t.inputSchema);
      return { name: t.name, description: t.description, ...(Object.keys(parameters.properties ?? {}).length > 0 && { parameters }) };
    }),
  }];
}

// Với mô hình có "thought signature" (Gemini 3), chữ ký của lời gọi công cụ phải được gửi lại nguyên vẹn ở lượt sau.
// Giao diện LLM chỉ có `id` cho mỗi lời gọi nên chữ ký được giấu sau dấu `|` trong id (id chỉ là chuỗi bất kỳ, được lưu và trả lại nguyên).
const splitId = (id) => { const i = String(id).indexOf(SIGNATURE_SEPARATOR); return i < 0 ? [id, undefined] : [id.slice(0, i), id.slice(i + 1)]; };

const asObject = (content) => {
  try { const value = JSON.parse(content); return value && typeof value === 'object' && !Array.isArray(value) ? value : { result: value }; } catch { return { result: content }; }
};

/**
 * Tin nhắn nội bộ -> `contents` của Gemini. Vai trò: `user` / `model`; kết quả công cụ là phần `functionResponse` trong tin `user`.
 * Các tin `tool` liền nhau (một lượt gọi song song) gộp vào MỘT tin `user`.
 */
export function toGeminiContents(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({ role: 'user', parts: [{ text: m.content }] });
    } else if (m.role === 'assistant') {
      const parts = [];
      if (m.content) parts.push({ text: m.content });
      for (const call of m.toolCalls ?? []) {
        const [, signature] = splitId(call.id);
        parts.push({ functionCall: { name: call.name, args: call.input ?? {} }, ...(signature && { thoughtSignature: signature }) });
      }
      if (parts.length === 0) parts.push({ text: '' });
      out.push({ role: 'model', parts });
    } else if (m.role === 'tool') {
      const part = { functionResponse: { name: m.name, response: asObject(m.content) } };
      const last = out.at(-1);
      if (last?.role === 'user' && last.parts.every((p) => p.functionResponse)) last.parts.push(part);
      else out.push({ role: 'user', parts: [part] });
    } else {
      throw new Error(`Vai trò tin nhắn không hỗ trợ: ${m.role}`);
    }
  }
  return out;
}

/**
 * Tạo LLM chạy bằng Gemini.
 * @param {{ apiKey?: string, model?: string, fetchImpl?: typeof fetch, timeoutMs?: number, sleep?: (ms: number) => Promise<void> }} [options]
 *   `fetchImpl` / `sleep`: tiêm khi kiểm thử (không gọi mạng, không chờ thật).
 * @returns {{ complete: (args: { system: string, messages: object[], tools: object[], maxTokens: number }) =>
 *   Promise<{ text: string, toolCalls: Array<{ id: string, name: string, input: object }>, usage: { inputTokens: number, outputTokens: number } }> }}
 */
export function createGeminiLlm({
  apiKey, model = DEFAULT_GEMINI_MODEL, fetchImpl = fetch, timeoutMs = 30_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
} = {}) {
  const url = `${ENDPOINT}/${encodeURIComponent(model)}:generateContent`;

  async function post(body) {
    for (let attempt = 1; ; attempt++) {
      // Khóa đi trong header (không nằm trong URL) để không lọt vào log / thông báo lỗi.
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) return response.json();
      if (attempt === 1 && RETRY_STATUSES.has(response.status)) { await sleep(1500); continue; }
      // Chỉ đưa mã trạng thái vào lỗi: thân phản hồi có thể chứa thông tin không nên lộ. Lớp trên đổi thành AI_UNAVAILABLE.
      throw new Error(`GEMINI_HTTP_${response.status}`);
    }
  }

  return {
    async complete({ system, messages, tools, maxTokens }) {
      const declarations = toGeminiTools(tools);
      const data = await post({
        systemInstruction: { parts: [{ text: system }] },
        contents: toGeminiContents(messages),
        ...(declarations && { tools: declarations }),
        generationConfig: { maxOutputTokens: maxTokens },
      });
      const usage = { inputTokens: data.usageMetadata?.promptTokenCount ?? 0, outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0 };
      const candidate = data.candidates?.[0];
      // Bị bộ lọc an toàn chặn (cả yêu cầu lẫn câu trả lời): trả lời lịch sự, không ném lỗi.
      if (data.promptFeedback?.blockReason || (!candidate?.content && ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'RECITATION'].includes(candidate?.finishReason))) {
        return { text: REFUSAL_TEXT, toolCalls: [], usage };
      }
      const parts = candidate?.content?.parts ?? [];
      const text = parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('');
      const toolCalls = parts.filter((p) => p.functionCall).map((p) => ({
        id: `call_${randomUUID().slice(0, 8)}${p.thoughtSignature ? `${SIGNATURE_SEPARATOR}${p.thoughtSignature}` : ''}`,
        name: p.functionCall.name,
        input: p.functionCall.args ?? {},
      }));
      // Bị cắt giữa chừng khi đang viết lời gọi công cụ: tham số có thể thiếu -> KHÔNG chạy.
      if (candidate?.finishReason === 'MAX_TOKENS' && toolCalls.length > 0) throw new Error('LLM_TRUNCATED_TOOL_CALL');
      return { text, toolCalls, usage };
    },
  };
}
