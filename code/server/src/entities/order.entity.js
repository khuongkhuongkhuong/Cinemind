import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/AppError.js';
import { Ticket } from './ticket.entity.js';
import { Payment } from './payment.entity.js';
import { Promotion } from './promotion.entity.js';

// ---- Hằng dùng cho truy vấn (Order, OrderCombo) ----

/** Phần của suất mà đơn / vé / soát vé cần (kèm `status` để soát vé biết suất đã hủy hay chưa). Suất của đơn lấy qua VÉ. */
const SHOWTIME_SELECT = {
  id: true, startTime: true, status: true, format: true, audio: true,
  movie: { select: { title: true, ageRating: true, posterUrl: true } },
  room: { select: { name: true, cinema: { select: { name: true } } } },
};

/**
 * Hình dạng "đơn đầy đủ" mà các màn hình đọc (đơn, vé, soát vé, quản trị). Đây là CÁCH ĐỌC dữ liệu (một phần của truy vấn),
 * `Order.toDto()` đổi nó sang `Order` DTO.
 * `Order` không còn `showtime` (docs/03 v1.3): suất nằm ở từng vé, mọi vé của một đơn cùng một suất.
 */
const ORDER_INCLUDE = {
  tickets: { orderBy: { seatLabel: 'asc' }, include: { showtime: { select: SHOWTIME_SELECT } } },
  combos: { include: { combo: { select: { name: true } } }, orderBy: { combo: { name: 'asc' } } },
  promotion: { select: { code: true, name: true } },
};

/**
 * Điều kiện lọc đơn cho trang quản trị. `codeLike` / `textLike` là chuỗi ĐÃ thoát ký tự LIKE (service gọi `escapeLike`):
 * khớp mã đơn, hoặc email / họ tên của khách (không phân biệt hoa-thường).
 */
const adminOrderWhere = ({ status, createdFrom, createdTo, codeLike, textLike }) => ({
  ...(status && { status }),
  ...((createdFrom || createdTo) && { createdAt: { ...(createdFrom && { gte: createdFrom }), ...(createdTo && { lt: createdTo }) } }),
  ...(textLike && {
    OR: [
      { code: { contains: codeLike } },
      { user: { email: { contains: textLike, mode: 'insensitive' } } },
      { user: { fullName: { contains: textLike, mode: 'insensitive' } } },
    ],
  }),
});

/** Tạo thực thể Order từ dòng Prisma (giữ nguyên `null`). */
const toOrder = (row) => (row ? new Order(row) : row);

/**
 * Thực thể Order (đơn hàng): dữ liệu một dòng bảng Order + hàm nghiệp vụ thuần.
 * Các trường: id, code, userId, status, source, expiresAt, seatTotal, comboTotal, discount, total, promotionId, paidAt,
 * checkedInAt, checkedInById, và quan hệ `tickets` (Ticket[]), `combos`, `promotion` (Promotion), `payments` (Payment[]).
 *
 * ⚠ Việc chuyển trạng thái (PAID, CANCELLED, EXPIRED, check-in...) là các câu UPDATE có điều kiện trong chính lớp này
 * (markOrderPaid, cancelPendingOrderIfNotExpired, checkInIfNotUsed...) để DB làm trọng tài chống tranh chấp (CLAUDE.md, bất biến IPN).
 * Service chỉ quyết định khi nào gọi và nghĩa của kết quả (count = 0).
 */
export class Order {
  /** Cách đọc "đơn đầy đủ" (kèm vé, combo, khuyến mãi); `adminOrder.service` dùng chung. */
  static INCLUDE = ORDER_INCLUDE;

  /** BR-34: soát vé được từ 30 phút trước đến 30 phút sau giờ bắt đầu. */
  static CHECKIN_WINDOW_MS = 30 * 60_000;
  /** BR-25: 1 điểm thưởng / 10.000đ thực trả. */
  static POINT_UNIT = 10_000;

  /** @param {object} data các trường của bảng Order (+ quan hệ nếu truy vấn có kèm) */
  constructor(data) {
    Object.assign(this, data);
    if (data.tickets) this.tickets = data.tickets.map((t) => new Ticket(t));
    if (data.promotion) this.promotion = new Promotion(data.promotion);
    if (data.payments) this.payments = data.payments.map((p) => new Payment(p));
  }

  /**
   * Đơn đã hết hạn giữ ghế chưa? (`expiresAt <= now`)
   * @param {Date} now
   * @returns {boolean}
   */
  isExpired(now) {
    return this.expiresAt <= now;
  }

  /**
   * Đơn có thanh toán được bởi `userId` lúc `now` không: đúng chủ, còn PENDING, còn hạn giữ ghế.
   * @param {string} userId
   * @param {Date} now
   * @throws {AppError} FORBIDDEN | ORDER_NOT_PENDING | ORDER_EXPIRED
   */
  assertPayableBy(userId, now) {
    if (!this.isOwnedBy(userId)) throw new AppError('FORBIDDEN');
    if (this.status !== 'PENDING') throw new AppError('ORDER_NOT_PENDING');
    if (this.isExpired(now)) throw new AppError('ORDER_EXPIRED');
  }

  /**
   * Đơn có phải của `userId` không? (userId luôn lấy từ token, không từ body)
   * @param {string} userId
   * @returns {boolean}
   */
  isOwnedBy(userId) {
    return this.userId === userId;
  }

  /**
   * IPN thành công có được xác nhận cho đơn này không? Chỉ PENDING / EXPIRED / CANCELLED mới đi tiếp;
   * đơn đã PAID / REFUND_* thì khoản thu này là thu thừa (admin hoàn tiền thủ công).
   * @returns {boolean}
   */
  canBeConfirmed() {
    return ['PENDING', 'EXPIRED', 'CANCELLED'].includes(this.status);
  }

  /**
   * Số tiền đã thu có KHỚP tổng đơn hiện tại không? (khách đổi combo / mã sau khi tạo link thì tổng đổi, không khớp)
   * @param {number} amount VND
   * @returns {boolean}
   */
  isAmountMatched(amount) {
    return this.total === amount;
  }

  /**
   * Điểm thưởng của đơn (BR-25): làm tròn xuống theo `total`.
   * @returns {number}
   */
  calcPoints() {
    return Math.floor(this.total / Order.POINT_UNIT);
  }

  /**
   * Vé này có vào rạp được không, và nếu không thì vì sao? Một chỗ duy nhất quyết định luật check-in.
   * Thứ tự: chưa trả tiền -> đã dùng -> suất bị hủy -> ngoài khung giờ. Suất đọc ở `tickets[0].showtime`.
   * @param {Date} now
   * @returns {{ canCheckIn: boolean, reason?: 'NOT_PAID'|'ALREADY_USED'|'SHOWTIME_CANCELLED'|'TOO_EARLY'|'TOO_LATE' }}
   */
  evaluateCheckIn(now) {
    if (this.status !== 'PAID') return { canCheckIn: false, reason: 'NOT_PAID' };
    if (this.checkedInAt) return { canCheckIn: false, reason: 'ALREADY_USED' };
    const { showtime } = this.tickets[0];
    if (showtime.status !== 'OPEN') return { canCheckIn: false, reason: 'SHOWTIME_CANCELLED' };
    const delta = now.getTime() - showtime.startTime.getTime(); // âm = chưa tới giờ chiếu
    if (delta < -Order.CHECKIN_WINDOW_MS) return { canCheckIn: false, reason: 'TOO_EARLY' };
    if (delta > Order.CHECKIN_WINDOW_MS) return { canCheckIn: false, reason: 'TOO_LATE' };
    return { canCheckIn: true };
  }

  /**
   * Đơn đầy đủ (kèm `tickets[].showtime`, `combos`, `promotion`) -> cấu trúc `Order` dùng chung (04-api-contract mục 3.4).
   * Suất nằm ở vé; mọi vé của một đơn cùng một suất.
   * @returns {object} OrderDto
   */
  toDto() {
    const { showtime } = this.tickets[0];
    return {
      id: this.id,
      code: this.code,
      status: this.status,
      expiresAt: this.expiresAt,
      showtime: {
        id: showtime.id,
        startTime: showtime.startTime,
        format: showtime.format,
        audio: showtime.audio,
        movie: showtime.movie,
        cinema: { name: showtime.room.cinema.name },
        room: { name: showtime.room.name },
      },
      seats: this.tickets.map((s) => ({ seatId: s.seatId, label: s.seatLabel, type: s.seatType, price: s.price })),
      combos: this.combos.map((c) => ({
        comboId: c.comboId, name: c.combo.name, quantity: c.quantity, unitPrice: c.unitPrice, subtotal: c.quantity * c.unitPrice,
      })),
      promotion: this.promotion ? { code: this.promotion.code, name: this.promotion.name, discount: this.discount } : null,
      seatTotal: this.seatTotal,
      comboTotal: this.comboTotal,
      discount: this.discount,
      total: this.total,
      paidAt: this.paidAt,
      checkedInAt: this.checkedInAt,
    };
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG Order, OrderCombo (docs/04 v1.34). Mỗi hàm MỘT thao tác; tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // Lỗi CSDL (vd P2002) đi xuyên ra cho hàm nghiệp vụ của service xử lý.
  // ===========================================================================================

  /**
   * Tìm đơn theo MÃ (đã chuẩn hóa) kèm dữ liệu cho soát vé (gồm trạng thái suất).
   * @param {string} code mã đơn / vé, đã qua normalizeTicketCode
   * @returns {Promise<OrderWithDetail|null>}
   */
  static async findOrderByCode(code, db = prisma) {
    return toOrder(await db.order.findUnique({ where: { code }, include: ORDER_INCLUDE }));
  }

  /** Đơn thô (không kèm quan hệ). @returns {Promise<Order|null>} */
  static async getOrderById(orderId, db = prisma) {
    return toOrder(await db.order.findUnique({ where: { id: orderId } }));
  }

  /** Đơn đầy đủ theo `ORDER_INCLUDE`. @returns {Promise<OrderWithDetail|null>} */
  static async getOrderDetail(orderId, db = prisma) {
    return toOrder(await db.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE }));
  }

  /**
   * ⭐ Đánh dấu đơn ĐÃ VÀO RẠP — MỘT câu cập nhật có điều kiện (`status = PAID` và `checkedInAt IS NULL`): hai nhân viên quét
   * cùng lúc thì chỉ một người có count = 1. Service quyết định nghĩa của count = 0 (có người quét trước).
   * @param {{ orderId: string, staffId: string, now: Date }} params
   * @returns {Promise<number>} 1 nếu vừa check-in được, 0 nếu không
   */
  static async checkInIfNotUsed({ orderId, staffId, now }, db = prisma) {
    return (await db.order.updateMany({
      where: { id: orderId, status: 'PAID', checkedInAt: null },
      data: { checkedInAt: now, checkedInById: staffId },
    })).count;
  }

  /**
   * Khóa theo user đến hết transaction (advisory lock của PostgreSQL), để việc "hủy đơn cũ rồi tạo đơn mới" không chạy chồng nhau.
   */
  static async lockUserOrders(userId, db = prisma) {
    return db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order-user:${userId}`}))`;
  }

  /** Id các đơn PENDING CÒN HẠN của một user (BR-03: tạo đơn mới thì hủy các đơn này). @returns {Promise<string[]>} */
  static async findActivePendingOrderIds({ userId, now }, db = prisma) {
    return (await db.order.findMany({ where: { userId, status: 'PENDING', expiresAt: { gt: now } }, select: { id: true } })).map((o) => o.id);
  }

  /** Chuyển các đơn sang CANCELLED (không kiểm điều kiện: service đã chọn đúng các đơn cần hủy). */
  static async markOrdersCancelled(orderIds, db = prisma) {
    return db.order.updateMany({ where: { id: { in: orderIds } }, data: { status: 'CANCELLED' } });
  }

  /**
   * Tạo đơn (chưa có vé; vé được chèn riêng bằng `ticketService.holdTickets` trong cùng transaction).
   * @param {{ code: string, userId: string, source: string, expiresAt: Date, seatTotal: number, total: number }} data
   * @returns {Promise<string>} id đơn vừa tạo (hàm ghi không dựng thực thể; lỗi P2002 đi xuyên ra)
   */
  static async insertOrder(data, db = prisma) {
    return (await db.order.create({ data, select: { id: true } })).id;
  }

  /** Chỉ chủ đơn. @returns {Promise<Order|null>} (chỉ có `userId`; dùng `order.isOwnedBy`) */
  static async getOrderOwner(orderId, db = prisma) {
    return toOrder(await db.order.findUnique({ where: { id: orderId }, select: { userId: true } }));
  }

  /** Chỉ trạng thái. @returns {Promise<{ status: string }|null>} */
  static async findOrderStatus(orderId, db = prisma) {
    return db.order.findUnique({ where: { id: orderId }, select: { status: true } });
  }

  /** Đơn đầy đủ theo MÃ (cho "vé của tôi"). @returns {Promise<OrderWithDetail|null>} */
  static async getOrderDetailByCode(code, db = prisma) {
    return toOrder(await db.order.findUnique({ where: { code }, include: ORDER_INCLUDE }));
  }

  /**
   * ⭐ Hủy đơn NẾU còn PENDING và còn hạn — MỘT câu cập nhật có điều kiện: nếu IPN vừa chuyển đơn sang PAID cùng lúc thì
   * điều kiện sai, count = 0, không hủy nhầm đơn đã trả tiền.
   * @returns {Promise<number>} 1 nếu hủy được, 0 nếu không
   */
  static async cancelPendingOrderIfNotExpired({ orderId, now }, db = prisma) {
    return (await db.order.updateMany({ where: { id: orderId, status: 'PENDING', expiresAt: { gt: now } }, data: { status: 'CANCELLED' } })).count;
  }

  /** Id các đơn PENDING đã quá hạn (dùng index status + expiresAt), cho tác vụ dọn dẹp. @returns {Promise<string[]>} */
  static async listStalePendingOrderIds({ now }, db = prisma) {
    return (await db.order.findMany({ where: { status: 'PENDING', expiresAt: { lt: now } }, select: { id: true } })).map((o) => o.id);
  }

  /**
   * ⭐ Chuyển đơn sang EXPIRED NẾU vẫn PENDING và quá hạn — có điều kiện nên nếu IPN vừa xác nhận đơn này thì count = 0.
   * @returns {Promise<number>}
   */
  static async markOrderExpiredIfStale({ orderId, now }, db = prisma) {
    return (await db.order.updateMany({ where: { id: orderId, status: 'PENDING', expiresAt: { lt: now } }, data: { status: 'EXPIRED' } })).count;
  }

  /**
   * ⭐ "Chiếm" dòng của một đơn còn PENDING và còn hạn: cập nhật `updatedAt` trong MỘT câu có điều kiện. Câu này vừa kiểm
   * trạng thái, vừa KHÓA dòng đơn đến hết transaction: IPN thanh toán / hủy đơn cùng lúc phải chờ nhau, không ai ghi chồng lên ai.
   * @returns {Promise<number>} 1 nếu chiếm được, 0 nếu đơn không còn PENDING hoặc đã hết hạn
   */
  static async touchPendingOrder({ orderId, now }, db = prisma) {
    return (await db.order.updateMany({ where: { id: orderId, status: 'PENDING', expiresAt: { gt: now } }, data: { updatedAt: now } })).count;
  }

  /** Số đơn của một user theo trạng thái (cho "vé của tôi"). */
  static async countOrdersOfUser({ userId, status }, db = prisma) {
    return db.order.count({ where: { userId, status } });
  }

  /**
   * Một trang đơn của một user theo trạng thái, mới nhất trước (cho "vé của tôi").
   * @param {{ userId: string, status: string }} filter @param {{ skip: number, take: number }} page
   */
  static async findOrdersOfUser({ userId, status }, { skip, take }, db = prisma) {
    return db.order.findMany({
      where: { userId, status },
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      select: {
        id: true, code: true, status: true, total: true, createdAt: true, paidAt: true, checkedInAt: true,
        tickets: { select: { seatLabel: true, showtime: { select: SHOWTIME_SELECT } }, orderBy: { seatLabel: 'asc' } },
      },
    });
  }

  /** Đơn kèm dòng vé, combo và khuyến mãi — để TÍNH LẠI tiền (recalcOrder). @returns {Promise<object|null>} */
  static async getOrderForRecalc(orderId, db = prisma) {
    return toOrder(await db.order.findUnique({ where: { id: orderId }, include: { tickets: true, combos: true, promotion: true } }));
  }

  /** Đơn kèm dòng vé và combo (để tính tạm tính khi áp mã). @returns {Promise<object|null>} */
  static async getOrderLines(orderId, db = prisma) {
    return db.order.findUnique({ where: { id: orderId }, include: { tickets: true, combos: true } });
  }

  /**
   * Ghi lại các khoản tiền đã tính lại.
   * @param {{ seatTotal: number, comboTotal: number, discount: number, promotionId: string|null, total: number }} totals
   */
  static async updateOrderTotals(orderId, { seatTotal, comboTotal, discount, promotionId, total }, db = prisma) {
    return db.order.update({ where: { id: orderId }, data: { seatTotal, comboTotal, discount, promotionId, total } });
  }

  /** Gắn mã khuyến mãi vào đơn (`null` = gỡ mã). */
  static async setOrderPromotion(orderId, promotionId, db = prisma) {
    return db.order.update({ where: { id: orderId }, data: { promotionId } });
  }

  /**
   * Đổi trạng thái đơn (không kiểm điều kiện: service đã quyết định trong transaction).
   * @returns {Promise<number>} số đơn đã cập nhật
   */
  static async setOrderStatus(orderId, status, db = prisma) {
    return (await db.order.updateMany({ where: { id: orderId }, data: { status } })).count;
  }

  /**
   * ⭐ Ghi nhận đơn ĐÃ THANH TOÁN. Chỉ được gọi từ luồng xác nhận IPN (order.service.markPaid).
   * @returns {Promise<number>} số đơn đã cập nhật
   */
  static async markOrderPaid(orderId, paidAt, db = prisma) {
    return (await db.order.updateMany({ where: { id: orderId }, data: { status: 'PAID', paidAt } })).count;
  }

  /** Xóa mọi dòng combo của đơn (trước khi ghi lại cả danh sách). */
  static async deleteCombosOfOrder(orderId, db = prisma) {
    return db.orderCombo.deleteMany({ where: { orderId } });
  }

  /**
   * Ghi các dòng combo của đơn với GIÁ ĐÃ CHỐT (BR-14).
   * @param {{ orderId: string, items: Array<{ comboId: string, quantity: number, unitPrice: number }> }} params
   */
  static async insertOrderCombos({ orderId, items }, db = prisma) {
    return db.orderCombo.createMany({ data: items.map((i) => ({ orderId, comboId: i.comboId, quantity: i.quantity, unitPrice: i.unitPrice })) });
  }

  /**
   * Số đơn ĐÃ THANH TOÁN của một tài khoản đã dùng một mã khuyến mãi (REFUND_PENDING cũng tính: tiền đã thu), không tính đơn `exceptOrderId`
   * (chính đơn đang áp mã). `Promotion.assertUsable` (entities/promotion.entity.js) dùng con số này để áp luật "mỗi tài khoản dùng một lần" (BR-22).
   * @param {{ userId: string, promotionId: string, exceptOrderId?: string }} params
   * @returns {Promise<number>}
   */
  static async countPaidOrdersUsingPromotion({ userId, promotionId, exceptOrderId }, db = prisma) {
    return db.order.count({
      where: {
        userId, promotionId, status: { in: ['PAID', 'REFUND_PENDING'] },
        ...(exceptOrderId && { id: { not: exceptOrderId } }),
      },
    });
  }

  /** Số đơn đã gắn một mã khuyến mãi (mã đã dùng thì không xóa được). @returns {Promise<number>} */
  static async countOrdersUsingPromotion(promotionId, db = prisma) {
    return db.order.count({ where: { promotionId } });
  }

  /** Số đơn theo bộ lọc của trang quản trị. @param {{ status?: string, createdFrom?: Date, createdTo?: Date, codeLike?: string, textLike?: string }} filter */
  static async countAdminOrders(filter, db = prisma) {
    return db.order.count({ where: adminOrderWhere(filter) });
  }

  /**
   * Một trang đơn cho trang quản trị, mới nhất trước, kèm khách, ghế và suất.
   * @param {object} filter xem `countAdminOrders` @param {{ skip: number, take: number }} page
   */
  static async findAdminOrders(filter, { skip, take }, db = prisma) {
    return db.order.findMany({
      where: adminOrderWhere(filter),
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      select: {
        id: true, code: true, status: true, total: true, createdAt: true, paidAt: true, checkedInAt: true,
        user: { select: { id: true, email: true, fullName: true } },
        tickets: {
          select: { seatLabel: true, showtime: { select: { startTime: true, movie: { select: { title: true } }, room: { select: { cinema: { select: { name: true } } } } } } },
          orderBy: { seatLabel: 'asc' },
        },
      },
    });
  }

  /** Đơn đầy đủ kèm khách và lịch sử giao dịch (để admin đối soát). @returns {Promise<Order|null>} */
  static async getAdminOrderDetail(orderId, db = prisma) {
    return toOrder(await db.order.findUnique({
      where: { id: orderId },
      include: {
        ...ORDER_INCLUDE,
        user: { select: { id: true, email: true, fullName: true, phone: true } },
        payments: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, txnRef: true, amount: true, status: true, bankCode: true, providerTxnNo: true, responseCode: true, createdAt: true, paidAt: true },
        },
      },
    }));
  }

  /**
   * ⭐ Ghi nhận ĐÃ HOÀN TIỀN: MỘT câu cập nhật có điều kiện (chỉ REFUND_PENDING -> REFUNDED, BR-31): hai admin bấm cùng lúc thì chỉ một người count = 1.
   * @returns {Promise<number>}
   */
  static async markRefundedIfPending(orderId, db = prisma) {
    return (await db.order.updateMany({ where: { id: orderId, status: 'REFUND_PENDING' }, data: { status: 'REFUNDED' } })).count;
  }

  /**
   * Đơn ĐÃ THANH TOÁN có `paidAt` trong [from, to), kèm số vé và (từ vé đầu) phim + rạp — để báo cáo doanh thu.
   * @param {{ from: Date, to: Date }} range
   */
  static async findPaidOrdersForReport({ from, to }, db = prisma) {
    return db.order.findMany({
      where: { status: 'PAID', paidAt: { gte: from, lt: to } },
      select: {
        total: true, paidAt: true, _count: { select: { tickets: true } },
        // Suất lấy từ vé đầu của đơn (mọi vé của một đơn cùng một suất).
        tickets: { take: 1, select: { showtime: { select: { movie: { select: { id: true, title: true } }, room: { select: { cinema: { select: { id: true, name: true } } } } } } } },
      },
    });
  }

  /** Số dòng OrderCombo của một combo (combo đã từng bán thì không xóa). @returns {Promise<number>} */
  static async countOrderCombosOfCombo(comboId, db = prisma) {
    return db.orderCombo.count({ where: { comboId } });
  }
}
