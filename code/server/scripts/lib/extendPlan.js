// Tính suất chiếu cần THÊM để nối dài lịch chiếu mẫu (hàm thuần, không đụng database). Dùng lại cách xếp lịch của seed (prisma/schedule.js).
import { buildDaySchedule } from '../../prisma/schedule.js';
import { VN_OFFSET_MS } from '../../src/lib/time.js';

const DAY_MS = 86_400_000;
const EPOCH_DAY = Date.UTC(2026, 0, 1) / DAY_MS;

/** Khóa ngày giờ VN ("2026-12-02") của một mốc thời gian. */
export const vnDayKey = (date) => new Date(date.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

/**
 * @param {{
 *   days: string[],                                  // các ngày (YYYY-MM-DD, giờ VN) cần có lịch
 *   scheduledDays: Set<string>,                      // ngày ĐÃ có suất của các phòng mẫu: bỏ qua (chạy lại không nhân đôi)
 *   movies: Array<{ id: string, durationMin: number, ageRating: string }>, // phim đang chiếu, xếp theo độ phổ biến giảm dần
 *   rooms: Array<{ id: string, city: string, roomIndex: number, format: string }>,
 *   prices: Array<{ format: string, dayType: string, basePrice: number }>,
 *   busy: Map<string, Array<{ start: number, end: number }>>, // suất đã có theo phòng (mốc ms): không được chồng lên
 *   now?: Date,
 * }} input
 * @returns {Array<{ movieId: string, roomId: string, startTime: Date, endTime: Date, format: string, audio: string, basePrice: number }>}
 */
export function planExtension({ days, scheduledDays, movies, rooms, prices, busy, now = new Date() }) {
  const priceOf = (format, dayType) => prices.find((p) => p.format === format && p.dayType === dayType)?.basePrice;
  const taken = new Map([...busy].map(([roomId, list]) => [roomId, [...list]]));
  const rows = [];
  for (const key of days) {
    if (scheduledDays.has(key)) continue;
    const midnightUtc = Date.parse(`${key}T00:00:00Z`); // 00:00 UTC của ngày đó
    const dow = new Date(midnightUtc).getUTCDay();
    const dayType = dow === 0 || dow === 5 || dow === 6 ? 'WEEKEND' : 'WEEKDAY'; // T6 – CN
    const vnMidnight = midnightUtc - VN_OFFSET_MS;
    const dayIndex = midnightUtc / DAY_MS - EPOCH_DAY; // đổi điểm bắt đầu theo ngày để giờ chiếu không lặp lại y hệt
    for (const { room, movie, startMin, endMin, order } of buildDaySchedule({ movies, rooms, dayIndex })) {
      const start = vnMidnight + startMin * 60_000;
      const end = vnMidnight + endMin * 60_000;
      if (start < now.getTime()) continue; // bỏ suất đã qua của hôm nay
      const list = taken.get(room.id) ?? [];
      if (list.some((s) => start < s.end && end > s.start)) continue; // đè lên suất đang có (vd admin đã thêm tay)
      list.push({ start, end });
      taken.set(room.id, list);
      const basePrice = priceOf(room.format, dayType);
      if (basePrice === undefined) continue;
      const kidFriendly = movie.ageRating === 'P' || movie.ageRating === 'K';
      rows.push({
        movieId: movie.id, roomId: room.id, startTime: new Date(start), endTime: new Date(end), format: room.format,
        audio: kidFriendly && order % 2 === 0 ? 'DUBBED' : 'SUBTITLE', basePrice,
      });
    }
  }
  return rows;
}

/** Các ngày giờ VN từ hôm nay, đủ `count` ngày. */
export function upcomingDays(count, now = new Date()) {
  const today = Date.parse(`${vnDayKey(now)}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(today + i * DAY_MS).toISOString().slice(0, 10));
}
