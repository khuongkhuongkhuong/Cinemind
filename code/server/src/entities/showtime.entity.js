import { prisma } from '../config/prisma.js';
import { Movie } from './movie.entity.js';
import { Room } from './room.entity.js';

// ---- Hằng dùng cho truy vấn (Showtime) ----

/** Phim + phòng + rạp của suất (cho ShowtimeDetail). */
const SHOWTIME_INCLUDE = {
  movie: { select: { id: true, title: true, ageRating: true, posterUrl: true } },
  room: { select: { id: true, name: true, isActive: true, cinema: { select: { id: true, name: true, isActive: true } } } },
};

/** Các trường suất cho trang quản trị. */
const ADMIN_SELECT = {
  id: true, startTime: true, endTime: true, format: true, audio: true, basePrice: true, status: true,
  movie: { select: { id: true, title: true } },
  room: { select: { id: true, name: true, cinema: { select: { id: true, name: true } } } },
};

/** Tạo thực thể Showtime từ dòng Prisma (giữ nguyên `null`). */
const toShowtime = (row) => (row ? new Showtime(row) : row);

/** Điều kiện lọc của trang quản trị: phòng, rạp, khoảng thời gian [from, to). */
const adminWhere = ({ roomId, cinemaId, from, to }) => ({
  ...(roomId && { roomId }),
  ...(cinemaId && { room: { cinemaId } }),
  ...(from && { startTime: { gte: from, lt: to } }),
});

/**
 * Thực thể Showtime (suất chiếu): dữ liệu của một dòng bảng Showtime + hàm nghiệp vụ thuần tính trên chính nó.
 * Hàm nghiệp vụ thuần (không đọc / ghi CSDL) + hàm đọc / ghi bảng Showtime `static async` (docs/04 mục 5.2, v1.34).
 *
 * Các trường (khi truy vấn có `select` thì chỉ có một phần): id, movieId, roomId, startTime, endTime, format, audio,
 * basePrice, status, và quan hệ `movie` (Movie), `room` (Room, có thể kèm `cinema`).
 */
export class Showtime {
  /** Thời gian dọn phòng cộng vào `endTime` (docs/04 mục 2.7). */
  static CLEANUP_MS = 15 * 60_000;
  /** BR-04: ngừng bán online 15 phút trước giờ chiếu. */
  static SALE_CUTOFF_MS = 15 * 60_000;

  /** @param {object} data các trường của bảng Showtime (+ `movie`, `room` nếu truy vấn có kèm) */
  constructor(data) {
    Object.assign(this, data);
    if (data.movie) this.movie = new Movie(data.movie);
    if (data.room) this.room = new Room(data.room);
  }

  /**
   * Suất còn mở bán không? (BR-04) — trạng thái OPEN, còn hơn 15 phút trước giờ chiếu; nếu có kèm phòng / rạp
   * thì phòng ngưng hoặc rạp tắt cũng là đóng bán (v1.29).
   * @param {Date} [now]
   * @returns {boolean}
   */
  isOpenForSale(now = new Date()) {
    return this.status === 'OPEN'
      && this.startTime.getTime() - now.getTime() > Showtime.SALE_CUTOFF_MS
      && (this.room?.isUsable() ?? true);
  }

  /**
   * Hai suất có chồng lấn thời gian không? [s1,e1) và [s2,e2) chồng nhau khi s1 < e2 VÀ e1 > s2;
   * hai suất nối đuôi nhau KHÔNG tính là chồng (cùng quy tắc với `findOverlapInRoom`).
   * @param {{ startTime: Date, endTime: Date }} other
   * @returns {boolean}
   */
  overlaps(other) {
    return this.startTime < other.endTime && this.endTime > other.startTime;
  }

  /**
   * Dạng trả cho trang quản trị (API giữ nguyên từng trường). Cần suất được truy vấn kèm `movie` và `room.cinema`
   * (`ADMIN_SELECT`).
   * @returns {import('../types.js').AdminShowtime}
   */
  toAdminDto() {
    return {
      id: this.id, startTime: this.startTime, endTime: this.endTime, format: this.format, audio: this.audio,
      basePrice: this.basePrice, status: this.status, movie: this.movie,
      cinema: this.room.cinema, room: { id: this.room.id, name: this.room.name },
    };
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG Showtime (docs/04 v1.34). Mỗi hàm MỘT thao tác; tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /**
   * @returns {Promise<ShowtimeWithDetail|null>} suất kèm phim + phòng + rạp
   */
  static async getShowtimeDetail(showtimeId, db = prisma) {
    return toShowtime(await db.showtime.findUnique({ where: { id: showtimeId }, include: SHOWTIME_INCLUDE }));
  }

  /** Suất kèm bản ghi phim (cho sửa suất). */
  static async getShowtimeWithMovie(showtimeId, db = prisma) {
    return toShowtime(await db.showtime.findUnique({ where: { id: showtimeId }, include: { movie: true } }));
  }

  /** Chỉ phòng + trạng thái (cho hủy suất). @returns {Promise<{ roomId: string, status: string }|null>} */
  static async getShowtimeRoomAndStatus(showtimeId, db = prisma) {
    return toShowtime(await db.showtime.findUnique({ where: { id: showtimeId }, select: { roomId: true, status: true } }));
  }

  /** Suất theo `ADMIN_SELECT`. */
  static async getAdminShowtime(showtimeId, db = prisma) {
    return toShowtime(await db.showtime.findUnique({ where: { id: showtimeId }, select: ADMIN_SELECT }));
  }

  /** Các suất OPEN của MỘT PHIM trong khoảng [from, to) ở các rạp đang hoạt động của một thành phố, sắp theo giờ. */
  static async listOpenShowtimesOfMovie({ movieId, from, to, cityId }, db = prisma) {
    return (await db.showtime.findMany({
      where: {
        movieId,
        status: 'OPEN',
        startTime: { gte: from, lt: to },
        room: { isActive: true, cinema: { cityId, isActive: true } },
      },
      orderBy: { startTime: 'asc' },
      select: {
        id: true, startTime: true, format: true, audio: true, status: true,
        room: { select: { cinema: { select: { id: true, name: true, address: true } } } },
      },
    })).map(toShowtime);
  }

  /** Các suất OPEN của MỘT RẠP trong khoảng [from, to), kèm phim, sắp theo giờ. */
  static async listOpenShowtimesOfCinema({ cinemaId, from, to }, db = prisma) {
    return (await db.showtime.findMany({
      where: { status: 'OPEN', startTime: { gte: from, lt: to }, room: { cinemaId, isActive: true } },
      orderBy: { startTime: 'asc' },
      select: {
        id: true, startTime: true, format: true, audio: true, status: true,
        movie: { select: { id: true, title: true, slug: true, ageRating: true, posterUrl: true, durationMin: true } },
      },
    })).map(toShowtime);
  }

  /**
   * Tìm các suất OPEN trong khoảng [from, to) theo nhiều điều kiện tùy chọn, dạng dữ liệu phẳng (cho trợ lý AI).
   * @param {{ from: Date, to: Date, movieId?: string, format?: string, cinemaId?: string, cityIds?: string[] }} filter
   */
  static async searchOpenShowtimes({ from, to, movieId, format, cinemaId, cityIds }, db = prisma) {
    return (await db.showtime.findMany({
      where: {
        status: 'OPEN',
        startTime: { gte: from, lt: to },
        ...(movieId && { movieId }),
        ...(format && { format }),
        room: { isActive: true, cinema: { isActive: true, ...(cinemaId && { id: cinemaId }), ...(cityIds && { cityId: { in: cityIds } }) } },
      },
      orderBy: { startTime: 'asc' },
      select: {
        id: true, startTime: true, format: true, audio: true, basePrice: true, status: true, roomId: true,
        movie: { select: { id: true, title: true } },
        room: { select: { cinema: { select: { id: true, name: true } } } },
      },
    })).map(toShowtime);
  }

  /** Id các suất OPEN chưa bắt đầu của một phòng. */
  static async listUpcomingShowtimeIds({ roomId, now }, db = prisma) {
    return db.showtime.findMany({ where: { roomId, status: 'OPEN', startTime: { gt: now } }, select: { id: true } });
  }

  /** Số suất theo bộ lọc của trang quản trị. */
  static async countAdminShowtimes(filter, db = prisma) {
    return db.showtime.count({ where: adminWhere(filter) });
  }

  /**
   * @param {{ roomId?: string, cinemaId?: string, from?: Date, to?: Date }} filter @param {{ skip: number, take: number }} page
   */
  static async findAdminShowtimes(filter, { skip, take }, db = prisma) {
    return (await db.showtime.findMany({ where: adminWhere(filter), orderBy: { startTime: 'asc' }, skip, take, select: ADMIN_SELECT })).map(toShowtime);
  }

  /**
   * Có suất khác (chưa hủy) trong CÙNG PHÒNG chồng lấn thời gian không? Hai khoảng [s1,e1) và [s2,e2) chồng nhau khi
   * s1 < e2 VÀ e1 > s2; hai suất nối đuôi KHÔNG tính là trùng. Chạy trong transaction ĐÃ KHÓA phòng (`Room.lockRoom`).
   * @returns {Promise<{ id: string }|null>} suất đang xung đột (nếu có)
   */
  static async findOverlapInRoom({ roomId, startTime, endTime, excludeId }, db = prisma) {
    return toShowtime(await db.showtime.findFirst({
      where: {
        roomId, status: 'OPEN', startTime: { lt: endTime }, endTime: { gt: startTime },
        ...(excludeId && { id: { not: excludeId } }),
      },
      select: { id: true },
    }));
  }

  /** Thêm suất. @returns {Promise<object>} theo `ADMIN_SELECT` (xem `AdminShowtime`; `Showtime.toAdminDto()` đổi dạng) */
  static async insertShowtime({ movieId, roomId, startTime, endTime, format, audio, basePrice }, db = prisma) {
    return toShowtime(await db.showtime.create({ data: { movieId, roomId, startTime, endTime, format, audio, basePrice }, select: ADMIN_SELECT }));
  }

  /** Các suất chưa hủy của một phòng chạm vào khoảng [from, to) — để xét trùng cho cả một lô. */
  static async findOpenShowtimesInRoom({ roomId, from, to }, db = prisma) {
    return (await db.showtime.findMany({
      where: { roomId, status: 'OPEN', startTime: { lt: to }, endTime: { gt: from } },
      orderBy: { startTime: 'asc' },
      select: { id: true, startTime: true, endTime: true, movie: { select: { title: true } } },
    })).map(toShowtime);
  }

  /** Thêm nhiều suất trong một câu lệnh. */
  static async insertShowtimes(rows, db = prisma) {
    return db.showtime.createMany({ data: rows });
  }

  /** Cập nhật suất (service quyết định trường nào đổi). @returns {Promise<object>} theo `ADMIN_SELECT` */
  static async updateShowtimeById(showtimeId, data, db = prisma) {
    return toShowtime(await db.showtime.update({ where: { id: showtimeId }, data, select: ADMIN_SELECT }));
  }

  /** @returns {Promise<Showtime|null>} Showtime thô (không kèm quan hệ) */
  static async getShowtimeById(showtimeId, db = prisma) {
    return toShowtime(await db.showtime.findUnique({ where: { id: showtimeId } }));
  }

  /** Số suất CÒN MỞ và CHƯA chiếu của một phim (chặn đổi thời lượng / ngừng chiếu). @param {{ movieId: string, now: Date }} params @returns {Promise<number>} */
  static async countUpcomingOpenShowtimesOfMovie({ movieId, now }, db = prisma) {
    return db.showtime.count({ where: { movieId, status: 'OPEN', startTime: { gt: now } } });
  }

  /** Số suất của một phim, mọi trạng thái (phim đã có lịch chiếu thì không xóa). @returns {Promise<number>} */
  static async countShowtimesOfMovie(movieId, db = prisma) {
    return db.showtime.count({ where: { movieId } });
  }
}
