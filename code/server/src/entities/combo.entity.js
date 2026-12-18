import { prisma } from '../config/prisma.js';

/** Các trường combo trả cho trang quản trị. */
const COMBO_SELECT = { id: true, name: true, description: true, price: true, imageUrl: true, isActive: true };

/**
 * Thực thể Combo (bắp nước): dữ liệu một dòng bảng Combo + hàm đọc/ghi bảng của chính nó (docs/04 mục 5.2, v1.34).
 * Các trường: id, name, description, price (Int, VND), imageUrl, isActive (false = ngừng bán).
 * Giá của đơn được chốt vào OrderCombo lúc đặt (BR-14), nên đổi giá ở đây không ảnh hưởng đơn đã tạo.
 */
export class Combo {
  /** @param {object} data các trường của bảng Combo */
  constructor(data) {
    Object.assign(this, data);
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG Combo (docs/04 v1.34). Mỗi hàm MỘT thao tác; tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /**
   * Các combo ĐANG BÁN trong danh sách id: id không tồn tại hoặc đã ngừng bán thì không có trong kết quả
   * (người gọi so số lượng để báo lỗi). Dùng để lấy giá hiện tại khi khách chọn combo cho đơn.
   * @param {string[]} comboIds
   * @returns {Promise<Combo[]>}
   */
  static async getActiveCombos(comboIds, db = prisma) {
    return (await db.combo.findMany({ where: { id: { in: comboIds }, isActive: true } })).map((r) => new Combo(r));
  }

  /** Mọi combo (kể cả đã ngừng bán) cho trang quản trị. @returns {Promise<Combo[]>} */
  static async listCombos(db = prisma) {
    return (await db.combo.findMany({ select: COMBO_SELECT, orderBy: [{ isActive: 'desc' }, { price: 'asc' }, { name: 'asc' }] })).map((r) => new Combo(r));
  }

  /** Thêm combo. @param {{ name: string, description?: string|null, price: number, imageUrl?: string|null, isActive?: boolean }} data @returns {Promise<Combo>} */
  static async insertCombo(data, db = prisma) {
    return new Combo(await db.combo.create({ data, select: COMBO_SELECT }));
  }

  /** Sửa combo (service quyết định trường nào đổi). Không có combo thì lỗi Prisma P2025 đi xuyên ra. @returns {Promise<Combo>} */
  static async updateComboById(comboId, data, db = prisma) {
    return new Combo(await db.combo.update({ where: { id: comboId }, data, select: COMBO_SELECT }));
  }

  /** Combo có tồn tại không (chỉ đọc `id`). @returns {Promise<boolean>} */
  static async comboExists(comboId, db = prisma) {
    return (await db.combo.findUnique({ where: { id: comboId }, select: { id: true } })) !== null;
  }

  /** Xóa combo. */
  static async deleteComboById(comboId, db = prisma) {
    return db.combo.delete({ where: { id: comboId } });
  }

  /** Combo ĐANG BÁN cho khách xem, giá thấp trước. @returns {Promise<Combo[]>} */
  static async listActiveCombos(db = prisma) {
    return (await db.combo.findMany({
      where: { isActive: true },
      select: { id: true, name: true, description: true, price: true, imageUrl: true },
      orderBy: { price: 'asc' },
    })).map((r) => new Combo(r));
  }
}
