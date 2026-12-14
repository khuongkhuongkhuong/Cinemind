import { createHmac, randomInt } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { env } from '../config/env.js';
import { EmailCode } from '../entities/index.js';

// Service phụ trách thực thể EmailCode: cấp và kiểm MÃ 6 SỐ gửi qua email (BR-41). Không gửi thư (auth.service lo).

// Hằng (TTL 10 phút, chờ 60 giây giữa hai lần gửi, 5 mã / giờ, 5 lượt nhập) nằm ở EmailCode (entities/emailCode.entity.js).

/**
 * Chỉ lưu bản băm có KHÓA (HMAC): mã chỉ có 1 triệu khả năng nên băm thường (SHA-256) bị dò ngược ngay nếu lộ database.
 * Băm kèm userId + mục đích để mã của người này / việc này không dùng được cho người khác / việc khác.
 */
const hashCode = ({ userId, purpose, code }) =>
  createHmac('sha256', env.JWT_REFRESH_SECRET).update(`email-code:${userId}:${purpose}:${code}`).digest('hex');

const seconds = (ms) => Math.max(1, Math.ceil(ms / 1000));

/**
 * Cấp mã mới (thay mã cũ cùng mục đích).
 * @param {{ userId: string, purpose: 'VERIFY_EMAIL'|'RESET_PASSWORD', now?: Date }} params
 * @returns {Promise<IssueCodeResult>}
 *   `issued: false` khi đang trong 60 giây chờ hoặc đã hết 5 mã trong giờ.
 */
export async function issueCode({ userId, purpose, now = new Date() }) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0'); // sinh ngẫu nhiên an toàn
  const fresh = { codeHash: hashCode({ userId, purpose, code }), expiresAt: new Date(now.getTime() + EmailCode.TTL_MS), attempts: 0, sentAt: now };
  const current = await findCode({ userId, purpose });

  if (!current) {
    try {
      await insertCode({ userId, purpose, ...fresh, sendCount: 1, windowStart: now });
      return { issued: true, code };
    } catch (err) {
      if (err.code !== 'P2002') throw err; // hai yêu cầu cùng lúc: UNIQUE(userId, purpose) chỉ cho một bên tạo
      return { issued: false, retryAfterSec: seconds(EmailCode.COOLDOWN_MS) };
    }
  }

  if (!current.canResend(now)) return { issued: false, retryAfterSec: seconds(current.cooldownLeftMs(now)) };
  const newWindow = current.isInNewWindow(now);
  if (current.isQuotaUsedUp(now)) return { issued: false, retryAfterSec: seconds(current.windowLeftMs(now)) };
  const replaced = await replaceCode({
    id: current.id,
    previousSentAt: current.sentAt,
    data: { ...fresh, sendCount: newWindow ? 1 : current.sendCount + 1, windowStart: newWindow ? now : current.windowStart },
  });
  return replaced === 1 ? { issued: true, code } : { issued: false, retryAfterSec: seconds(EmailCode.COOLDOWN_MS) };
}

/**
 * Kiểm mã và DÙNG LUÔN nếu đúng. Mỗi lần gọi tính một lượt nhập, kể cả khi nhiều yêu cầu đến cùng lúc.
 * Đừng gọi trong transaction sẽ rollback khi mã sai: lượt nhập phải được ghi lại.
 * @param {{ userId: string, purpose: 'VERIFY_EMAIL'|'RESET_PASSWORD', code: string, now?: Date }} params
 * @returns {Promise<ConsumeCodeResult>} `attemptsLeft = 0`: phải xin mã mới
 */
export async function consumeCode({ userId, purpose, code, now = new Date() }) {
  // (1) Giành MỘT lượt nhập bằng một câu cập nhật có điều kiện: 100 yêu cầu song song vẫn chỉ 5 yêu cầu được so mã.
  if ((await countAttempt({ userId, purpose, now })) !== 1) return { ok: false, attemptsLeft: 0 };
  // (2) Đúng mã thì xóa luôn (dùng một lần): hai yêu cầu đúng mã cùng lúc chỉ một bên xóa được.
  if ((await deleteMatchingCode({ userId, purpose, codeHash: hashCode({ userId, purpose, code }) })) === 1) return { ok: true };
  const current = await findCode({ userId, purpose });
  return { ok: false, attemptsLeft: current ? current.attemptsLeft() : 0 };
}

/**
 * Bỏ mã còn lại của một mục đích (vd đã xác minh email bằng đường khác).
 * @param {{ userId: string, purpose: 'VERIFY_EMAIL'|'RESET_PASSWORD' }} params
 * @param {object} [db]
 */
export const discardCode = ({ userId, purpose }, db) => deleteCodes({ userId, purpose }, db);

// =============================================================================================
// TRUY VẤN NỘI BỘ (@internal) — bảng EmailCode.
// =============================================================================================

/**
 * @internal
 * @returns {Promise<EmailCode|null>}
 */
export const findCode = async ({ userId, purpose }, db = prisma) => {
  const row = await db.emailCode.findUnique({ where: { userId_purpose: { userId, purpose } } });
  return row && new EmailCode(row);
};

/** Ghi mã mới. UNIQUE(userId, purpose) trùng thì P2002 đi xuyên ra. @internal @returns {Promise<number>} số mã đã ghi */
export const insertCode = async (data, db = prisma) => (await db.emailCode.createMany({ data: [data] })).count;

/**
 * Thay mã NẾU chưa ai thay từ lúc đọc (so `sentAt`). @internal
 * @returns {Promise<number>}
 */
export const replaceCode = async ({ id, previousSentAt, data }, db = prisma) =>
  (await db.emailCode.updateMany({ where: { id, sentAt: previousSentAt }, data })).count;

/**
 * Tăng số lượt nhập NẾU mã còn hạn và còn lượt. @internal
 * @returns {Promise<number>}
 */
export const countAttempt = async ({ userId, purpose, now }, db = prisma) =>
  (await db.emailCode.updateMany({
    where: { userId, purpose, expiresAt: { gt: now }, attempts: { lt: EmailCode.MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } },
  })).count;

/** @internal @returns {Promise<number>} */
export const deleteMatchingCode = async ({ userId, purpose, codeHash }, db = prisma) =>
  (await db.emailCode.deleteMany({ where: { userId, purpose, codeHash } })).count;

/** @internal */
export const deleteCodes = ({ userId, purpose }, db = prisma) => db.emailCode.deleteMany({ where: { userId, purpose } });
