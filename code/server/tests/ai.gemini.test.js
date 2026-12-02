// Bộ chuyển Gemini (ai/llm/gemini.js) và chọn nhà cung cấp (ai/llm/factory.js): dùng fetch GIẢ, không tốn token, không cần khóa.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
const { createGeminiLlm, toGeminiContents, toGeminiSchema, toGeminiTools, REFUSAL_TEXT } = await import('../src/ai/llm/gemini.js');
const { createConfiguredLlm } = await import('../src/ai/llm/factory.js');
const { toolSpecs } = await import('../src/ai/tools.js');
const { parseEnv } = await import('../src/config/env.js');

/** fetch giả: ghi lại yêu cầu, trả lần lượt các phản hồi (số = mã lỗi HTTP, object = nội dung 200). */
function fakeFetch(replies) {
  const calls = []; let i = 0;
  const impl = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const r = replies[i++];
    return typeof r === 'number' ? { ok: false, status: r, json: async () => ({ error: { message: 'chi tiết nội bộ không được lộ' } }) } : { ok: true, status: 200, json: async () => r };
  };
  return { calls, impl };
}
const llm = (replies, extra = {}) => { const f = fakeFetch(replies); return { f, llm: createGeminiLlm({ apiKey: 'khoa-gia', fetchImpl: f.impl, sleep: async () => {}, ...extra }) }; };
const answer = (parts, extra = {}) => ({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', ...extra }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 } });
const TOOL = { name: 'list_combos', description: 'Danh sách combo', inputSchema: { type: 'object', properties: {}, additionalProperties: false } };
const ARGS = { system: 'Bạn là trợ lý', messages: [{ role: 'user', content: 'chào' }], tools: [TOOL], maxTokens: 256 };

test('toGeminiSchema: kiểu viết HOA, bỏ từ khóa Gemini không nhận (additionalProperties, $schema, uuid), giữ giới hạn và mô tả', () => {
  const out = toGeminiSchema({
    $schema: 'http://json-schema.org/draft-07/schema#', type: 'object', additionalProperties: false, required: ['showtimeId'],
    properties: {
      showtimeId: { type: 'string', format: 'uuid', description: 'id suất', pattern: '^x' },
      quantity: { type: 'integer', minimum: 1, maximum: 8 },
      seatType: { type: 'string', enum: ['STANDARD', 'COUPLE'] },
      seatIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 8 },
      note: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    },
  });
  assert.deepEqual(out, {
    type: 'OBJECT', required: ['showtimeId'],
    properties: {
      showtimeId: { type: 'STRING', description: 'id suất' },
      quantity: { type: 'INTEGER', minimum: 1, maximum: 8 },
      seatType: { type: 'STRING', enum: ['STANDARD', 'COUPLE'] },
      seatIds: { type: 'ARRAY', items: { type: 'STRING' }, minItems: 1, maxItems: 8 },
      note: { type: 'STRING', nullable: true },
    },
  });
});

test('⭐ cả 14 công cụ thật của hệ thống đổi sang lược đồ Gemini hợp lệ (chỉ còn từ khóa được hỗ trợ)', () => {
  const allowed = new Set(['type', 'format', 'description', 'enum', 'required', 'minimum', 'maximum', 'minItems', 'maxItems', 'minLength', 'maxLength', 'nullable', 'properties', 'items']);
  const walk = (schema, path) => {
    for (const key of Object.keys(schema)) assert.ok(allowed.has(key), `${path}: từ khóa không hỗ trợ "${key}"`);
    assert.match(schema.type, /^(OBJECT|STRING|INTEGER|NUMBER|BOOLEAN|ARRAY)$/, `${path}: kiểu ${schema.type}`);
    for (const [k, v] of Object.entries(schema.properties ?? {})) walk(v, `${path}.${k}`);
    if (schema.items) walk(schema.items, `${path}[]`);
  };
  const specs = toolSpecs();
  const [{ functionDeclarations }] = toGeminiTools(specs);
  assert.equal(functionDeclarations.length, 14);
  for (const d of functionDeclarations) { assert.ok(d.description?.length > 10, d.name); if (d.parameters) walk(d.parameters, d.name); }
});

test('toGeminiTools: công cụ không tham số thì không gửi `parameters` (Gemini từ chối OBJECT rỗng)', () => {
  const [{ functionDeclarations }] = toGeminiTools([TOOL]);
  assert.deepEqual(functionDeclarations, [{ name: 'list_combos', description: 'Danh sách combo' }]);
  assert.equal(toGeminiTools([]), undefined);
});

test('toGeminiContents: assistant -> model (text + functionCall); kết quả công cụ LIỀN NHAU gộp vào MỘT tin user; chữ ký suy nghĩ đi theo id', () => {
  const out = toGeminiContents([
    { role: 'user', content: 'combo và suất?' },
    { role: 'assistant', content: 'để mình tra', toolCalls: [{ id: 'call_a|SIG123', name: 'list_combos', input: {} }, { id: 'call_b', name: 'find_showtimes', input: { date: '2026-12-02' } }] },
    { role: 'tool', toolCallId: 'call_a|SIG123', name: 'list_combos', content: '[{"name":"Solo"}]' },
    { role: 'tool', toolCallId: 'call_b', name: 'find_showtimes', content: 'không phải JSON' },
    { role: 'assistant', content: 'xong' },
  ]);
  assert.equal(out.length, 4);
  assert.deepEqual(out[1], { role: 'model', parts: [{ text: 'để mình tra' }, { functionCall: { name: 'list_combos', args: {} }, thoughtSignature: 'SIG123' }, { functionCall: { name: 'find_showtimes', args: { date: '2026-12-02' } } }] });
  assert.deepEqual(out[2], { role: 'user', parts: [{ functionResponse: { name: 'list_combos', response: { result: [{ name: 'Solo' }] } } }, { functionResponse: { name: 'find_showtimes', response: { result: 'không phải JSON' } } }] });
  assert.deepEqual(out[3], { role: 'model', parts: [{ text: 'xong' }] });
  assert.throws(() => toGeminiContents([{ role: 'system', content: 'x' }]), /không hỗ trợ/);
});

test('complete: gửi đúng địa chỉ, khóa nằm trong HEADER (không trong URL), có systemInstruction, tools, giới hạn token', async () => {
  const { f, llm: g } = llm([answer([{ text: 'Xin chào!' }])]);
  const r = await g.complete(ARGS);
  const [call] = f.calls;
  assert.equal(call.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent');
  assert.ok(!call.url.includes('khoa-gia'));
  assert.equal(call.headers['x-goog-api-key'], 'khoa-gia');
  assert.deepEqual(call.body.systemInstruction, { parts: [{ text: 'Bạn là trợ lý' }] });
  assert.deepEqual(call.body.generationConfig, { maxOutputTokens: 256 });
  assert.equal(call.body.tools[0].functionDeclarations[0].name, 'list_combos');
  assert.deepEqual(r, { text: 'Xin chào!', toolCalls: [], usage: { inputTokens: 100, outputTokens: 20 } });
});

test('complete: lời gọi công cụ -> toolCalls có id duy nhất (kèm chữ ký nếu có); phần "suy nghĩ" không lẫn vào câu trả lời', async () => {
  const { llm: g } = llm([answer([{ text: 'nghĩ...', thought: true }, { functionCall: { name: 'list_combos', args: { limit: 3 } }, thoughtSignature: 'S1' }, { functionCall: { name: 'list_combos' } }])]);
  const r = await g.complete(ARGS);
  assert.equal(r.text, '');
  assert.deepEqual(r.toolCalls.map((c) => [c.name, c.input]), [['list_combos', { limit: 3 }], ['list_combos', {}]]);
  assert.match(r.toolCalls[0].id, /^call_[0-9a-f]{8}\|S1$/);
  assert.notEqual(r.toolCalls[0].id.split('|')[0], r.toolCalls[1].id);
});

test('⭐ chặn an toàn -> trả lời lịch sự, không ném lỗi; bị cắt giữa lời gọi công cụ -> ném lỗi (KHÔNG chạy tham số dở dang)', async () => {
  const blocked = await llm([{ promptFeedback: { blockReason: 'SAFETY' }, usageMetadata: {} }]).llm.complete(ARGS);
  assert.deepEqual([blocked.text, blocked.toolCalls], [REFUSAL_TEXT, []]);
  const cut = await llm([{ candidates: [{ finishReason: 'SAFETY' }] }]).llm.complete(ARGS);
  assert.equal(cut.text, REFUSAL_TEXT);
  await assert.rejects(llm([answer([{ functionCall: { name: 'list_combos', args: { limit: 3 } } }], { finishReason: 'MAX_TOKENS' })]).llm.complete(ARGS), /LLM_TRUNCATED_TOOL_CALL/);
});

test('⭐ lỗi HTTP: thử lại MỘT lần với 429 / 503; lỗi khác không thử lại; thông báo lỗi không lộ thân phản hồi hay khóa', async () => {
  const slept = [];
  const retry = llm([429, answer([{ text: 'ok' }])], { sleep: async (ms) => { slept.push(ms); } });
  assert.equal((await retry.llm.complete(ARGS)).text, 'ok');
  assert.equal(retry.f.calls.length, 2);
  assert.deepEqual(slept, [1500]);

  const twice = llm([503, 503]);
  await assert.rejects(twice.llm.complete(ARGS), (e) => e.message === 'GEMINI_HTTP_503' && !/khoa-gia|nội bộ/.test(e.message));
  assert.equal(twice.f.calls.length, 2);
  const bad = llm([400, answer([])]);
  await assert.rejects(bad.llm.complete(ARGS), /GEMINI_HTTP_400/);
  assert.equal(bad.f.calls.length, 1);
});

test('chọn nhà cung cấp: AI_PROVIDER nếu có; không thì theo khóa (ưu tiên Anthropic); thiếu khóa của bên được chọn = tắt; nhãn không chứa khóa', () => {
  const base = { AI_MODEL: 'claude-sonnet-5-5', AI_EFFORT: 'low', AI_REFUSAL_FALLBACK: true, GEMINI_MODEL: 'gemini-flash-lite-latest' };
  assert.equal(createConfiguredLlm(base), null);
  assert.match(createConfiguredLlm({ ...base, GEMINI_API_KEY: 'g-secret' }).label, /^Gemini, mô hình gemini-flash-lite-latest$/);
  assert.match(createConfiguredLlm({ ...base, ANTHROPIC_API_KEY: 'a-secret' }).label, /^Anthropic/);
  assert.match(createConfiguredLlm({ ...base, ANTHROPIC_API_KEY: 'a-secret', GEMINI_API_KEY: 'g-secret' }).label, /^Anthropic/);
  assert.match(createConfiguredLlm({ ...base, ANTHROPIC_API_KEY: 'a-secret', GEMINI_API_KEY: 'g-secret', AI_PROVIDER: 'gemini' }).label, /^Gemini/);
  assert.equal(createConfiguredLlm({ ...base, GEMINI_API_KEY: 'g-secret', AI_PROVIDER: 'anthropic' }), null);
  for (const env of [{ ANTHROPIC_API_KEY: 'a-secret' }, { GEMINI_API_KEY: 'g-secret' }]) assert.doesNotMatch(createConfiguredLlm({ ...base, ...env }).label, /secret/);
});

test('cấu hình: AI_PROVIDER chỉ nhận anthropic / gemini; GEMINI_MODEL có mặc định', () => {
  const BASE = { DATABASE_URL: 'x', JWT_ACCESS_SECRET: 'x'.repeat(16), JWT_REFRESH_SECRET: 'y'.repeat(16) };
  const ok = parseEnv({ ...BASE, GEMINI_API_KEY: 'k', AI_PROVIDER: 'gemini' });
  assert.deepEqual([ok.success, ok.data.GEMINI_MODEL, ok.data.AI_PROVIDER], [true, 'gemini-flash-lite-latest', 'gemini']);
  assert.equal(parseEnv({ ...BASE, AI_PROVIDER: 'openai' }).success, false);
});
