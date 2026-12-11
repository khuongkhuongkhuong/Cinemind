// Test đơn vị cho lớp thực thể (docs/04 v1.32): hàm thuần, không cần database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Showtime, Movie, Room, Seat, Ticket, SeatTypeSurcharge, PriceRule } from '../src/entities/index.js';

const MIN = 60_000;
const now = new Date('2026-10-02T10:00:00Z');
const at = (min) => new Date(now.getTime() + min * MIN);

test('Showtime.isOpenForSale: phòng ngưng hoặc rạp tắt thì đóng bán (v1.29); thiếu thông tin phòng thì không chặn', () => {
  const base = { status: 'OPEN', startTime: at(60) };
  assert.equal(new Showtime(base).isOpenForSale(now), true);
  assert.equal(new Showtime({ ...base, room: { isActive: false } }).isOpenForSale(now), false);
  assert.equal(new Showtime({ ...base, room: { isActive: true, cinema: { isActive: false } } }).isOpenForSale(now), false);
  assert.equal(new Showtime({ ...base, room: { isActive: true, cinema: { isActive: true } } }).isOpenForSale(now), true);
  assert.ok(new Showtime({ ...base, room: { isActive: true } }).room instanceof Room, 'quan hệ lồng được tạo thành thực thể');
});

test('Showtime.overlaps: chồng lấn thật thì true; nối đuôi nhau (kết thúc = bắt đầu) thì KHÔNG trùng', () => {
  const s = new Showtime({ startTime: at(0), endTime: at(120) });
  assert.equal(s.overlaps({ startTime: at(60), endTime: at(180) }), true);
  assert.equal(s.overlaps({ startTime: at(10), endTime: at(20) }), true); // nằm lọt bên trong
  assert.equal(s.overlaps({ startTime: at(120), endTime: at(240) }), false); // nối đuôi
  assert.equal(s.overlaps({ startTime: at(-60), endTime: at(0) }), false);
});

test('Movie.calcEndTime = giờ bắt đầu + thời lượng + 15 phút dọn phòng', () => {
  assert.equal(new Movie({ durationMin: 100 }).calcEndTime(at(0)).getTime(), at(100 + 15).getTime());
  assert.equal(Showtime.CLEANUP_MS, 15 * MIN);
});

test('Room.isUsable: ngưng phòng hoặc tắt rạp thì không dùng được', () => {
  assert.equal(new Room({ isActive: true }).isUsable(), true);
  assert.equal(new Room({ isActive: false }).isUsable(), false);
  assert.equal(new Room({ isActive: true, cinema: { isActive: false } }).isUsable(), false);
});

test('Seat: isBookable / getLabel / isPairOf (ghế đôi cùng pairCode, số liền kề, đúng chiều)', () => {
  const a = new Seat({ row: 'H', number: 1, isActive: true, type: 'COUPLE', pairCode: 'H1-2' });
  const b = new Seat({ row: 'H', number: 2, isActive: true, type: 'COUPLE', pairCode: 'H1-2' });
  const c = new Seat({ row: 'H', number: 3, isActive: true, type: 'COUPLE', pairCode: 'H3-4' });
  assert.equal(a.getLabel(), 'H1');
  assert.equal(new Seat({ isActive: false }).isBookable(), false);
  assert.equal(a.isPairOf(b), true);
  assert.equal(b.isPairOf(a), false); // chỉ tính nửa đứng SAU
  assert.equal(b.isPairOf(c), false); // khác pairCode
  assert.equal(new Seat({ row: 'A', number: 1, pairCode: null }).isPairOf(new Seat({ row: 'A', number: 2, pairCode: null })), false);
});

test('Ticket.getOccupyStatus: SOLD -> SOLD; HELD còn hạn -> HELD; HELD quá hạn / RELEASED -> null (dọn lười); toSoldData', () => {
  const order = (min) => ({ expiresAt: at(min) });
  assert.equal(new Ticket({ status: 'SOLD', order: order(-5) }).getOccupyStatus(now), 'SOLD'); // đã bán thì giữ nguyên dù đơn quá hạn
  assert.equal(new Ticket({ status: 'HELD', order: order(5) }).getOccupyStatus(now), 'HELD');
  assert.equal(new Ticket({ status: 'HELD', order: order(-5) }).getOccupyStatus(now), null);
  assert.equal(new Ticket({ status: 'HELD', order: order(0) }).getOccupyStatus(now), null); // đúng hạn: đã hết
  assert.equal(new Ticket({ status: 'RELEASED', order: order(5) }).getOccupyStatus(now), null);
  assert.deepEqual(new Ticket({ seatId: 's1' }).toSoldData(), { status: 'SOLD', occupiedSeatId: 's1' });
});

test('SeatTypeSurcharge: applyTo (ghế lẻ, BR-11) và pairPrice (ghế đôi = giá gốc × 2 + phụ thu, BR-13)', () => {
  assert.equal(new SeatTypeSurcharge({ seatType: 'VIP', surcharge: 15_000 }).applyTo(90_000), 105_000);
  assert.equal(new SeatTypeSurcharge({ seatType: 'COUPLE', surcharge: 20_000 }).pairPrice(90_000), 200_000);
});

test('PriceRule.toBasePriceResult chỉ trả basePrice + dayType', () => {
  assert.deepEqual(new PriceRule({ id: 'x', format: 'F2D', dayType: 'WEEKEND', basePrice: 100_000 }).toBasePriceResult(), { basePrice: 100_000, dayType: 'WEEKEND' });
});
