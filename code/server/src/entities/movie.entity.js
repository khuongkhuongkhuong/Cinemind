import { Showtime } from './showtime.entity.js';

/**
 * Thực thể Movie (phim): dữ liệu một dòng bảng Movie + hàm nghiệp vụ thuần.
 * Các trường: id, title, slug, durationMin, ageRating, status, releaseDate, posterUrl… (tùy `select`).
 */
export class Movie {
  /** @param {object} data các trường của bảng Movie */
  constructor(data) {
    Object.assign(this, data);
  }

  /**
   * Giờ kết thúc của một suất chiếu phim này: giờ bắt đầu + thời lượng phim + thời gian dọn phòng.
   * @param {Date} startTime
   * @returns {Date}
   */
  calcEndTime(startTime) {
    return new Date(startTime.getTime() + this.durationMin * 60_000 + Showtime.CLEANUP_MS);
  }
}
