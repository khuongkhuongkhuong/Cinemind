import { Movie } from '../entities/index.js';

/**
 * Phim theo id (service phụ trách thực thể Movie).
 * @param {string} movieId
 * @param {object} [db]
 * @returns {Promise<Movie|null>} thực thể Movie, hoặc `null` nếu không có (người gọi tự chọn lỗi NOT_FOUND phù hợp ngữ cảnh)
 */
export const getMovieById = (movieId, db) => Movie.getMovieById(movieId, db);

/**
 * Phim có tồn tại không?
 * @param {string} movieId
 * @param {object} [db]
 * @returns {Promise<boolean>}
 */
export const movieExists = (movieId, db) => Movie.movieExists(movieId, db);
