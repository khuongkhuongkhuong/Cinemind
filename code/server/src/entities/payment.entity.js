import { prisma } from '../config/prisma.js';

/**
 * Thực thể Payment (giao dịch thanh toán VNPay): dữ liệu một dòng bảng Payment + hàm nghiệp vụ thuần.
 * Các trường: id, orderId, provider, txnRef, amount, status (PENDING | SUCCESS | FAILED), bankCode, providerTxnNo, responseCode, createdAt, paidAt.
 *
 * ⚠ Việc "giành" giao dịch PENDING -> SUCCESS là một câu UPDATE có điều kiện trong chính lớp này (`claimPaymentSuccess`, idempotent).
 */
export class Payment {
  /** @param {object} data các trường của bảng Payment */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Giao dịch còn chờ xử lý không? Đã SUCCESS / FAILED rồi thì IPN lặp lại chỉ báo "đã xác nhận".
   * @returns {boolean}
   */
  isPending() {
    return this.status === 'PENDING';
  }

  /**
   * `vnp_Amount` VNPay gửi có khớp CHÍNH XÁC số tiền server đã ghi không? (VNPay nhân 100)
   * @param {string|number} vnpAmount
   * @returns {boolean}
   */
  matchesVnpAmount(vnpAmount) {
    return Number(vnpAmount) === this.toVnpAmount();
  }

  /**
   * Số tiền theo đơn vị của VNPay (VND × 100) — quy tắc ×100 chỉ nằm ở đây.
   * @returns {number}
   */
  toVnpAmount() {
    return this.amount * 100;
  }

  /**
   * Kết quả cho trang kết quả thanh toán (GET /payments/:txnRef/status).
   * @param {{ status: string }} order đơn của giao dịch này
   * @returns {import('../types.js').PaymentStatusDto}
   */
  toStatusDto(order) {
    return { orderId: this.orderId, orderStatus: order.status, paymentStatus: this.status };
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG Payment (docs/04 v1.34). Tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // Lỗi CSDL (vd P2002) đi xuyên ra cho hàm nghiệp vụ của service xử lý.
  // ===========================================================================================

  /**
   * Số giao dịch đã tạo cho đơn (để đặt `txnRef` = <mã đơn>-<lần thứ n>).
   * @returns {Promise<number>}
   */
  static async countPaymentsOfOrder(orderId, db = prisma) {
    return db.payment.count({ where: { orderId } });
  }

  /**
   * Tạo giao dịch ở trạng thái PENDING. `txnRef` là UNIQUE: trùng thì lỗi Prisma P2002 đi xuyên hàm truy vấn và service thử số kế tiếp.
   * @param {{ orderId: string, txnRef: string, amount: number, bankCode: string|null }} data
   * @returns {Promise<Payment>}
   */
  static async insertPayment({ orderId, txnRef, amount, bankCode }, db = prisma) {
    return new Payment(await db.payment.create({ data: { orderId, txnRef, amount, bankCode } }));
  }

  /**
   * @returns {Promise<Payment|null>} Payment theo mã giao dịch của VNPay (`vnp_TxnRef`)
   */
  static async findPaymentByTxnRef(txnRef, db = prisma) {
    const row = await db.payment.findUnique({ where: { txnRef } });
    return row && new Payment(row);
  }

  /**
   * ⭐ Ghi nhận THẤT BẠI NẾU giao dịch còn PENDING — một câu cập nhật có điều kiện.
   * @param {{ id: string, fields: { responseCode: string|null, providerTxnNo: string|null, rawData: object } }} params
   * @returns {Promise<number>} 1 nếu vừa ghi được, 0 nếu giao dịch đã được xử lý trước đó
   */
  static async markPaymentFailedIfPending({ id, fields }, db = prisma) {
    return (await db.payment.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'FAILED', responseCode: fields.responseCode, providerTxnNo: fields.providerTxnNo, rawData: fields.rawData },
    })).count;
  }

  /**
   * ⭐ "GIÀNH" giao dịch: PENDING -> SUCCESS trong MỘT câu cập nhật có điều kiện. Hai IPN trùng nhau chạy cùng lúc: câu thứ hai
   * bị chặn chờ câu đầu commit rồi thấy status đã SUCCESS => count = 0 => dừng. Đây là cơ chế IDEMPOTENT của IPN.
   * @param {{ id: string, paidAt: Date, fields: { responseCode: string|null, providerTxnNo: string|null, bankCode?: string, rawData: object } }} params
   * @returns {Promise<number>} 1 nếu giành được, 0 nếu IPN khác đã xử lý
   */
  static async claimPaymentSuccess({ id, paidAt, fields }, db = prisma) {
    return (await db.payment.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: 'SUCCESS', responseCode: fields.responseCode, providerTxnNo: fields.providerTxnNo, bankCode: fields.bankCode, paidAt, rawData: fields.rawData,
      },
    })).count;
  }
}
