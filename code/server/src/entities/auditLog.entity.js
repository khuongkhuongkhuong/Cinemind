import { prisma } from '../config/prisma.js';

/**
 * Thực thể AuditLog (nhật ký thao tác (FR-39)): dữ liệu một dòng bảng AuditLog + hàm đọc/ghi bảng của chính nó (docs/04 mục 5.2, v1.34).
 * Các trường: id, createdAt, actorId, action, entityType, entityId, details; khi đọc kèm thì có `actor`.
 */
export class AuditLog {
  /** @param {object} data các trường của bảng AuditLog (tùy `select`) */
  constructor(data) {
    Object.assign(this, data);
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG AuditLog (docs/04 v1.34). Mỗi hàm MỘT thao tác; tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /**
   * Ghi một dòng nhật ký. Chỉ THÊM, không có hàm sửa / xóa.
   * @param {{ actorId: string, action: string, entityType: string, entityId?: string|null, details?: object|null }} row
   * @returns {Promise<AuditLog>}
   */
  static async insertAuditLog({ actorId, action, entityType, entityId = null, details = null }, db = prisma) {
    return new AuditLog(await db.auditLog.create({ data: { actorId, action, entityType, entityId, details: details ?? undefined } }));
  }

  /** Số dòng nhật ký theo bộ lọc. @param {{ actorId?: string, entityType?: string }} filter */
  static async countAuditLogs({ actorId, entityType }, db = prisma) {
    return db.auditLog.count({ where: { ...(actorId && { actorId }), ...(entityType && { entityType }) } });
  }

  /** Một trang nhật ký, mới nhất trước, kèm người thao tác. @param {{ actorId?: string, entityType?: string }} filter @param {{ skip: number, take: number }} page */
  static async findAuditLogs({ actorId, entityType }, { skip, take }, db = prisma) {
    return (await db.auditLog.findMany({
      where: { ...(actorId && { actorId }), ...(entityType && { entityType }) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
      include: { actor: { select: { id: true, fullName: true, email: true } } },
    })).map((r) => new AuditLog(r));
  }
}
