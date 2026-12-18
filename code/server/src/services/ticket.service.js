import { Ticket } from '../entities/index.js';

// Service phụ trách thực thể Ticket (docs/04 mục 5.2). Hàm nhận tham số cuối `db` được GỌI TRONG transaction của service khác:
// truyền `tx` vào đó; không truyền thì dùng kết nối mặc định.

/**
 * Trạng thái các ghế đang bị chiếm của một suất. Vé HELD của đơn đã quá hạn coi như ghế trống ("dọn lười").
 * @param {{ showtimeId: string, now?: Date }} params
 * @returns {Promise<SeatStatusMap>} seatId -> trạng thái (ghế không có trong Map là trống)
 */
export async function getSeatStatuses({ showtimeId, now = new Date() }) {
  const rows = await Ticket.listOccupiedTicketsOfShowtime(showtimeId);
  const map = new Map();
  for (const t of rows) {
    const status = t.getOccupyStatus(now); // SOLD | HELD còn hạn | null (HELD quá hạn = trống)
    if (status) map.set(t.seatId, status);
  }
  return map;
}

/**
 * Số ghế đang bị chiếm (SOLD hoặc HELD còn hạn) của mỗi suất.
 * @param {{ showtimeIds: string[], now?: Date }} params
 * @returns {Promise<Map<string, number>>} showtimeId -> số ghế (suất không có ghế bị chiếm thì không có trong Map)
 */
export async function countTakenSeatsByShowtime({ showtimeIds, now = new Date() }) {
  const counts = new Map();
  for (const { showtimeId } of await Ticket.listTakenTicketShowtimeIds({ showtimeIds, now })) counts.set(showtimeId, (counts.get(showtimeId) ?? 0) + 1);
  return counts;
}

/**
 * ⭐ Giữ ghế cho đơn: dọn lười vé quá hạn trên các ghế này rồi chèn TẤT CẢ vé trong một câu lệnh (P2002 nếu trùng ghế).
 * Gọi trong transaction của order.service (truyền `tx`).
 * @param {{ orderId: string, showtimeId: string, seats: Array<{ seatId: string, seatLabel: string, seatType: string, price: number }>, now: Date }} params
 * @param {object} [db]
 * @returns {Promise<void>}
 * @throws lỗi Prisma P2002 khi một ghế đã thuộc vé khác (service gọi dịch sang SEAT_UNAVAILABLE)
 */
export async function holdTickets({ orderId, showtimeId, seats, now }, db) {
  const seatIds = seats.map((s) => s.seatId);
  await Ticket.releaseExpiredHeldTickets({ showtimeId, seatIds, now }, db);
  await Ticket.insertTickets(seats.map((s) => ({ orderId, showtimeId, ...s })), db);
}

/**
 * Ghế (trong danh sách) đang bị người khác chiếm — để báo ghế nào vừa bị lấy.
 * @param {{ showtimeId: string, seatIds: string[], now?: Date }} params
 * @returns {Promise<TakenSeat[]>}
 */
export async function findTakenSeats({ showtimeId, seatIds, now = new Date() }) {
  return (await Ticket.findTakenTickets({ showtimeId, seatIds, now })).map((t) => ({ seatId: t.seatId, label: t.seatLabel }));
}

/**
 * Nhả vé HELD của các đơn (hủy đơn, BR-03, hết hạn, lệch tiền). Vé vẫn còn làm lịch sử, chỉ chuyển sang RELEASED.
 * @param {string[]} orderIds
 * @param {object} [db]
 * @returns {Promise<number>} số vé đã nhả
 */
export const releaseTicketsOfOrders = (orderIds, db) => Ticket.releaseTicketsOfOrders(orderIds, db);

/**
 * ⭐ Bán mọi vé của đơn (IPN). Ném P2002 nếu một ghế đã thuộc vé khác — người gọi ROLLBACK và chuyển đơn sang REFUND_PENDING.
 * @param {{ orderId: string, now: Date }} params
 * @param {object} [db]
 * @returns {Promise<void>}
 */
export async function sellTicketsOfOrder({ orderId, now }, db) {
  const tickets = await Ticket.listTicketsOfOrder(orderId, db);
  if (tickets.length === 0) return; // đơn không có vé (không xảy ra với đơn tạo qua holdSeats)
  const { showtimeId } = tickets[0]; // mọi vé của một đơn cùng một suất
  // Nhả vé HELD quá hạn của NGƯỜI KHÁC trên các ghế của đơn, để vé của đơn này chiếm lại được (IPN đến muộn).
  await Ticket.releaseExpiredHeldTickets({ showtimeId, seatIds: tickets.map((t) => t.seatId), now, exceptOrderId: orderId }, db);
  for (const t of tickets) await Ticket.markTicketSold({ ticketId: t.id, data: t.toSoldData() }, db);
}

/**
 * Suất đã có người mua / giữ chưa (không cho sửa / hủy suất)?
 * @param {{ showtimeId: string, now?: Date }} params
 * @param {object} [db]
 * @returns {Promise<boolean>}
 */
export async function hasActiveSales({ showtimeId, now = new Date() }, db) {
  return (await Ticket.countActiveSalesOfShowtime({ showtimeId, now }, db)) > 0;
}

/**
 * Trong các suất đã cho, có vé nào đang được mua / giữ không? (cùng định nghĩa với `hasActiveSales`)
 * @param {{ showtimeIds: string[], now?: Date }} params
 * @param {object} [db]
 * @returns {Promise<boolean>}
 */
export async function hasActiveSalesInShowtimes({ showtimeIds, now = new Date() }, db) {
  return (await Ticket.countActiveSalesOfShowtime({ showtimeId: { in: showtimeIds }, now }, db)) > 0;
}

/**
 * Rạp có suất CHƯA chiếu, còn mở, đã có người mua / giữ vé không? (cùng định nghĩa "đã bán" với sửa / hủy suất)
 * @param {{ cinemaId: string, now?: Date }} params
 * @param {object} [db]
 * @returns {Promise<boolean>}
 */
export async function hasUpcomingSalesInCinema({ cinemaId, now = new Date() }, db) {
  return (await Ticket.countUpcomingSalesOfCinema({ cinemaId, now }, db)) > 0;
}
