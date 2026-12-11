import { prisma } from '../config/prisma.js';
import { Promotion } from '../entities/index.js';

/**
 * Tìm mã theo chuỗi người dùng nhập (không phân biệt hoa/thường, bỏ khoảng trắng).
 * @param {{ code: string, db?: object }} params `db` là prisma hoặc `tx` trong transaction
 * @returns {Promise<Promotion|null>} thực thể Promotion hoặc null
 */
export const findPromotionByCode = async ({ code, db = prisma }) => {
  const row = await db.promotion.findUnique({ where: { code: code.trim().toUpperCase() } });
  return row && new Promotion(row);
};

/**
 * Ghi nhận một lượt dùng mã khi đơn thanh toán thành công (BR-24): tăng `usedCount` nguyên tử bằng `increment` của CSDL.
 * Gọi trong transaction của order (truyền `tx`).
 * @param {string} promotionId
 * @param {object} [db]
 * @returns {Promise<number>} số dòng đã cập nhật
 */
export const recordUsage = async (promotionId, db = prisma) =>
  (await db.promotion.updateMany({ where: { id: promotionId }, data: { usedCount: { increment: 1 } } })).count;
