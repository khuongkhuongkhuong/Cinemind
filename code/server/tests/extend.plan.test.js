// Nối dài lịch chiếu mẫu: hàm thuần, không cần database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planExtension, upcomingDays, vnDayKey } from '../scripts/lib/extendPlan.js';
import { ROOM_FORMATS } from '../prisma/schedule.js';

const movies = [90, 120, 135, 100, 110].map((durationMin, i) => ({ id: `m${i}`, durationMin, ageRating: i === 0 ? 'P' : 'T13' }));
const rooms = [0, 1, 2, 3].map((roomIndex) => ({ id: `r${roomIndex}`, city: 'Hà Nội', roomIndex, format: ROOM_FORMATS[roomIndex] }));
const prices = ['F2D', 'F3D', 'IMAX'].flatMap((format) => ['WEEKDAY', 'WEEKEND'].map((dayType) => ({ format, dayType, basePrice: dayType === 'WEEKEND' ? 90_000 : 75_000 })));
const NOW = new Date('2030-03-04T00:00:00Z'); // 07:00 sáng thứ Hai theo giờ VN
const base = { movies, rooms, prices, busy: new Map(), scheduledDays: new Set(), now: NOW };

test('ngày đếm theo giờ Việt Nam, không theo UTC', () => {
  assert.equal(vnDayKey(new Date('2030-03-03T18:00:00Z')), '2030-03-04'); // 01:00 sáng hôm sau ở VN
  assert.deepEqual(upcomingDays(3, new Date('2030-03-03T18:00:00Z')), ['2030-03-04', '2030-03-05', '2030-03-06']);
});

test('⭐ chạy lại không nhân đôi: ngày đã có lịch thì bỏ qua', () => {
  const days = upcomingDays(3, NOW);
  const all = planExtension({ ...base, days });
  assert.ok(all.length > 0);
  const again = planExtension({ ...base, days, scheduledDays: new Set(all.map((r) => vnDayKey(r.startTime))) });
  assert.deepEqual(again, []);
  const partial = planExtension({ ...base, days, scheduledDays: new Set([days[0]]) });
  assert.ok(partial.every((r) => vnDayKey(r.startTime) !== days[0]) && partial.length > 0);
});

test('⭐ trong một phòng các suất không chồng nhau, giờ bắt đầu từ 08:00 đến 23:30 (giờ VN), tròn 5 phút', () => {
  const rows = planExtension({ ...base, days: upcomingDays(5, NOW) });
  for (const room of rooms) {
    const list = rows.filter((r) => r.roomId === room.id).sort((a, b) => a.startTime - b.startTime);
    for (let i = 1; i < list.length; i++) assert.ok(list[i].startTime >= list[i - 1].endTime, `${room.id} chồng giờ`);
  }
  for (const r of rows) {
    const vn = new Date(r.startTime.getTime() + 7 * 3600_000);
    const minutes = vn.getUTCHours() * 60 + vn.getUTCMinutes();
    assert.ok(minutes >= 480 && minutes <= 1410 && minutes % 5 === 0, `giờ lạ ${minutes}`);
  }
});

test('⭐ không đè lên suất đã có trong phòng (vd admin thêm tay); suất đã qua của hôm nay bị bỏ', () => {
  const noon = Date.parse('2030-03-04T05:00:00Z'); // 12:00 VN
  const busy = new Map([['r0', [{ start: noon, end: noon + 3 * 3600_000 }]]]);
  const withBusy = planExtension({ ...base, busy, days: ['2030-03-04'] });
  assert.ok(withBusy.filter((r) => r.roomId === 'r0').every((r) => r.endTime.getTime() <= noon || r.startTime.getTime() >= noon + 3 * 3600_000));
  const late = planExtension({ ...base, now: new Date('2030-03-04T09:00:00Z'), days: ['2030-03-04'] }); // đã 16:00 VN
  assert.ok(late.every((r) => r.startTime.getTime() >= Date.parse('2030-03-04T09:00:00Z')));
});

test('giá theo định dạng phòng và ngày thường / cuối tuần (T6 – CN); phim thiếu nhi có suất lồng tiếng', () => {
  const rows = planExtension({ ...base, days: ['2030-03-04', '2030-03-08'] }); // thứ Hai, thứ Sáu
  for (const r of rows) {
    const weekend = vnDayKey(r.startTime) === '2030-03-08';
    assert.equal(r.basePrice, weekend ? 90_000 : 75_000);
    assert.equal(r.format, rooms.find((x) => x.id === r.roomId).format);
  }
  assert.ok(rows.some((r) => r.movieId === 'm0' && r.audio === 'DUBBED'));
  assert.ok(rows.filter((r) => r.movieId !== 'm0').every((r) => r.audio === 'SUBTITLE'));
});

test('mỗi ngày nối dài khác lịch ngày trước (giờ chiếu không lặp lại y hệt)', () => {
  const rows = planExtension({ ...base, days: ['2030-03-04', '2030-03-05'] });
  const sig = (day) => rows.filter((r) => vnDayKey(r.startTime) === day && r.roomId === 'r1').map((r) => r.movieId).join(',');
  assert.notEqual(sig('2030-03-04'), sig('2030-03-05'));
});
