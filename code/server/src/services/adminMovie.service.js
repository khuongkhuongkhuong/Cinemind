import { runInTransaction } from '../config/prisma.js';
import { Movie } from '../entities/index.js';
import { AppError } from '../utils/AppError.js';
import { escapeLike, removeAccents, slugify } from '../lib/text.js';
import { buildMeta, toSkipTake } from '../utils/pagination.js';
import { countGenresByIds, toDetail, toSummary } from './catalog.service.js';
import { hasUpcomingShowtimesOfMovie, countShowtimesOfMovie } from './showtime.service.js';

const fieldError = (field, message) => new AppError('VALIDATION_ERROR', { details: { fields: { [field]: message } } });

async function assertGenresExist(genreIds) {
  if (!genreIds?.length) return;
  const found = await countGenresByIds(genreIds);
  if (found !== new Set(genreIds).size) throw fieldError('genreIds', 'Có thể loại không tồn tại.');
}

async function loadDetail(movieId) {
  const m = await Movie.getMovieWithGenresById(movieId);
  if (!m) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phim.' });
  return toDetail(m);
}

/**
 * Danh sách phim cho trang quản trị: MỌI trạng thái (kể cả ENDED), tìm không dấu theo tên.
 * @param {{ q?: string, status?: string, page: number, pageSize: number }} params
 */
export async function listAdminMovies({ q, status, page, pageSize }) {
  const filter = { status, ...(q?.trim() && { keyLike: escapeLike(removeAccents(q.trim())) }) };
  const [total, rows] = await Promise.all([
    Movie.countMovies(filter),
    Movie.listAdminMoviesWithGenres(filter, toSkipTake({ page, pageSize })),
  ]);
  return { items: rows.map(toSummary), meta: buildMeta({ page, pageSize }, total) };
}

/** Chi tiết một phim theo id (admin xem cả phim ENDED). @throws {AppError} NOT_FOUND */
export const getAdminMovie = ({ movieId }) => loadDetail(movieId);

/**
 * Tạo phim. `slug` sinh từ tên; trùng thì thêm hậu tố -2, -3... (UNIQUE ở DB là trọng tài, không check-then-insert).
 * @param {object} data { title, description, durationMin, ageRating, status?, releaseDate (YYYY-MM-DD), director?, actors?,
 *   language?, posterUrl?, trailerUrl?, genreIds? }
 * @returns {Promise<object>} MovieDetail
 * @throws {AppError} VALIDATION_ERROR (thể loại không tồn tại)
 */
export async function createMovie({ genreIds = [], releaseDate, ...data }) {
  await assertGenresExist(genreIds);
  const base = slugify(data.title) || 'phim';
  for (let attempt = 1; attempt <= 20; attempt++) {
    const slug = attempt === 1 ? base : `${base}-${attempt}`;
    try {
      const created = await Movie.insertMovieWithGenres({
        data: { ...data, slug, searchKey: removeAccents(data.title), releaseDate: new Date(releaseDate) },
        genreIds,
      });
      return loadDetail(created.id);
    } catch (err) {
      if (err.code !== 'P2002') throw err; // trùng slug -> thử hậu tố kế tiếp
    }
  }
  throw new AppError('INTERNAL_ERROR');
}

/**
 * Sửa phim (chỉ các trường được gửi). `slug` GIỮ NGUYÊN khi đổi tên để không gãy đường dẫn đã chia sẻ.
 * Có `genreIds` thì THAY CẢ DANH SÁCH thể loại. Không đổi thời lượng khi phim còn suất chiếu sắp tới
 * (giờ kết thúc của các suất đã tính từ thời lượng cũ).
 * @throws {AppError} NOT_FOUND | VALIDATION_ERROR | RESOURCE_IN_USE
 */
export async function updateMovie({ movieId, genreIds, releaseDate, ...changes }) {
  const current = await Movie.getMovieById(movieId);
  if (!current) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phim.' });
  await assertGenresExist(genreIds);

  if (changes.durationMin !== undefined && changes.durationMin !== current.durationMin && await hasUpcomingShowtimesOfMovie({ movieId })) {
    throw new AppError('RESOURCE_IN_USE', { message: 'Phim còn suất chiếu sắp tới nên không đổi được thời lượng. Hãy hủy các suất đó trước.' });
  }

  await runInTransaction(async (tx) => {
    await Movie.updateMovieById(movieId, {
      ...changes,
      ...(changes.title !== undefined && { searchKey: removeAccents(changes.title) }),
      ...(releaseDate !== undefined && { releaseDate: new Date(releaseDate) }),
    }, tx);
    if (genreIds) {
      await Movie.deleteGenreLinksOfMovie(movieId, tx);
      await Movie.insertGenreLinks({ movieId, genreIds }, tx);
    }
  });
  return loadDetail(movieId);
}

/**
 * Đổi trạng thái phim (COMING_SOON / NOW_SHOWING / ENDED). Ngừng chiếu (ENDED) khi còn suất sắp tới thì từ chối:
 * nếu không phim đã "ngừng chiếu" vẫn bán vé. Hủy các suất đó trước (xử lý đơn nếu đã có người mua).
 * @param {{ movieId: string, status: 'COMING_SOON'|'NOW_SHOWING'|'ENDED' }} params
 * @throws {AppError} NOT_FOUND | RESOURCE_IN_USE
 */
export async function setMovieStatus({ movieId, status }) {
  if (!(await Movie.movieExists(movieId))) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phim.' });
  if (status === 'ENDED' && await hasUpcomingShowtimesOfMovie({ movieId })) {
    throw new AppError('RESOURCE_IN_USE', { message: 'Phim còn suất chiếu sắp tới. Hãy hủy các suất đó trước khi ngừng chiếu.' });
  }
  await Movie.updateMovieById(movieId, { status });
  return loadDetail(movieId);
}

/**
 * Xóa hẳn phim. Phim đã từng có suất chiếu (kể cả đã qua / đã hủy) thì KHÔNG xóa được để giữ lịch sử đơn hàng;
 * dùng "Ngừng chiếu" thay thế.
 * @throws {AppError} NOT_FOUND | RESOURCE_IN_USE
 */
export async function deleteMovie({ movieId }) {
  if (!(await Movie.movieExists(movieId))) throw new AppError('NOT_FOUND', { message: 'Không tìm thấy phim.' });
  const showtimes = await countShowtimesOfMovie({ movieId });
  if (showtimes > 0) {
    throw new AppError('RESOURCE_IN_USE', { message: 'Phim đã có lịch chiếu nên không xóa được. Hãy chuyển sang "Ngừng chiếu".' });
  }
  await Movie.deleteMovieById(movieId); // MovieGenre xóa theo (cascade)
}
