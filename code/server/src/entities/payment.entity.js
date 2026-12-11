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
    return Number(vnpAmount) === this.amount * 100;
  }
}
