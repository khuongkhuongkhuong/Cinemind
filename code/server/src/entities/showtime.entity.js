import { Movie } from './movie.entity.js';
import { Room } from './room.entity.js';

/**
 * Thực thể Showtime (suất chiếu): dữ liệu của một dòng bảng Showtime + hàm nghiệp vụ thuần tính trên chính nó.
 * Hàm thuần: không đọc / ghi CSDL, không gọi service (docs/04 mục 5.2, v1.32).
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
}
