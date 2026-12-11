/**
 * Thực thể Payment (giao dịch thanh toán VNPay): dữ liệu một dòng bảng Payment + hàm nghiệp vụ thuần.
 * Các trường: id, orderId, provider, txnRef, amount, status (PENDING | SUCCESS | FAILED), bankCode, providerTxnNo, responseCode, createdAt, paidAt.
 *
 * ⚠ Chỉ KIỂM TRA. Việc "giành" giao dịch PENDING -> SUCCESS vẫn là một câu UPDATE có điều kiện trong payment.service (idempotent).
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
}
