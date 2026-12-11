// Test đơn vị cho lớp thực thể (docs/04 v1.32): hàm thuần, không cần database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Showtime, Movie, Room, Seat, Ticket, SeatTypeSurcharge, PriceRule, Order, Payment, Promotion, User, EmailCode, ChatSession, ChatMessage } from '../src/entities/index.js';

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

// ---- Đợt 2: Order, Payment, Promotion, User ----

const paidOrder = (extra = {}) => new Order({
  status: 'PAID', checkedInAt: null, total: 155_000, userId: 'u1', expiresAt: at(10),
  tickets: [{ seatId: 's1', showtime: { startTime: at(0), status: 'OPEN' } }], ...extra,
});

test('Order.evaluateCheckIn: ranh giới ±30 phút (gồm hai đầu mút) và thứ tự ưu tiên lý do (BR-34)', () => {
  const o = paidOrder();
  assert.deepEqual(o.evaluateCheckIn(at(-31)), { canCheckIn: false, reason: 'TOO_EARLY' });
  assert.equal(o.evaluateCheckIn(at(-30)).canCheckIn, true);
  assert.equal(o.evaluateCheckIn(at(30)).canCheckIn, true);
  assert.deepEqual(o.evaluateCheckIn(at(31)), { canCheckIn: false, reason: 'TOO_LATE' });
  assert.equal(paidOrder({ status: 'PENDING' }).evaluateCheckIn(at(0)).reason, 'NOT_PAID');
  assert.equal(paidOrder({ checkedInAt: at(0) }).evaluateCheckIn(at(999)).reason, 'ALREADY_USED'); // đã dùng ưu tiên hơn ngoài giờ
  assert.equal(paidOrder({ tickets: [{ showtime: { startTime: at(0), status: 'CANCELLED' } }] }).evaluateCheckIn(at(0)).reason, 'SHOWTIME_CANCELLED');
  assert.ok(o.tickets[0] instanceof Ticket, 'vé lồng nhau thành thực thể Ticket');
});

test('Order: canBeConfirmed / isAmountMatched / calcPoints (BR-25) / isExpired', () => {
  for (const status of ['PENDING', 'EXPIRED', 'CANCELLED']) assert.equal(paidOrder({ status }).canBeConfirmed(), true, status);
  for (const status of ['PAID', 'REFUND_PENDING', 'REFUNDED']) assert.equal(paidOrder({ status }).canBeConfirmed(), false, status);
  assert.equal(paidOrder().isAmountMatched(155_000), true);
  assert.equal(paidOrder().isAmountMatched(155_001), false);
  assert.equal(paidOrder().calcPoints(), 15); // floor(155000 / 10000)
  assert.equal(paidOrder({ total: 9_999 }).calcPoints(), 0);
  assert.equal(paidOrder({ expiresAt: at(0) }).isExpired(at(0)), true); // đúng hạn: đã hết
  assert.equal(paidOrder({ expiresAt: at(1) }).isExpired(at(0)), false);
});

test('Order.assertPayableBy: đúng chủ, còn PENDING, còn hạn — lỗi theo đúng thứ tự FORBIDDEN > NOT_PENDING > EXPIRED', () => {
  const pending = (extra) => paidOrder({ status: 'PENDING', ...extra });
  assert.doesNotThrow(() => pending().assertPayableBy('u1', at(0)));
  assert.throws(() => pending().assertPayableBy('u2', at(0)), (e) => e.code === 'FORBIDDEN');
  assert.throws(() => paidOrder().assertPayableBy('u1', at(0)), (e) => e.code === 'ORDER_NOT_PENDING');
  assert.throws(() => pending({ expiresAt: at(-1) }).assertPayableBy('u1', at(0)), (e) => e.code === 'ORDER_EXPIRED');
});

test('Order.toDto: suất lấy từ vé đầu, tổng tiền và mã giảm giá đúng như hợp đồng API', () => {
  const dto = new Order({
    id: 'o1', code: 'ABC', status: 'PENDING', expiresAt: at(10), seatTotal: 100, comboTotal: 20, discount: 10, total: 110, paidAt: null, checkedInAt: null,
    tickets: [{ seatId: 's1', seatLabel: 'A1', seatType: 'VIP', price: 100, showtime: { id: 'st', startTime: at(60), format: 'F2D', audio: 'SUB', movie: { title: 'M' }, room: { name: 'R1', cinema: { name: 'C1' } } } }],
    combos: [{ comboId: 'c1', quantity: 2, unitPrice: 10, combo: { name: 'Bắp' } }],
    promotion: { code: 'KM', name: 'Khuyến mãi' },
  }).toDto();
  assert.deepEqual(dto.seats, [{ seatId: 's1', label: 'A1', type: 'VIP', price: 100 }]);
  assert.deepEqual(dto.combos, [{ comboId: 'c1', name: 'Bắp', quantity: 2, unitPrice: 10, subtotal: 20 }]);
  assert.deepEqual(dto.promotion, { code: 'KM', name: 'Khuyến mãi', discount: 10 });
  assert.deepEqual([dto.showtime.cinema, dto.showtime.room], [{ name: 'C1' }, { name: 'R1' }]);
  assert.equal(dto.total, 110);
});

test('Payment: isPending và matchesVnpAmount (VNPay nhân 100, so chính xác)', () => {
  const p = new Payment({ status: 'PENDING', amount: 155_000 });
  assert.equal(p.isPending(), true);
  assert.equal(new Payment({ status: 'SUCCESS' }).isPending(), false);
  assert.equal(p.matchesVnpAmount('15500000'), true);
  assert.equal(p.matchesVnpAmount(15_500_000), true);
  assert.equal(p.matchesVnpAmount('155000'), false);
  assert.equal(p.matchesVnpAmount(undefined), false);
});

test('Promotion.assertUsable: từng lý do PROMO_INVALID (BR-22) và Promotion.calcDiscount (% có trần, cố định, không âm)', () => {
  const promo = (extra = {}) => new Promotion({
    isActive: true, startAt: at(-60), endAt: at(60), usageLimit: null, usedCount: 0, minOrderValue: 100_000,
    discountType: 'PERCENT', discountValue: 10, maxDiscount: 30_000, ...extra,
  });
  const reason = (p, args) => { try { p.assertUsable({ now, ...args }); return null; } catch (e) { return e.details.reason; } };
  assert.equal(reason(promo(), { subtotal: 150_000, usedByUser: 0 }), null);
  assert.equal(reason(promo({ isActive: false }), { subtotal: 150_000, usedByUser: 0 }), 'NOT_FOUND');
  assert.equal(reason(promo({ startAt: at(1) }), { subtotal: 150_000, usedByUser: 0 }), 'NOT_STARTED');
  assert.equal(reason(promo({ endAt: at(-1) }), { subtotal: 150_000, usedByUser: 0 }), 'EXPIRED');
  assert.equal(reason(promo({ usageLimit: 5, usedCount: 5 }), { subtotal: 150_000, usedByUser: 0 }), 'USAGE_LIMIT_REACHED');
  assert.equal(reason(promo(), { subtotal: 99_999, usedByUser: 0 }), 'MIN_ORDER_NOT_MET');
  assert.equal(reason(promo(), { subtotal: 150_000, usedByUser: 1 }), 'ALREADY_USED');
  assert.equal(promo().calcDiscount(200_000), 20_000);
  assert.equal(promo().calcDiscount(900_000), 30_000); // chạm trần
  assert.equal(promo({ discountValue: 15, maxDiscount: null }).calcDiscount(99_999), 14_999); // làm tròn xuống
  assert.equal(promo({ discountType: 'FIXED', discountValue: 50_000 }).calcDiscount(30_000), 30_000); // không âm
});

test('⭐ User: toJSON / toPublicUser KHÔNG BAO GIỜ chứa passwordHash; isEmailVerified, canLogin', () => {
  const u = new User({ id: 'u1', email: 'a@b.c', passwordHash: 'bí-mật', fullName: 'A', phone: null, role: 'USER', points: 3, isActive: true, emailVerifiedAt: null });
  assert.equal(u.isEmailVerified(), false);
  assert.equal(new User({ emailVerifiedAt: at(0) }).isEmailVerified(), true);
  assert.equal(u.canLogin(), true);
  assert.equal(new User({ isActive: false }).canLogin(), false);
  assert.deepEqual(u.toPublicUser(), { id: 'u1', email: 'a@b.c', fullName: 'A', phone: null, role: 'USER', points: 3, emailVerified: false });
  assert.doesNotMatch(JSON.stringify(u), /passwordHash|bí-mật/);
  assert.doesNotMatch(JSON.stringify({ user: u }), /passwordHash|bí-mật/);
});

// ---- Đợt 3: EmailCode, ChatSession, ChatMessage ----

test('EmailCode: attemptsLeft, chờ 60 giây (canResend), cửa sổ 1 giờ (isInNewWindow) và hạn mức 5 mã (isQuotaUsedUp)', () => {
  const code = (extra = {}) => new EmailCode({ attempts: 0, sentAt: at(0), windowStart: at(0), sendCount: 1, ...extra });
  assert.equal(code({ attempts: 2 }).attemptsLeft(), 3);
  assert.equal(code({ attempts: 9 }).attemptsLeft(), 0); // không âm
  assert.equal(code().canResend(at(0.5)), false); // 30 giây: còn phải chờ
  assert.equal(code().cooldownLeftMs(at(0.5)), 30_000);
  assert.equal(code().canResend(at(1)), true); // đúng 60 giây: được
  assert.equal(code().isInNewWindow(at(59)), false);
  assert.equal(code().isInNewWindow(at(60)), true); // đúng 1 giờ: sang cửa sổ mới
  assert.equal(code({ sendCount: 5 }).isQuotaUsedUp(at(10)), true);
  assert.equal(code({ sendCount: 5 }).isQuotaUsedUp(at(60)), false); // cửa sổ mới thì đếm lại
  assert.equal(code({ sendCount: 4 }).isQuotaUsedUp(at(10)), false);
  assert.equal(code().windowLeftMs(at(10)), 50 * MIN);
  assert.equal(EmailCode.MAX_ATTEMPTS, 5);
});

test('ChatSession: isOwnedBy, isActive, getState (JSON lạ thì {}), getPendingAction theo actionId / hạn', () => {
  const pending = { actionId: 'a1', tool: 'hold_seats', expiresAt: at(5).toISOString() };
  const s = new ChatSession({ userId: 'u1', status: 'ACTIVE', state: { pendingAction: pending, currentOrderId: 'o1' } });
  assert.equal(s.isOwnedBy('u1'), true);
  assert.equal(s.isOwnedBy('u2'), false);
  assert.equal(s.isActive(), true);
  assert.equal(new ChatSession({ status: 'CLOSED' }).isActive(), false);
  assert.deepEqual(new ChatSession({ state: null }).getState(), {});
  assert.deepEqual(new ChatSession({ state: 'x' }).getState(), {});
  assert.equal(s.getPendingAction({ actionId: 'a1' }), pending);
  assert.equal(s.getPendingAction({ actionId: 'khac' }), null);
  assert.equal(s.getPendingAction({ actionId: null }), null); // thiếu actionId không khớp việc nào
  assert.equal(s.getPendingAction({ now: at(1) }), pending);
  assert.equal(s.getPendingAction({ now: at(6) }), null); // hết hạn
  assert.equal(s.getPendingAction({ actionId: 'a1' , now: at(6) }), null);
  assert.equal(new ChatSession({ state: {} }).getPendingAction({ actionId: 'a1' }), null);
});

test('ChatMessage.toLlmMessage: USER / ASSISTANT (kèm toolCalls) / TOOL (kèm callId)', () => {
  assert.deepEqual(new ChatMessage({ role: 'USER', content: 'chào' }).toLlmMessage(), { role: 'user', content: 'chào' });
  assert.deepEqual(new ChatMessage({ role: 'ASSISTANT', content: 'ok' }).toLlmMessage(), { role: 'assistant', content: 'ok' });
  const calls = [{ id: 'c1', name: 'find_showtimes', input: {} }];
  assert.deepEqual(new ChatMessage({ role: 'ASSISTANT', content: '', toolInput: { calls } }).toLlmMessage(), { role: 'assistant', content: '', toolCalls: calls });
  assert.deepEqual(new ChatMessage({ role: 'TOOL', content: '{}', toolName: 'find_showtimes', toolInput: { callId: 'c1' } }).toLlmMessage(),
    { role: 'tool', toolCallId: 'c1', name: 'find_showtimes', content: '{}' });
});

test('Order.isOwnedBy: đúng chủ đơn mới true; assertPayableBy dùng lại (sai chủ -> FORBIDDEN)', () => {
  const o = new Order({ userId: 'u1', status: 'PENDING', expiresAt: new Date(Date.now() + 60_000) });
  assert.equal(o.isOwnedBy('u1'), true);
  assert.equal(o.isOwnedBy('u2'), false);
  assert.throws(() => o.assertPayableBy('u2', new Date()), { code: 'FORBIDDEN' });
});

test('Payment.toVnpAmount (VND × 100) và toStatusDto (đúng ba trường của API)', () => {
  const p = new Payment({ orderId: 'o1', amount: 155_000, status: 'PENDING' });
  assert.equal(p.toVnpAmount(), 15_500_000);
  assert.equal(p.matchesVnpAmount(p.toVnpAmount()), true);
  assert.deepEqual(p.toStatusDto({ status: 'PAID' }), { orderId: 'o1', orderStatus: 'PAID', paymentStatus: 'PENDING' });
});
