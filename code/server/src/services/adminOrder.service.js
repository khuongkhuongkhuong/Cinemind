import { AppError } from '../utils/AppError.js';
import { escapeLike } from '../lib/text.js';
import { buildMeta, toSkipTake } from '../utils/pagination.js';
import { Order } from '../entities/index.js';
import { vnDayRange } from './showtime.service.js';

/**
 * Danh sách đơn cho trang quản trị: lọc theo trạng thái, khoảng ngày tạo (giờ VN), tìm theo mã đơn / email / họ tên.
 * @param {{ status?: string, from?: string, to?: string, q?: string, page: number, pageSize: number }} params from/to: YYYY-MM-DD
 * @returns {Promise<{ items: object[], meta: object }>}
 */
export async function listAdminOrders({ status, from, to, q, page, pageSize }) {
  const keyword = q?.trim();
  const filter = {
    status,
    createdFrom: from && vnDayRange(from).from,
    createdTo: to && vnDayRange(to).to, // `to` gồm cả ngày đó
    ...(keyword && { codeLike: escapeLike(keyword.toUpperCase()), textLike: escapeLike(keyword) }),
  };
  const [total, rows] = await Promise.all([
    Order.countAdminOrders(filter),
    Order.findAdminOrders(filter, toSkipTake({ page, pageSize })),
  ]);
  const items = rows.map(({ tickets, ...o }) => {
    const { showtime } = tickets[0]; // suất lấy từ vé đầu (mọi vé của một đơn cùng một suất)
    return {
      ...o,
      seatLabels: tickets.map((s) => s.seatLabel),
      showtime: { startTime: showtime.startTime, movieTitle: showtime.movie.title, cinemaName: showtime.room.cinema.name },
    };
  });
  return { items, meta: buildMeta({ page, pageSize }, total) };
}

/**
 * Chi tiết một đơn (bất kể của ai) kèm khách hàng và lịch sử giao dịch — để admin đối soát.
 * @param {{ orderId: string }} params
 * @returns {Promise<object>} `Order` + `createdAt` + `user` + `payments[]`
 * @throws {AppError} NOT_FOUND
 */
export async function getAdminOrder({ orderId }) {
  const order = await Order.getAdminOrderDetail(orderId);
  if (!order) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy đơn hàng.' });
  return { ...order.toDto(), createdAt: order.createdAt, user: order.user, payments: order.payments };
}

/**
 * Ghi nhận ĐÃ HOÀN TIỀN thủ công: chỉ REFUND_PENDING -> REFUNDED (BR-31). Hệ thống không tự chuyển tiền;
 * admin hoàn qua cổng VNPay rồi bấm xác nhận ở đây.
 * Là MỘT câu cập nhật có điều kiện nên hai admin bấm cùng lúc thì chỉ một người thành công (người kia nhận lỗi).
 * @param {{ orderId: string }} params
 * @returns {Promise<object>} đơn sau khi cập nhật (như getAdminOrder)
 * @throws {AppError} NOT_FOUND | ORDER_NOT_PENDING (đơn không ở trạng thái chờ hoàn tiền)
 */
export async function refundOrder({ orderId }) {
  const count = await Order.markRefundedIfPending(orderId);
  if (count === 0) {
    const exists = await Order.findOrderStatus(orderId);
    if (!exists) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy đơn hàng.' });
    throw new AppError('ORDER_NOT_PENDING', { message: 'Chỉ đơn đang chờ hoàn tiền mới ghi nhận hoàn tiền được.' });
  }
  return getAdminOrder({ orderId });
}
