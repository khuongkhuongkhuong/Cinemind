import { Combo } from '../entities/index.js';

// Service phụ trách thực thể Combo (docs/04 mục 5.2): hàm công khai là lớp bọc mỏng quanh hàm đọc/ghi của lớp `Combo`.

/**
 * Các combo ĐANG BÁN trong danh sách id: id không tồn tại hoặc đã ngừng bán thì không có trong kết quả
 * (người gọi so số lượng để báo lỗi). Dùng để lấy giá hiện tại khi khách chọn combo cho đơn.
 * @param {string[]} comboIds
 * @param {object} [db]
 * @returns {Promise<Array<{ id: string, name: string, price: number }>>}
 */
export const getActiveCombos = (comboIds, db) => Combo.getActiveCombos(comboIds, db);
