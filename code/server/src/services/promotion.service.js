import { Promotion } from '../entities/index.js';

/**
 * Tìm mã theo chuỗi người dùng nhập (không phân biệt hoa/thường, bỏ khoảng trắng).
 * @param {{ code: string, db?: object }} params `db` là prisma hoặc `tx` trong transaction
 * @returns {Promise<Promotion|null>} thực thể Promotion hoặc null
 */
export const findPromotionByCode = ({ code, db }) => Promotion.findPromotionByCode({ code }, db);

/**
 * Ghi nhận một lượt dùng mã khi đơn thanh toán thành công (BR-24). Gọi trong transaction của order (truyền `tx`).
 * @param {string} promotionId
 * @param {object} [db]
 * @returns {Promise<number>} số dòng đã cập nhật
 */
export const recordUsage = (promotionId, db) => Promotion.recordUsage(promotionId, db);
