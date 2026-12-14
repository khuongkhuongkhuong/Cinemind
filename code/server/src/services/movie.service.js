import { prisma } from '../config/prisma.js';
import { Movie } from '../entities/index.js';

/**
 * Phim theo id (service phụ trách thực thể Movie).
 * @param {string} movieId
 * @param {object} [db]
 * @returns {Promise<Movie|null>} thực thể Movie, hoặc `null` nếu không có (người gọi tự chọn lỗi NOT_FOUND phù hợp ngữ cảnh)
 */
export const getMovieById = async (movieId, db = prisma) => {
  const row = await db.movie.findUnique({ where: { id: movieId } });
  return row && new Movie(row);
};

/**
 * Phim có tồn tại không?
 * @param {string} movieId
 * @param {object} [db]
 * @returns {Promise<boolean>}
 */
export const movieExists = async (movieId, db = prisma) =>
  (await db.movie.findUnique({ where: { id: movieId }, select: { id: true } })) !== null;
