import { prisma, runInTransaction } from '../config/prisma.js';
import { Payment } from '../entities/index.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { buildPaymentUrl, formatVnpDate, sign, verifySignature } from '../lib/vnpay.js';
import * as orderService from './order.service.js';

const requireVnpConfig = () => {
  if (!env.VNP_TMN_CODE || !env.VNP_HASH_SECRET || !env.VNP_URL || !env.VNP_RETURN_URL) {
    throw new AppError('INTERNAL_ERROR', { message: 'Chưa cấu hình VNPay (VNP_TMN_CODE, VNP_HASH_SECRET, VNP_URL, VNP_RETURN_URL).' });
  }
};

/**
 * Tạo giao dịch thanh toán cho đơn và trả link VNPay. Hạn thanh toán = hạn giữ ghế (BR-30).
 * @param {{ userId: string, orderId: string, bankCode?: string, ipAddr?: string }} params
 * @returns {Promise<PaymentLink>}
 * @throws {AppError} NOT_FOUND | FORBIDDEN | ORDER_EXPIRED | ORDER_NOT_PENDING
 */
export async function createPayment({ userId, orderId, bankCode, ipAddr = '127.0.0.1' }) {
  requireVnpConfig();
  const order = await orderService.getPayableOrder({ userId, orderId }); // chủ đơn, PENDING, còn hạn

  // Mỗi lần bấm "Thanh toán" là một giao dịch mới: txnRef = <mã đơn>-<lần thứ n>. UNIQUE chặn trùng.
  let payment;
  for (let attempt = 0; attempt < 3 && !payment; attempt++) {
    const n = (await countPaymentsOfOrder(orderId)) + 1 + attempt;
    try {
      payment = await insertPayment({ orderId, txnRef: `${order.code}-${n}`, amount: order.total, bankCode: bankCode ?? null });
    } catch (err) {
      if (err.code !== 'P2002') throw err;
    }
  }
  if (!payment) throw new AppError('INTERNAL_ERROR');

  const params = {
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: env.VNP_TMN_CODE,
    vnp_Amount: payment.amount * 100, // VNPay quy định nhân 100, bỏ phần thập phân
    vnp_CreateDate: formatVnpDate(new Date()),
    vnp_ExpireDate: formatVnpDate(order.expiresAt),
    vnp_CurrCode: 'VND',
    vnp_IpAddr: ipAddr,
    vnp_Locale: 'vn',
    vnp_OrderInfo: `Thanh toan ve Cinemind ${order.code}`, // không dấu theo yêu cầu VNPay
    vnp_OrderType: 'other',
    vnp_ReturnUrl: env.VNP_RETURN_URL,
    vnp_TxnRef: payment.txnRef,
    ...(bankCode && { vnp_BankCode: bankCode }),
  };
  const paymentUrl = buildPaymentUrl({ baseUrl: env.VNP_URL, params, secret: env.VNP_HASH_SECRET });
  return { paymentId: payment.id, txnRef: payment.txnRef, paymentUrl, expiresAt: order.expiresAt };
}

/** Phản hồi theo định dạng VNPay (04-api-contract mục 3.6). */
const RSP = {
  ok: { RspCode: '00', Message: 'Confirm Success' },
  notFound: { RspCode: '01', Message: 'Order not found' },
  already: { RspCode: '02', Message: 'Order already confirmed' },
  badAmount: { RspCode: '04', Message: 'Invalid amount' },
  badSignature: { RspCode: '97', Message: 'Invalid signature' },
};

/**
 * ⭐ Xác nhận thanh toán từ IPN của VNPay — NƠI DUY NHẤT được chuyển đơn sang PAID.
 * Idempotent (gọi lặp không gây hại) và dùng chung một thuật toán cho IPN đúng hạn lẫn đến muộn
 * (03-database mục 5.7). Không ném lỗi nghiệp vụ: luôn trả object `{ RspCode, Message }` cho VNPay.
 * @param {{ query: Record<string, string> }} params toàn bộ query `vnp_*` VNPay gửi tới
 * @returns {Promise<IpnResponse>}
 */
export async function confirmPayment({ query }) {
  requireVnpConfig();
  // 1. Chữ ký: sai là bỏ qua hoàn toàn, không đụng DB.
  if (!verifySignature(query, env.VNP_HASH_SECRET)) return RSP.badSignature;

  // 2. Giao dịch phải tồn tại và số tiền phải khớp CHÍNH XÁC với số server đã ghi (không tin con số nào từ ngoài).
  const payment = await findPaymentByTxnRef(query.vnp_TxnRef ?? '');
  if (!payment || query.vnp_TmnCode !== env.VNP_TMN_CODE) return RSP.notFound;
  if (!payment.matchesVnpAmount(query.vnp_Amount)) return RSP.badAmount;

  // 3. Đã xử lý rồi (VNPay gọi lặp) -> báo "đã xác nhận", không làm gì thêm.
  if (!payment.isPending()) return RSP.already;

  const rawData = query;
  const succeeded = query.vnp_ResponseCode === '00' && query.vnp_TransactionStatus === '00'; // phải cả hai là 00

  // 4. Thất bại: ghi nhận, đơn giữ nguyên để người dùng thử lại trong thời hạn giữ ghế.
  if (!succeeded) {
    const count = await markPaymentFailedIfPending({
      id: payment.id,
      fields: { responseCode: query.vnp_ResponseCode ?? null, providerTxnNo: query.vnp_TransactionNo ?? null, rawData },
    });
    return count === 1 ? RSP.ok : RSP.already;
  }

  // 5. Thành công: transaction xác nhận. P2002 (ghế đã bị người khác lấy) -> rollback rồi chuyển REFUND_PENDING.
  try {
    const confirmed = await runInTransaction((tx) => confirmInTransaction(tx, payment, query), { maxWait: 10_000, timeout: 15_000 });
    return confirmed ? RSP.ok : RSP.already;
  } catch (err) {
    if (err.code !== 'P2002') throw err;
    // 6. Ghế đã mất (chỉ xảy ra khi IPN đến muộn, BR-31): tiền đã thu nên ghi SUCCESS, đơn chờ hoàn tiền.
    const marked = await runInTransaction(async (tx) => {
      const claimed = await claimPaymentSuccess({ id: payment.id, paidAt: new Date(), fields: { ...paymentFields(query), rawData } }, tx);
      if (claimed === 1) await orderService.markRefundPending(payment.orderId, tx);
      return claimed === 1;
    });
    return marked ? RSP.ok : RSP.already;
  }
}

const paymentFields = (query) => ({
  responseCode: query.vnp_ResponseCode ?? null,
  providerTxnNo: query.vnp_TransactionNo ?? null,
  bankCode: query.vnp_BankCode ?? undefined,
});

/**
 * Phần ruột của transaction xác nhận. Trả false nếu một IPN khác đã xử lý trước (idempotent).
 * Việc chuyển đơn sang PAID (bán vé, mã khuyến mãi, điểm) do `orderService.markPaid` làm trong CÙNG transaction.
 */
async function confirmInTransaction(tx, payment, query) {
  // "Giành" giao dịch: PENDING -> SUCCESS trong MỘT câu lệnh có điều kiện. Hai IPN trùng nhau chạy cùng lúc:
  // cái thứ hai bị chặn chờ cái đầu commit rồi thấy status đã SUCCESS => count = 0 => dừng. Đây là idempotency.
  const claimed = await claimPaymentSuccess({ id: payment.id, paidAt: new Date(), fields: { ...paymentFields(query), rawData: query } }, tx);
  if (claimed === 0) return false;
  await orderService.markPaid({ orderId: payment.orderId, amount: payment.amount, now: new Date() }, tx);
  return true;
}

/**
 * Trạng thái giao dịch cho trang kết quả (P07) hỏi định kỳ. CHỈ ĐỌC — không bao giờ đổi trạng thái đơn.
 * @param {{ userId: string, txnRef: string }} params
 * @returns {Promise<PaymentStatusDto>}
 * @throws {AppError} NOT_FOUND (cả khi không phải chủ giao dịch, để không lộ sự tồn tại của mã)
 */
export async function getPaymentStatus({ userId, txnRef }) {
  const payment = await findPaymentByTxnRef(txnRef);
  const order = payment && (await orderService.getOrderStatus({ orderId: payment.orderId }));
  if (!payment || !order || order.userId !== userId) throw new AppError('NOT_FOUND');
  return { orderId: payment.orderId, orderStatus: order.status, paymentStatus: payment.status };
}

/**
 * CHỈ DÙNG KHI PHÁT TRIỂN/DEMO: giả lập VNPay gọi IPN. Tự dựng một IPN có chữ ký hợp lệ rồi đi qua
 * ĐÚNG hàm confirmPayment như IPN thật, nên kiểm thử luồng này cũng kiểm thử cả phần kiểm chữ ký.
 * @param {{ txnRef: string, result: 'SUCCESS' | 'FAILED' }} params
 * @returns {Promise<IpnResponse>}
 */
export async function simulateIpn({ txnRef, result }) {
  requireVnpConfig();
  const payment = await findPaymentByTxnRef(txnRef);
  if (!payment) throw new AppError('NOT_FOUND');
  const ok = result === 'SUCCESS';
  const query = {
    vnp_TmnCode: env.VNP_TMN_CODE,
    vnp_Amount: String(payment.amount * 100),
    vnp_BankCode: payment.bankCode ?? 'NCB',
    vnp_TxnRef: txnRef,
    vnp_TransactionNo: String(Date.now()),
    vnp_PayDate: formatVnpDate(new Date()),
    vnp_ResponseCode: ok ? '00' : '24', // 24 = khách hủy giao dịch
    vnp_TransactionStatus: ok ? '00' : '02',
  };
  query.vnp_SecureHash = sign(query, env.VNP_HASH_SECRET);
  return confirmPayment({ query });
}

// =============================================================================================
// TRUY VẤN NỘI BỘ (@internal) — bảng Payment. Mỗi hàm MỘT thao tác đọc / ghi; chỉ file này gọi chúng (docs/04 v1.26).
// Tham số cuối `db = prisma`: truyền `tx` khi chạy trong transaction. Lỗi CSDL (vd P2002) đi xuyên ra cho hàm nghiệp vụ xử lý.
// =============================================================================================

/**
 * Số giao dịch đã tạo cho đơn (để đặt `txnRef` = <mã đơn>-<lần thứ n>).
 * @internal
 */
export const countPaymentsOfOrder = (orderId, db = prisma) => db.payment.count({ where: { orderId } });

/**
 * Tạo giao dịch ở trạng thái PENDING. `txnRef` là UNIQUE: trùng thì lỗi Prisma P2002 đi xuyên hàm truy vấn và service thử số kế tiếp.
 * @internal
 * @param {{ orderId: string, txnRef: string, amount: number, bankCode: string|null }} data
 */
export const insertPayment = async ({ orderId, txnRef, amount, bankCode }, db = prisma) =>
  new Payment(await db.payment.create({ data: { orderId, txnRef, amount, bankCode } }));

/**
 * @returns {Promise<Payment|null>} Payment theo mã giao dịch của VNPay (`vnp_TxnRef`)
 * @internal
 */
export const findPaymentByTxnRef = async (txnRef, db = prisma) => {
  const row = await db.payment.findUnique({ where: { txnRef } });
  return row && new Payment(row);
};

/**
 * ⭐ Ghi nhận THẤT BẠI NẾU giao dịch còn PENDING — một câu cập nhật có điều kiện.
 * @internal
 * @param {{ id: string, fields: { responseCode: string|null, providerTxnNo: string|null, rawData: object } }} params
 * @returns {Promise<number>} 1 nếu vừa ghi được, 0 nếu giao dịch đã được xử lý trước đó
 */
export const markPaymentFailedIfPending = async ({ id, fields }, db = prisma) =>
  (await db.payment.updateMany({
    where: { id, status: 'PENDING' },
    data: { status: 'FAILED', responseCode: fields.responseCode, providerTxnNo: fields.providerTxnNo, rawData: fields.rawData },
  })).count;

/**
 * ⭐ "GIÀNH" giao dịch: PENDING -> SUCCESS trong MỘT câu cập nhật có điều kiện. Hai IPN trùng nhau chạy cùng lúc: câu thứ hai
 * bị chặn chờ câu đầu commit rồi thấy status đã SUCCESS => count = 0 => dừng. Đây là cơ chế IDEMPOTENT của IPN.
 * @internal
 * @param {{ id: string, paidAt: Date, fields: { responseCode: string|null, providerTxnNo: string|null, bankCode?: string, rawData: object } }} params
 * @returns {Promise<number>} 1 nếu giành được, 0 nếu IPN khác đã xử lý
 */
export const claimPaymentSuccess = async ({ id, paidAt, fields }, db = prisma) =>
  (await db.payment.updateMany({
    where: { id, status: 'PENDING' },
    data: {
      status: 'SUCCESS', responseCode: fields.responseCode, providerTxnNo: fields.providerTxnNo, bankCode: fields.bankCode, paidAt, rawData: fields.rawData,
    },
  })).count;
