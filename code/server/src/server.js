import app from './app.js';
import { env } from './config/env.js';
import { startExpireOrdersJob } from './jobs/expireOrders.job.js';
import { devRoutesEnabled } from './routes/index.js';
import { setLlm } from './ai/llm/index.js';
import { createConfiguredLlm } from './ai/llm/factory.js';

// Nối trợ lý AI thật khi có khóa API; không có thì để trống (chat trả AI_UNAVAILABLE, không ảnh hưởng đặt vé).
const ai = createConfiguredLlm(env);
if (ai) setLlm(ai.llm);

app.listen(env.PORT, () => {
  console.log(`Cinemind server chạy tại http://localhost:${env.PORT}/api/v1`);
  if (devRoutesEnabled) console.warn('[CẢNH BÁO] Cổng giả lập thanh toán /dev đang BẬT: ai cũng đánh dấu được đơn đã trả tiền. Chỉ dùng khi phát triển/demo.');
    console.log(ai ? `Trợ lý AI: BẬT (${ai.label})` : 'Trợ lý AI: TẮT (chưa có ANTHROPIC_API_KEY hoặc GEMINI_API_KEY trong .env)');
  startExpireOrdersJob(); // chỉ bật khi chạy server thật (test import app.js nên không chạy job)
});
