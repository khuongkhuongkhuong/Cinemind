import { prisma } from '../config/prisma.js';

// Vé "đang chiếm ghế" = SOLD, hoặc HELD mà đơn còn hạn. Vé HELD của đơn quá hạn coi như ghế trống (dọn lười).
const takenWhere = (now) => ({ OR: [{ status: 'SOLD' }, { status: 'HELD', order: { expiresAt: { gt: now } } }] });

/**
 * Thực thể Ticket (vé = một ghế của một suất, thuộc một đơn): dữ liệu một dòng bảng Ticket + hàm nghiệp vụ thuần.
 * Các trường: id, orderId, showtimeId, seatId, seatLabel, seatType, price, status (HELD | SOLD | RELEASED),
 * occupiedSeatId, và quan hệ `order` (chỉ cần `expiresAt` cho `getOccupyStatus`).
 */
export class Ticket {
  /** @param {object} data các trường của bảng Ticket (+ `order` nếu có kèm) */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Vé này đang chiếm ghế theo nghĩa nào? SOLD -> 'SOLD'; HELD mà đơn còn hạn -> 'HELD';
   * HELD của đơn đã quá hạn thì coi như ghế trống ("dọn lười") -> null.
   * @param {Date} now
   * @returns {'SOLD'|'HELD'|null}
   */
  getOccupyStatus(now) {
    if (this.status === 'SOLD') return 'SOLD';
    if (this.status === 'HELD' && this.order.expiresAt > now) return 'HELD';
    return null;
  }

  /**
   * Dữ liệu cập nhật khi BÁN vé: SOLD + `occupiedSeatId = seatId` (cột của UNIQUE chống trùng ghế).
   * @returns {{ status: 'SOLD', occupiedSeatId: string }}
   */
  toSoldData() {
    return { status: 'SOLD', occupiedSeatId: this.seatId };
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG Ticket (docs/04 v1.34) — ⭐ NƠI DUY NHẤT ghi cột occupiedSeatId (UNIQUE (showtimeId, occupiedSeatId) chống trùng ghế).
  // Mỗi hàm MỘT thao tác; tham số cuối `db = prisma`: truyền `tx` khi chạy trong transaction. Lỗi CSDL (vd P2002) đi xuyên ra cho service xử lý.
  // ===========================================================================================

  /**
   * Vé còn giữ chỗ (HELD/SOLD, kể cả HELD đã quá hạn) của một suất, kèm hạn của đơn — cho sơ đồ ghế.
   * @returns {Promise<Ticket[]>} (mỗi vé chỉ có seatId, status, order.expiresAt)
   */
  static async listOccupiedTicketsOfShowtime(showtimeId, db = prisma) {
    return (await db.ticket.findMany({
      where: { showtimeId, occupiedSeatId: { not: null } },
      select: { seatId: true, status: true, order: { select: { expiresAt: true } } },
    })).map((r) => new Ticket(r));
  }

  /**
   * showtimeId của mọi vé đang chiếm ghế trong các suất (service tự đếm theo suất). @returns {Promise<Array<{ showtimeId: string }>>}
   */
  static async listTakenTicketShowtimeIds({ showtimeIds, now }, db = prisma) {
    return db.ticket.findMany({ where: { showtimeId: { in: showtimeIds }, ...takenWhere(now) }, select: { showtimeId: true } });
  }

  /**
   * Vé đang chiếm các ghế đã cho (để báo ghế nào vừa bị lấy). @returns {Promise<Ticket[]>}
   */
  static async findTakenTickets({ showtimeId, seatIds, now }, db = prisma) {
    return (await db.ticket.findMany({ where: { showtimeId, seatId: { in: seatIds }, ...takenWhere(now) }, select: { seatId: true, seatLabel: true } })).map((r) => new Ticket(r));
  }

  /**
   * ⭐ TRỌNG TÀI chống trùng ghế: chèn TẤT CẢ vé của đơn trong MỘT câu lệnh, trạng thái HELD, occupiedSeatId = seatId.
   * UNIQUE (showtimeId, occupiedSeatId) cho đúng một người thắng mỗi ghế; trùng => P2002 (đi xuyên hàm truy vấn) => service ROLLBACK.
   * TUYỆT ĐỐI không dùng skipDuplicates.
   * @param {Array<{ orderId: string, showtimeId: string, seatId: string, seatLabel: string, seatType: string, price: number }>} rows
   * @returns {Promise<number>} số vé đã chèn
   */
  static async insertTickets(rows, db = prisma) {
    return (await db.ticket.createMany({ data: rows.map((r) => ({ ...r, status: 'HELD', occupiedSeatId: r.seatId })) })).count;
  }

  /**
   * ⭐ Dọn lười: nhả vé HELD của ĐƠN ĐÃ QUÁ HẠN trên đúng các ghế đang xin, để insertTickets không vướng UNIQUE.
   * Viết bằng MỘT câu UPDATE … FROM có điều kiện `status = 'HELD'` trên chính dòng vé: nếu IPN vừa chuyển vé đó sang SOLD,
   * PostgreSQL kiểm lại điều kiện trên dòng mới và KHÔNG nhả nhầm vé đã bán. (Không dùng updateMany với điều kiện quan hệ
   * `order: {...}` vì Prisma có thể sinh câu lệnh con đọc lại bảng Ticket bằng ảnh chụp cũ.)
   * ⚠ Múi giờ: cột `Order.expiresAt` là `timestamp` (không múi giờ, Prisma lưu giờ UTC). Truyền `Date` thẳng vào SQL thô thì Postgres coi nó là
   * `timestamptz` rồi đổi theo múi giờ của PHIÊN, làm so sánh lệch vài giờ (vé HELD còn hạn bị nhả nhầm). Vì vậy truyền chuỗi ISO rồi ép `::timestamp`
   * (ép chuỗi có 'Z' sang `timestamp` giữ nguyên giờ UTC), cho kết quả đúng với mọi múi giờ của máy chủ CSDL.
   * @param {{ showtimeId: string, seatIds: string[], now: Date, exceptOrderId?: string }} params
   * @returns {Promise<number>} số vé đã nhả
   */
  static async releaseExpiredHeldTickets({ showtimeId, seatIds, now, exceptOrderId = null }, db = prisma) {
    return db.$executeRaw`
    UPDATE "Ticket" AS t SET "status" = 'RELEASED', "occupiedSeatId" = NULL
    FROM "Order" AS o
    WHERE t."orderId" = o."id"
      AND t."showtimeId" = ${showtimeId}::uuid
      AND t."seatId" = ANY(${seatIds}::uuid[])
      AND t."status" = 'HELD'
      AND o."expiresAt" <= ${now.toISOString()}::timestamp
      AND (${exceptOrderId}::uuid IS NULL OR t."orderId" <> ${exceptOrderId}::uuid)`;
  }

  /**
   * Nhả vé HELD của các đơn (hủy đơn, BR-03, hết hạn, lệch tiền): chuyển sang RELEASED và bỏ occupiedSeatId.
   * @param {string[]} orderIds
   * @returns {Promise<number>} số vé đã nhả
   */
  static async releaseTicketsOfOrders(orderIds, db = prisma) {
    return (await db.ticket.updateMany({
      where: { orderId: { in: orderIds }, status: 'HELD' },
      data: { status: 'RELEASED', occupiedSeatId: null },
    })).count;
  }

  /**
   * Vé của một đơn (để bán khi IPN). @returns {Promise<Ticket[]>}
   */
  static async listTicketsOfOrder(orderId, db = prisma) {
    return (await db.ticket.findMany({ where: { orderId }, select: { id: true, showtimeId: true, seatId: true, status: true } })).map((r) => new Ticket(r));
  }

  /**
   * ⭐ Bán một vé: ghi `data` = `ticket.toSoldData()` (SOLD + occupiedSeatId = seatId). Vé đang HELD chỉ đổi trạng thái; vé đã RELEASED (đơn từng hết hạn) chiếm lại ghế —
   * nếu ghế đã thuộc vé khác thì UNIQUE báo P2002 và service ROLLBACK (IPN đến muộn, BR-31).
   * @param {{ ticketId: string, data: { status: 'SOLD', occupiedSeatId: string } }} params `data` lấy từ `Ticket.toSoldData()`
   * @returns {Promise<number>} số vé đã cập nhật (P2002 nếu ghế đã thuộc vé khác)
   */
  static async markTicketSold({ ticketId, data }, db = prisma) {
    return (await db.ticket.updateMany({ where: { id: ticketId }, data })).count;
  }

  /**
   * Số vé "đã có người mua / giữ" của suất (không cho sửa / hủy suất): SOLD, HELD còn hạn, hoặc thuộc đơn REFUND_PENDING.
   * @returns {Promise<number>}
   */
  static async countActiveSalesOfShowtime({ showtimeId, now }, db = prisma) {
    return db.ticket.count({ where: { showtimeId, OR: [...takenWhere(now).OR, { order: { status: 'REFUND_PENDING' } }] } });
  }

  /**
   * Số vé "đã có người mua / giữ" của các suất CHƯA chiếu, còn mở, của một rạp: SOLD, HELD còn hạn, hoặc thuộc đơn REFUND_PENDING.
   * @param {{ cinemaId: string, now: Date }} params
   * @returns {Promise<number>}
   */
  static async countUpcomingSalesOfCinema({ cinemaId, now }, db = prisma) {
    return db.ticket.count({
      where: {
        showtime: { status: 'OPEN', startTime: { gt: now }, room: { cinemaId } },
        OR: [{ status: 'SOLD' }, { status: 'HELD', order: { expiresAt: { gt: now } } }, { order: { status: 'REFUND_PENDING' } }],
      },
    });
  }
}
