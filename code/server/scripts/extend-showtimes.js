// Nối dài lịch chiếu mẫu mà KHÔNG xóa dữ liệu (khác `db:seed`): chỉ thêm suất cho những ngày chưa có lịch.
// Chạy: npm run db:extend            (đủ 14 ngày kể từ hôm nay)
//       npm run db:extend -- --days 30
//       npm run db:extend -- --dry-run   (chỉ đếm, không ghi)
import { prisma } from '../src/config/prisma.js';
import { ROOM_FORMATS, ROOMS_PER_CINEMA } from '../prisma/schedule.js';
import { planExtension, upcomingDays, vnDayKey } from './lib/extendPlan.js';

if (process.env.NODE_ENV === 'production') throw new Error('Không chạy lệnh dữ liệu mẫu trên production.');

const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const DAYS = Number(arg('--days') ?? 14);
if (!Number.isInteger(DAYS) || DAYS < 1 || DAYS > 60) throw new Error('--days phải là số nguyên từ 1 đến 60.');
const DRY = process.argv.includes('--dry-run');

// Chỉ các phòng mẫu "Phòng 1..12" đang hoạt động của rạp đang hoạt động ("Phòng Demo", phòng admin tự thêm không nằm trong lịch mẫu).
const roomRows = await prisma.room.findMany({
  where: { isActive: true, cinema: { isActive: true }, name: { startsWith: 'Phòng ' } },
  select: { id: true, name: true, cinema: { select: { city: { select: { name: true } } } } },
});
const rooms = roomRows
  .map((r) => ({ id: r.id, city: r.cinema.city.name, roomIndex: Number(/^Phòng (\d+)$/.exec(r.name)?.[1]) - 1 }))
  .filter((r) => r.roomIndex >= 0 && r.roomIndex < ROOMS_PER_CINEMA)
  .map((r) => ({ ...r, format: ROOM_FORMATS[r.roomIndex] }));
if (rooms.length === 0) throw new Error('Chưa có phòng mẫu: chạy `npm run db:seed` trước.');

// Phim đang chiếu, theo thứ tự nạp (đầu danh sách = phổ biến nhất), giống seed.
const movies = await prisma.movie.findMany({ where: { status: 'NOW_SHOWING' }, orderBy: [{ createdAt: 'asc' }, { title: 'asc' }], select: { id: true, durationMin: true, ageRating: true } });
if (movies.length === 0) throw new Error('Không có phim đang chiếu.');
const prices = await prisma.priceRule.findMany();

const days = upcomingDays(DAYS);
const horizon = { from: new Date(Date.parse(`${days[0]}T00:00:00Z`) - 7 * 3600_000), to: new Date(Date.parse(`${days.at(-1)}T00:00:00Z`) + 2 * 86_400_000) };
const existing = await prisma.showtime.findMany({
  where: { roomId: { in: rooms.map((r) => r.id) }, status: 'OPEN', startTime: { gte: horizon.from, lt: horizon.to } },
  select: { roomId: true, startTime: true, endTime: true },
});
const busy = new Map();
const scheduledDays = new Set();
for (const s of existing) {
  busy.set(s.roomId, [...(busy.get(s.roomId) ?? []), { start: s.startTime.getTime(), end: s.endTime.getTime() }]);
  scheduledDays.add(vnDayKey(s.startTime));
}

const rows = planExtension({ days, scheduledDays, movies, rooms, prices, busy });
const addedDays = [...new Set(rows.map((r) => vnDayKey(r.startTime)))];
console.log(`${rooms.length} phòng mẫu, ${movies.length} phim đang chiếu. Ngày đã có lịch: ${days.filter((d) => scheduledDays.has(d)).length}/${days.length}.`);
if (rows.length === 0) console.log('Không có gì để thêm: lịch đã đủ.');
else if (DRY) console.log(`[chạy thử] sẽ thêm ${rows.length} suất cho ${addedDays.length} ngày (${addedDays[0]} … ${addedDays.at(-1)}).`);
else {
  for (let i = 0; i < rows.length; i += 2000) await prisma.showtime.createMany({ data: rows.slice(i, i + 2000) });
  console.log(`Đã thêm ${rows.length} suất cho ${addedDays.length} ngày (${addedDays[0]} … ${addedDays.at(-1)}).`);
}
await prisma.$disconnect();
