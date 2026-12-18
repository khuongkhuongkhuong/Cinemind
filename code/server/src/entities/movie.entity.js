import { prisma } from '../config/prisma.js';
import { Showtime } from './showtime.entity.js';

/**
 * Thực thể Movie (phim): dữ liệu một dòng bảng Movie + hàm nghiệp vụ thuần.
 * Các trường: id, title, slug, durationMin, ageRating, status, releaseDate, posterUrl… (tùy `select`).
 */
/** Cách đọc phim kèm thể loại (qua bảng nối MovieGenre). `toSummary` / `toDetail` của catalog.service đổi nó sang DTO. */
const GENRE_INCLUDE = { genres: { select: { genre: { select: { id: true, name: true } } } } };

/**
 * Điều kiện lọc phim. `keyLike` là từ khóa ĐÃ bỏ dấu, thường hóa và thoát ký tự LIKE (service gọi `removeAccents` + `escapeLike`);
 * khớp chuỗi con của `searchKey`. `genreId` = một thể loại; `genreIds` = một trong các thể loại.
 */
const movieWhere = ({ status, genreId, genreIds, keyLike }) => ({
  ...(status && { status }),
  ...(genreId && { genres: { some: { genreId } } }),
  ...(genreIds && { genres: { some: { genreId: { in: genreIds } } } }),
  ...(keyLike && { searchKey: { contains: keyLike } }),
});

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

  /** Số phim theo bộ lọc. @param {{ status?: string, genreId?: string, genreIds?: string[], keyLike?: string }} filter */
  static async countMovies(filter, db = prisma) {
    return db.movie.count({ where: movieWhere(filter) });
  }

  /** Một trang phim kèm thể loại, mới chiếu trước (trang khách). @param {object} filter xem `countMovies` @param {{ skip: number, take: number }} page @returns {Promise<Movie[]>} */
  static async listMoviesWithGenres(filter, { skip, take }, db = prisma) {
    return (await db.movie.findMany({
      where: movieWhere(filter),
      orderBy: [{ releaseDate: 'desc' }, { title: 'asc' }], // title: thứ tự ổn định khi trùng ngày
      skip,
      take,
      include: GENRE_INCLUDE,
    })).map((r) => new Movie(r));
  }

  /** Một trang phim kèm thể loại, mới tạo trước (trang quản trị). @returns {Promise<Movie[]>} */
  static async listAdminMoviesWithGenres(filter, { skip, take }, db = prisma) {
    return (await db.movie.findMany({
      where: movieWhere(filter),
      orderBy: [{ createdAt: 'desc' }, { title: 'asc' }],
      skip,
      take,
      include: GENRE_INCLUDE,
    })).map((r) => new Movie(r));
  }

  /** Tìm phim kèm thể loại cho trợ lý AI, tối đa `take` phim. @param {{ status?: string, genreIds?: string[], keyLike?: string, take: number }} params @returns {Promise<Movie[]>} */
  static async searchMoviesWithGenres({ take, ...filter }, db = prisma) {
    return (await db.movie.findMany({
      where: movieWhere(filter),
      orderBy: [{ releaseDate: 'desc' }, { title: 'asc' }],
      take,
      include: GENRE_INCLUDE,
    })).map((r) => new Movie(r));
  }

  /** Phim kèm thể loại theo slug. @returns {Promise<Movie|null>} */
  static async getMovieWithGenresBySlug(slug, db = prisma) {
    const row = await db.movie.findUnique({ where: { slug }, include: GENRE_INCLUDE });
    return row && new Movie(row);
  }

  /** Phim kèm thể loại theo id. @returns {Promise<Movie|null>} */
  static async getMovieWithGenresById(movieId, db = prisma) {
    const row = await db.movie.findUnique({ where: { id: movieId }, include: GENRE_INCLUDE });
    return row && new Movie(row);
  }

  /**
   * Thêm phim kèm các dòng thể loại (MovieGenre) trong CÙNG MỘT câu lệnh. UNIQUE(slug) là trọng tài: trùng thì P2002 đi xuyên ra.
   * @param {{ data: object, genreIds: string[] }} params `data` đã gồm slug, searchKey, releaseDate (Date)
   * @returns {Promise<Movie>}
   */
  static async insertMovieWithGenres({ data, genreIds }, db = prisma) {
    return new Movie(await db.movie.create({ data: { ...data, genres: { create: [...new Set(genreIds)].map((genreId) => ({ genreId })) } } }));
  }

  /** Sửa phim (service quyết định trường nào đổi). @returns {Promise<Movie>} */
  static async updateMovieById(movieId, data, db = prisma) {
    return new Movie(await db.movie.update({ where: { id: movieId }, data }));
  }

  /** Xóa mọi liên kết thể loại của một phim (bảng MovieGenre). */
  static async deleteGenreLinksOfMovie(movieId, db = prisma) {
    return db.movieGenre.deleteMany({ where: { movieId } });
  }

  /** Thêm liên kết thể loại cho một phim (bảng MovieGenre). @param {{ movieId: string, genreIds: string[] }} params */
  static async insertGenreLinks({ movieId, genreIds }, db = prisma) {
    return db.movieGenre.createMany({ data: [...new Set(genreIds)].map((genreId) => ({ movieId, genreId })) });
  }

  /** Xóa phim (MovieGenre xóa theo, cascade). */
  static async deleteMovieById(movieId, db = prisma) {
    return db.movie.delete({ where: { id: movieId } });
  }
}
