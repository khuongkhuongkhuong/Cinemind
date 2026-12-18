import { prisma } from '../config/prisma.js';

/**
 * Thực thể Genre (thể loại phim): dữ liệu một dòng bảng Genre + hàm đọc/ghi bảng của chính nó (docs/04 mục 5.2, v1.34).
 * Các trường: id, name (UNIQUE); khi đọc kèm số phim thì có thêm `_count.movies`.
 */
export class Genre {
  /** @param {object} data các trường của bảng Genre (+ `_count` nếu có kèm) */
  constructor(data) {
    Object.assign(this, data);
  }

  // ===========================================================================================
  // ĐỌC / GHI BẢNG Genre (docs/04 v1.34). Mỗi hàm MỘT thao tác; tham số cuối `db = prisma` (truyền `tx` khi trong transaction).
  // ===========================================================================================

  /** Mọi thể loại kèm số phim đang gắn (`_count.movies`), theo tên. @returns {Promise<Genre[]>} */
  static async listGenresWithCount(db = prisma) {
    return (await db.genre.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { movies: true } } } })).map((r) => new Genre(r));
  }

  /** Mọi thể loại, chỉ id + tên, theo tên (bộ lọc của trang phim). @returns {Promise<Genre[]>} */
  static async listGenres(db = prisma) {
    return (await db.genre.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } })).map((r) => new Genre(r));
  }

  /** Mọi thể loại, chỉ id + tên, không sắp xếp (dựng bảng tra cứu). @returns {Promise<Genre[]>} */
  static async findAllGenres(db = prisma) {
    return (await db.genre.findMany({ select: { id: true, name: true } })).map((r) => new Genre(r));
  }

  /** Thêm thể loại. UNIQUE(name) là trọng tài: trùng thì P2002 đi xuyên ra. @returns {Promise<Genre>} */
  static async insertGenre({ name }, db = prisma) {
    return new Genre(await db.genre.create({ data: { name } }));
  }

  /** Đổi tên thể loại. Không có thì P2025, trùng tên thì P2002 đi xuyên ra. @returns {Promise<Genre>} kèm `_count.movies` */
  static async updateGenreById(genreId, { name }, db = prisma) {
    return new Genre(await db.genre.update({ where: { id: genreId }, data: { name }, include: { _count: { select: { movies: true } } } }));
  }

  /** Một thể loại kèm số phim đang gắn. @returns {Promise<Genre|null>} */
  static async getGenreWithCount(genreId, db = prisma) {
    const row = await db.genre.findUnique({ where: { id: genreId }, include: { _count: { select: { movies: true } } } });
    return row && new Genre(row);
  }

  /** Xóa thể loại. */
  static async deleteGenreById(genreId, db = prisma) {
    return db.genre.delete({ where: { id: genreId } });
  }

  /** Trong các id cho trước có bao nhiêu thể loại tồn tại (để báo id không hợp lệ). @param {string[]} genreIds @returns {Promise<number>} */
  static async countGenresByIds(genreIds, db = prisma) {
    return db.genre.count({ where: { id: { in: genreIds } } });
  }
}
