import { prisma } from '../config/prisma.js';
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

  // ĐỌC / GHI BẢNG Movie (docs/04 v1.34). Tham số cuối `db = prisma` (truyền `tx` khi trong transaction).

  /**
   * Phim theo id.
   * @param {string} movieId
   * @returns {Promise<Movie|null>} thực thể Movie, hoặc `null` nếu không có (người gọi tự chọn lỗi NOT_FOUND phù hợp ngữ cảnh)
   */
  static async getMovieById(movieId, db = prisma) {
    const row = await db.movie.findUnique({ where: { id: movieId } });
    return row && new Movie(row);
  }

  /**
   * Phim có tồn tại không?
   * @param {string} movieId
   * @returns {Promise<boolean>}
   */
  static async movieExists(movieId, db = prisma) {
    return (await db.movie.findUnique({ where: { id: movieId }, select: { id: true } })) !== null;
  }
}
