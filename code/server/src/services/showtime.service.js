import { runInTransaction } from '../config/prisma.js';
import { AppError } from '../utils/AppError.js';
import { VN_OFFSET_MS, toVnClock } from '../lib/time.js';
import { getBasePrice } from './pricing.service.js';
import { buildMeta, toSkipTake } from '../utils/pagination.js';
import { findCitiesByName, getActiveCinemaSummary } from './catalog.service.js';
import { Showtime, Room } from '../entities/index.js';
import * as movieService from './movie.service.js';
import * as roomService from './room.service.js';
import * as ticketService from './ticket.service.js';
import * as seatService from './seat.service.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** "2026-10-02" (theo giờ VN) -> khoảng [00:00, 24:00) của ngày đó, tính bằng mốc UTC. */
export function vnDayRange(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 1, d) - VN_OFFSET_MS);
  return { from, to: new Date(from.getTime() + 24 * 3600_000) };
}

/**
 * Dòng Showtime (kèm phim / phòng / rạp) -> ShowtimeDetail (04-api-contract mục 3.3). Hàm thuần.
 * @param {ShowtimeWithDetail} s
 * @param {Date} now
 * @returns {ShowtimeDetail}
 */
export const toDetail = (s, now) => ({
  id: s.id,
  startTime: s.startTime,
  endTime: s.endTime,
  format: s.format,
  audio: s.audio,
  isOpenForSale: s.isOpenForSale(now),
  movie: s.movie,
  cinema: { id: s.room.cinema.id, name: s.room.cinema.name },
  room: { id: s.room.id, name: s.room.name },
});

/**
 * Lịch chiếu của một phim trong một ngày, nhóm theo rạp -> (định dạng, phụ đề/lồng tiếng).
 * @param {{ movieId: string, date: string, cityId: string }} params date dạng YYYY-MM-DD (giờ VN)
 * @returns {Promise<MovieSchedule>}
 * @throws {AppError} NOT_FOUND
 */
export async function listShowtimesByMovie({ movieId, date, cityId }) {
  if (!(await movieService.movieExists(movieId))) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phim.' });

  const { from, to } = vnDayRange(date);
  const now = new Date();
  const rows = await Showtime.listOpenShowtimesOfMovie({ movieId, from, to, cityId });

  // Gom nhóm trong bộ nhớ: dữ liệu một phim / một ngày / một thành phố rất nhỏ.
  const byCinema = new Map();
  for (const s of rows) {
    const { cinema } = s.room;
    if (!byCinema.has(cinema.id)) byCinema.set(cinema.id, { cinema, groups: new Map() });
    const groups = byCinema.get(cinema.id).groups;
    const key = `${s.format}|${s.audio}`;
    if (!groups.has(key)) groups.set(key, { format: s.format, audio: s.audio, showtimes: [] });
    groups.get(key).showtimes.push({ id: s.id, startTime: s.startTime, isOpenForSale: s.isOpenForSale(now) });
  }
  return {
    date,
    cinemas: [...byCinema.values()].map(({ cinema, groups }) => ({ cinema, groups: [...groups.values()] })),
  };
}

/**
 * Chi tiết một suất chiếu.
 * @param {{ showtimeId: string }} params
 * @returns {Promise<ShowtimeDetail>}
 * @throws {AppError} NOT_FOUND
 */
export async function getShowtime({ showtimeId }) {
  return toDetail(await loadShowtime({ showtimeId, withDetail: true }), new Date());
}

/**
 * Nạp một suất chiếu từ CSDL; dùng chung cho các service khác (seat, order) để cùng một thông báo NOT_FOUND.
 * @param {{ showtimeId: string, withDetail?: boolean }} params `withDetail`: kèm phim / phòng / rạp (cho `toDetail`)
 * @returns {Promise<ShowtimeWithDetail|Showtime>} dòng Showtime (kèm phim / phòng / rạp nếu `withDetail`)
 * @throws {AppError} NOT_FOUND
 */
export async function loadShowtime({ showtimeId, withDetail = false }) {
  const row = await (withDetail ? Showtime.getShowtimeDetail(showtimeId) : Showtime.getShowtimeById(showtimeId));
  if (!row) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy suất chiếu.' });
  return row;
}

/**
 * Suất chiếu CÒN MỞ BÁN (BR-04) — order.service gọi khi giữ ghế.
 * @param {{ showtimeId: string, now?: Date }} params
 * @returns {Promise<ShowtimeWithDetail>}
 * @throws {AppError} NOT_FOUND | SHOWTIME_CLOSED
 */
export async function getOpenShowtime({ showtimeId, now = new Date() }) {
  const showtime = await loadShowtime({ showtimeId, withDetail: true }); // kèm phòng / rạp để chặn phòng ngưng, rạp tắt
  if (!showtime.isOpenForSale(now)) throw new AppError('SHOWTIME_CLOSED');
  return showtime;
}

// =============================================================================================
// QUẢN TRỊ SUẤT CHIẾU (ADMIN) — tạo / sửa / hủy suất, chặn trùng giờ trong cùng phòng.
// =============================================================================================

/**
 * Có suất khác (chưa hủy) trong CÙNG PHÒNG bị chồng lấn thời gian không? Hai khoảng [s1,e1) và [s2,e2) chồng nhau
 * khi s1 < e2 VÀ e1 > s2. Hai suất nối đuôi nhau (suất sau bắt đầu đúng lúc suất trước kết thúc) KHÔNG tính là trùng.
 */
const findConflict = (tx, { roomId, startTime, endTime, excludeId }) => Showtime.findOverlapInRoom({ roomId, startTime, endTime, excludeId }, tx);

/** Suất đã có người mua/giữ chưa? (vé SOLD, HELD còn hạn, hoặc đơn REFUND_PENDING). Có thì không được sửa/hủy. */
const hasSales = (db, showtimeId) => ticketService.hasActiveSales({ showtimeId }, db);

/**
 * Chạy `work(tx)` trong transaction ĐÃ KHÓA theo phòng. Hai admin cùng tạo suất chồng lấn trong một phòng: "kiểm tra có
 * trùng không rồi mới ghi" là check-then-insert nên bị race. Khóa tư vấn (advisory lock) theo roomId xếp họ thành hàng
 * (tự nhả khi transaction kết thúc): người sau sẽ thấy suất của người trước và nhận SHOWTIME_OVERLAP.
 */
export const withRoomLock = (roomId, work) =>
  runInTransaction(async (tx) => {
    await Room.lockRoom(tx, roomId);
    return work(tx);
  }, { maxWait: 10_000, timeout: 15_000 });

const overlapError = (conflict) => new AppError('SHOWTIME_OVERLAP', { details: { conflictShowtimeId: conflict.id } });
const fieldError = (field, message) => new AppError('VALIDATION_ERROR', { details: { fields: { [field]: message } } });

/**
 * Danh sách suất chiếu cho trang quản trị.
 * @param {{ cinemaId?: string, roomId?: string, date?: string, page: number, pageSize: number }} params date: YYYY-MM-DD (giờ VN)
 * @returns {Promise<Page<AdminShowtimeListItem>>}
 */
export async function listAdminShowtimes({ cinemaId, roomId, date, page, pageSize }) {
  const range = date ? vnDayRange(date) : {};
  const filter = { roomId, cinemaId, from: range.from, to: range.to };
  const [total, rows] = await Promise.all([
    Showtime.countAdminShowtimes(filter),
    Showtime.findAdminShowtimes(filter, toSkipTake({ page, pageSize })),
  ]);
  const booked = rows.length
    ? await ticketService.countTakenSeatsByShowtime({ showtimeIds: rows.map((s) => s.id), now: new Date() })
    : new Map();
  return { items: rows.map((s) => ({ ...s.toAdminDto(), bookedSeats: booked.get(s.id) ?? 0 })), meta: buildMeta({ page, pageSize }, total) };
}

/**
 * Tạo suất chiếu. Server tự tính `endTime` (thời lượng phim + 15 phút dọn phòng) và `basePrice` từ bảng giá nếu không gửi.
 * @param {{ movieId: string, roomId: string, startTime: Date, format: string, audio: string, basePrice?: number }} params
 * @returns {Promise<AdminShowtime>} suất vừa tạo
 * @throws {AppError} NOT_FOUND | VALIDATION_ERROR | SHOWTIME_OVERLAP
 */
export async function createShowtime({ movieId, roomId, startTime, format, audio, basePrice }) {
  if (startTime.getTime() <= Date.now()) throw fieldError('startTime', 'Giờ chiếu phải ở tương lai.');
  const [movie, room] = await Promise.all([
    movieService.getMovieById(movieId),
    roomService.getRoomById(roomId),
  ]);
  if (!movie) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phim.' });
  if (!room?.isUsable()) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phòng chiếu.' });

  const endTime = movie.calcEndTime(startTime);
  const price = basePrice ?? (await getBasePrice({ format, startTime })).basePrice;

  const created = await withRoomLock(roomId, async (tx) => {
    const conflict = await findConflict(tx, { roomId, startTime, endTime });
    if (conflict) throw overlapError(conflict);
    return Showtime.insertShowtime({ movieId, roomId, startTime, endTime, format, audio, basePrice: price }, tx);
  });
  return created.toAdminDto();
}

export const BULK_LIMIT = 200; // số suất tối đa của một lần tạo hàng loạt

/** Xét từng suất theo thứ tự giờ: đã qua / trùng suất đang có / trùng suất đứng trước trong lô / tạo được. */
function judgeCandidates(candidates, existing, now) {
  const accepted = [];
  return candidates.map((c) => {
    if (c.startTime <= now) return { ...c, result: 'PAST', conflict: null };
    const slot = new Showtime({ startTime: c.startTime, endTime: c.endTime }); // khoảng thời gian của ứng viên, để gọi overlaps
    const clash = existing.find((e) => e.overlaps(slot));
    if (clash) {
      const conflict = { showtimeId: clash.id, movieTitle: clash.movie.title, startTime: clash.startTime, endTime: clash.endTime };
      return { ...c, result: 'OVERLAP', conflict };
    }
    const inBatch = accepted.find((a) => a.overlaps(slot));
    if (inBatch) {
      return { ...c, result: 'BATCH_OVERLAP', conflict: { showtimeId: null, movieTitle: null, startTime: inBatch.startTime, endTime: inBatch.endTime } };
    }
    accepted.push(slot);
    return { ...c, result: 'OK', conflict: null };
  });
}

/**
 * Tạo nhiều suất một lần cho MỘT phim trong MỘT phòng: mỗi (ngày × giờ) một suất, giờ Việt Nam.
 * Suất lỗi bị bỏ qua và nêu lý do; `dryRun` chỉ xem trước, không ghi gì.
 * @param {{ movieId: string, roomId: string, dates: string[], times: string[], format: string, audio: string, basePrice?: number, dryRun?: boolean }} params
 *   `dates`: YYYY-MM-DD · `times`: HH:mm
 * @returns {Promise<BulkShowtimeResult>}
 * @throws {AppError} NOT_FOUND | VALIDATION_ERROR
 */
export async function createShowtimesBulk({ movieId, roomId, dates, times, format, audio, basePrice, dryRun = false }) {
  const days = [...new Set(dates)].sort();
  const hours = [...new Set(times)].sort();
  if (days.length * hours.length > BULK_LIMIT) throw fieldError('dates', `Mỗi lần tạo tối đa ${BULK_LIMIT} suất.`);
  const [movie, room] = await Promise.all([movieService.getMovieById(movieId), roomService.getRoomById(roomId)]);
  if (!movie || movie.status === 'ENDED') throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phim đang hoặc sắp chiếu.' });
  if (!room?.isUsable()) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phòng chiếu.' });

  const candidates = [];
  for (const date of days) {
    const { from } = vnDayRange(date); // 00:00 giờ VN
    // Giá theo bảng giá chỉ phụ thuộc ngày (thường / cuối tuần): tra một lần cho mỗi ngày.
    const price = basePrice ?? (await getBasePrice({ format, startTime: new Date(from.getTime() + 12 * 3600_000) })).basePrice;
    for (const time of hours) {
      const startTime = new Date(from.getTime() + minutesOf(time) * 60_000);
      candidates.push({ date, time, startTime, endTime: movie.calcEndTime(startTime), basePrice: price });
    }
  }
  const span = { roomId, from: candidates[0].startTime, to: candidates.at(-1).endTime };
  const summarize = (items) => {
    const okCount = items.filter((i) => i.result === 'OK').length;
    return { dryRun, okCount, skippedCount: items.length - okCount, items };
  };

  if (dryRun) return summarize(judgeCandidates(candidates, await Showtime.findOpenShowtimesInRoom(span), new Date()));

  return withRoomLock(roomId, async (tx) => {
    // Xét lại SAU KHI khóa phòng: từ lúc xem trước đến giờ người khác có thể đã thêm suất.
    const items = judgeCandidates(candidates, await Showtime.findOpenShowtimesInRoom(span, tx), new Date());
    const rows = items.filter((i) => i.result === 'OK')
      .map((i) => ({ movieId, roomId, startTime: i.startTime, endTime: i.endTime, format, audio, basePrice: i.basePrice }));
    if (rows.length) await Showtime.insertShowtimes(rows, tx);
    return summarize(items);
  });
}

/**
 * Sửa suất chiếu. Suất đã có người mua/giữ thì không sửa được (RESOURCE_IN_USE).
 * Đổi giờ hoặc định dạng mà không gửi `basePrice` thì giá gốc được tính lại từ bảng giá.
 * @param {{ showtimeId: string, movieId?: string, roomId?: string, startTime?: Date, format?: string, audio?: string, basePrice?: number }} params
 * @returns {Promise<AdminShowtime>}
 * @throws {AppError} NOT_FOUND | VALIDATION_ERROR | RESOURCE_IN_USE | SHOWTIME_OVERLAP
 */
export async function updateShowtime({ showtimeId, ...changes }) {
  const current = await Showtime.getShowtimeWithMovie(showtimeId);
  if (!current) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy suất chiếu.' });
  if (current.status !== 'OPEN') throw new AppError('RESOURCE_IN_USE', { message: 'Suất đã hủy không sửa được.' });

  const next = {
    movieId: changes.movieId ?? current.movieId,
    roomId: changes.roomId ?? current.roomId,
    startTime: changes.startTime ?? current.startTime,
    format: changes.format ?? current.format,
    audio: changes.audio ?? current.audio,
  };
  if (changes.startTime && next.startTime.getTime() <= Date.now()) throw fieldError('startTime', 'Giờ chiếu phải ở tương lai.');
  const movie = next.movieId === current.movieId ? current.movie : await movieService.getMovieById(next.movieId);
  if (!movie) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phim.' });
  if (next.roomId !== current.roomId) {
    const room = await roomService.getRoomById(next.roomId);
    if (!room?.isUsable()) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phòng chiếu.' });
  }
  const endTime = movie.calcEndTime(next.startTime);
  const repriced = changes.startTime || changes.format; // đổi giờ hoặc định dạng => giá gốc có thể đổi theo
  const basePrice = changes.basePrice
    ?? (repriced ? (await getBasePrice({ format: next.format, startTime: next.startTime })).basePrice : current.basePrice);

  const updated = await withRoomLock(next.roomId, async (tx) => {
    if (await hasSales(tx, showtimeId)) {
      throw new AppError('RESOURCE_IN_USE', { message: 'Suất đã có người đặt vé nên không thể sửa.' });
    }
    const conflict = await findConflict(tx, { roomId: next.roomId, startTime: next.startTime, endTime, excludeId: showtimeId });
    if (conflict) throw overlapError(conflict);
    return Showtime.updateShowtimeById(showtimeId, { ...next, endTime, basePrice }, tx);
  });
  return updated.toAdminDto();
}

/**
 * Hủy suất chiếu (không xóa, để giữ lịch sử). Suất đã có người mua/giữ thì phải xử lý đơn trước (RESOURCE_IN_USE).
 * Gọi lại trên suất đã hủy: trả nguyên suất đó (idempotent).
 * @param {{ showtimeId: string }} params
 * @returns {Promise<AdminShowtime>}
 * @throws {AppError} NOT_FOUND | RESOURCE_IN_USE
 */
export async function cancelShowtime({ showtimeId }) {
  const current = await Showtime.getShowtimeRoomAndStatus(showtimeId);
  if (!current) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy suất chiếu.' });
  const updated = await withRoomLock(current.roomId, async (tx) => {
    if (current.status === 'CANCELLED') return Showtime.getAdminShowtime(showtimeId, tx);
    if (await hasSales(tx, showtimeId)) {
      throw new AppError('RESOURCE_IN_USE', { message: 'Suất đã có người đặt vé; hãy xử lý các đơn trước khi hủy.' });
    }
    return Showtime.updateShowtimeById(showtimeId, { status: 'CANCELLED' }, tx);
  });
  return updated.toAdminDto();
}

/**
 * Phòng đã từng có suất chiếu chưa (kể cả đã qua / đã hủy)? room.service gọi trước khi xóa phòng.
 * @param {{ roomId: string }} params
 * @param {object} [db]
 * @returns {Promise<boolean>}
 */
export async function roomHasShowtimes({ roomId }, db) {
  return (await Showtime.countAdminShowtimes({ roomId }, db)) > 0;
}

/**
 * Phòng còn suất CHƯA chiếu, còn mở, đã có người mua / giữ vé không? room.service gọi trước khi ngưng phòng.
 * @param {{ roomId: string, now?: Date }} params
 * @param {object} [db]
 * @returns {Promise<boolean>}
 */
export async function roomHasUpcomingSales({ roomId, now = new Date() }, db) {
  const showtimeIds = (await Showtime.listUpcomingShowtimeIds({ roomId, now }, db)).map((s) => s.id);
  return showtimeIds.length > 0 && ticketService.hasActiveSalesInShowtimes({ showtimeIds, now }, db);
}

/**
 * Lịch chiếu của MỘT RẠP trong một ngày, nhóm theo phim -> (định dạng, phụ đề/lồng tiếng) (docs 3.2b).
 * Chỉ suất OPEN; rạp đã tắt coi như không tồn tại với khách.
 * @param {{ cinemaId: string, date: string }} params date dạng YYYY-MM-DD (giờ VN)
 * @returns {Promise<CinemaSchedule>}
 * @throws {AppError} NOT_FOUND
 */
export async function listShowtimesByCinema({ cinemaId, date }) {
  const cinema = await getActiveCinemaSummary(cinemaId);
  if (!cinema) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy rạp.' });

  const { from, to } = vnDayRange(date);
  const now = new Date();
  const rows = await Showtime.listOpenShowtimesOfCinema({ cinemaId, from, to });

  const byMovie = new Map();
  for (const s of rows) {
    if (!byMovie.has(s.movie.id)) byMovie.set(s.movie.id, { movie: s.movie, groups: new Map() });
    const { groups } = byMovie.get(s.movie.id);
    const key = `${s.format}|${s.audio}`;
    if (!groups.has(key)) groups.set(key, { format: s.format, audio: s.audio, showtimes: [] });
    groups.get(key).showtimes.push({ id: s.id, startTime: s.startTime, isOpenForSale: s.isOpenForSale(now) });
  }
  return {
    date,
    cinema,
    movies: [...byMovie.values()].map(({ movie, groups }) => ({ movie, groups: [...groups.values()] })),
  };
}

// =============================================================================================
// DÀNH CHO TRỢ LÝ AI (docs/07 mục 2, 10): tìm suất chiếu dạng danh sách phẳng. (Gợi ý ghế / xem trước giữ ghế nay ở seat.service.)
// =============================================================================================

/**
 * Tìm các suất chiếu CÒN MỞ BÁN trong một ngày, kết quả phẳng (dễ đọc cho LLM), kèm số ghế còn trống.
 * @param {{ date: string, movieId?: string, cinemaId?: string, cityId?: string, cityName?: string,
 *   timeFrom?: string, timeTo?: string, format?: 'F2D'|'F3D'|'IMAX', limit?: number }} params
 *   `date`: YYYY-MM-DD (giờ VN, bắt buộc) · `timeFrom`/`timeTo`: HH:mm giờ VN · `cityName`: tên thành phố, không dấu cũng được.
 * @returns {Promise<ShowtimeSearchItem[]>}
 *   Sắp theo giờ chiếu; suất đã đóng bán (BR-04) và suất đã hủy không có trong kết quả.
 * @throws {AppError} VALIDATION_ERROR
 */
export async function findShowtimes({ date, movieId, cinemaId, cityId, cityName, timeFrom, timeTo, format, limit = 20 } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || Number.isNaN(Date.parse(date))) throw fieldError('date', 'Ngày phải có dạng YYYY-MM-DD.');
  if (timeFrom && !HHMM.test(timeFrom)) throw fieldError('timeFrom', 'Giờ phải có dạng HH:mm.');
  if (timeTo && !HHMM.test(timeTo)) throw fieldError('timeTo', 'Giờ phải có dạng HH:mm.');

  let cityIds = cityId ? [cityId] : undefined;
  if (cityName) {
    cityIds = (await findCitiesByName(cityName)).map((c) => c.id);
    if (cityIds.length === 0) return [];
  }

  const { from, to } = vnDayRange(date);
  const now = new Date();
  const rows = await Showtime.searchOpenShowtimes({ from, to, movieId, format, cinemaId, cityIds });

  const open = rows.filter((s) => {
    if (!s.isOpenForSale(now)) return false;
    const local = toVnClock(s.startTime);
    const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
    return (!timeFrom || minutes >= minutesOf(timeFrom)) && (!timeTo || minutes <= minutesOf(timeTo));
  }).slice(0, Math.min(Math.max(1, limit), 50));
  if (open.length === 0) return [];

  // Số ghế còn trống = ghế dùng được của phòng − ghế đã bán hoặc đang được giữ còn hạn (giữ quá hạn coi như trống: dọn lười).
  const [seatsOfRoom, takenOf] = await Promise.all([
    seatService.countActiveSeatsByRoom([...new Set(open.map((s) => s.roomId))]),
    ticketService.countTakenSeatsByShowtime({ showtimeIds: open.map((s) => s.id), now }),
  ]);

  return open.map((s) => {
    const local = toVnClock(s.startTime).toISOString();
    return {
      showtimeId: s.id,
      movieId: s.movie.id,
      movieTitle: s.movie.title,
      cinemaId: s.room.cinema.id,
      cinemaName: s.room.cinema.name,
      startTime: s.startTime,
      startTimeLocal: local.slice(11, 16),
      dateLocal: local.slice(0, 10),
      format: s.format,
      audio: s.audio,
      basePrice: s.basePrice,
      availableSeatCount: Math.max(0, (seatsOfRoom.get(s.roomId) ?? 0) - (takenOf.get(s.id) ?? 0)),
    };
  });
}

/**
 * Phim còn suất CHƯA chiếu, còn mở không? (chặn đổi thời lượng / ngừng chiếu)
 * @param {{ movieId: string }} params
 * @returns {Promise<boolean>}
 */
export async function hasUpcomingShowtimesOfMovie({ movieId }) {
  return (await Showtime.countUpcomingOpenShowtimesOfMovie({ movieId, now: new Date() })) > 0;
}

/**
 * Số suất của một phim (mọi trạng thái, kể cả đã qua / đã hủy).
 * @param {{ movieId: string }} params
 * @returns {Promise<number>}
 */
export const countShowtimesOfMovie = ({ movieId }) => Showtime.countShowtimesOfMovie(movieId);
