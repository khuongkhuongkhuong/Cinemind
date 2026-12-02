import { z } from 'zod';

// Kiểm tra biến môi trường ngay khi khởi động: thiếu/sai thì dừng luôn, không chờ tới lúc chạy mới lỗi.
const bool = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');

const schema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  // VNPay: tùy chọn khi phát triển (chưa có tài khoản sandbox); BẮT BUỘC ở production (xem superRefine bên dưới)
  VNP_TMN_CODE: z.string().optional(),
  VNP_HASH_SECRET: z.string().optional(),
  VNP_URL: z.string().optional(),
  VNP_RETURN_URL: z.string().optional(),
  // Cổng giả lập thanh toán (/dev/...) cho phép đánh dấu một đơn là ĐÃ TRẢ TIỀN mà không cần đăng nhập.
  // Phải được bật CÓ CHỦ ĐÍCH (mặc định tắt) và chỉ có tác dụng khi NODE_ENV=development.
  ENABLE_DEV_ROUTES: bool,
  // Gửi email (mã xác minh, đặt lại mật khẩu): Gmail + "mật khẩu ứng dụng". Dev để trống thì mã được in ra log; production bắt buộc.
  MAIL_USER: z.string().email().optional().or(z.literal('').transform(() => undefined)),
  MAIL_APP_PASSWORD: z.string().optional(),
  // Số "bước nhảy" proxy tin cậy (vd 1 khi chạy sau Nginx) để req.ip là IP khách thật, không phải IP của proxy.
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).optional(),
  // Trợ lý AI (docs/07): không có ANTHROPIC_API_KEY thì trợ lý TẮT (AI_UNAVAILABLE), phần còn lại của hệ thống vẫn chạy bình thường.
  // Khóa chỉ nằm trong .env (không bao giờ commit / in ra log).
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  AI_MODEL: z.string().min(1).default('claude-sonnet-5-5'),
  // Nhà cung cấp LLM: anthropic (trả phí) hoặc gemini (có gói miễn phí). Không đặt thì tự chọn theo khóa nào có trong .env.
  AI_PROVIDER: z.enum(['anthropic', 'gemini']).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).default('gemini-flash-lite-latest'),
  // Trần số tin nhắn / ngày của TOÀN hệ thống (mọi tài khoản cộng lại), chặn chi phí LLM vượt kiểm soát khi bị lạm dụng bằng nhiều tài khoản. 0 = không giới hạn.
  AI_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(0).default(2000),
  AI_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('low'),
  AI_REFUSAL_FALLBACK: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
}).superRefine((env, ctx) => {
  if (env.NODE_ENV !== 'production') return;
  const bad = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });

  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    if (env[key].length < 32) bad(key, 'Production cần secret tối thiểu 32 ký tự.');
    if (/doi-thanh|changeme|secret|demo/i.test(env[key])) bad(key, 'Đang dùng giá trị mẫu; hãy sinh chuỗi ngẫu nhiên thật.');
  }
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) bad('JWT_REFRESH_SECRET', 'Hai secret phải khác nhau.');
  if (env.ENABLE_DEV_ROUTES) bad('ENABLE_DEV_ROUTES', 'Cổng giả lập thanh toán không được bật ở production.');
  if (!env.CLIENT_URL.startsWith('https://')) bad('CLIENT_URL', 'Production phải dùng HTTPS (cookie refresh có cờ Secure).');
  for (const key of ['MAIL_USER', 'MAIL_APP_PASSWORD']) {
    if (!env[key]) bad(key, 'Production bắt buộc cấu hình email (nếu không mã xác minh chỉ nằm trong log).');
  }
  for (const key of ['VNP_TMN_CODE', 'VNP_HASH_SECRET', 'VNP_URL', 'VNP_RETURN_URL']) {
    if (!env[key]) bad(key, 'Production bắt buộc cấu hình VNPay.');
  }
  if (env.VNP_TMN_CODE === 'DEMO0001' || /demo/i.test(env.VNP_HASH_SECRET ?? '')) bad('VNP_HASH_SECRET', 'Đang dùng mã VNPay giả của môi trường dev.');
});

/**
 * Đọc và kiểm tra cấu hình từ một object (tách riêng khỏi process.env để test được).
 * @param {Record<string, string | undefined>} source
 * @returns {import('zod').ZodSafeParseResult<z.output<typeof schema>>}
 */
export const parseEnv = (source) => schema.safeParse(source);

const parsed = parseEnv(process.env);
if (!parsed.success) {
  console.error('Biến môi trường không hợp lệ:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
export const env = parsed.data;
