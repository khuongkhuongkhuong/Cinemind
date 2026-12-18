// NFR-18: kiến trúc phân lớp routes -> controllers -> services -> Prisma, được KIỂM BẰNG TEST thay vì chỉ ghi trong tài liệu.
// Không cần database. Nếu ai đó import Prisma vào controller (hoặc để service đụng req/res), test này đỏ ngay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

const SRC = new URL('../src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : full.endsWith('.js') ? [full] : [];
  });
}
const read = (f) => readFileSync(f, 'utf8').split('\r\n').join('\n'); // chuẩn hóa xuống dòng: file có thể là CRLF (Windows)
const rel = (f) => relative(SRC, f).replaceAll('\\', '/');
// Bỏ chú thích để câu chữ trong comment không bị tính là code.
const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('đủ các lớp để kiểm tra (đề phòng đường dẫn sai làm test "qua" vì không quét file nào)', () => {
  for (const dir of ['controllers', 'routes', 'services', 'middlewares', 'validators']) {
    assert.ok(files(join(SRC, dir)).length > 0, `không thấy file nào trong ${dir}/`);
  }
});

test('⭐ controllers / routes / validators KHÔNG import Prisma (chỉ services được đụng database)', () => {
  const offenders = ['controllers', 'routes', 'validators']
    .flatMap((d) => files(join(SRC, d)))
    .filter((f) => /config\/prisma|@prisma\/client/.test(code(f)))
    .map(rel);
  assert.deepEqual(offenders, []);
});

test('middlewares không import Prisma trực tiếp: cần dữ liệu thì gọi service', () => {
  const offenders = files(join(SRC, 'middlewares')).filter((f) => /config\/prisma|@prisma\/client/.test(code(f))).map(rel);
  assert.deepEqual(offenders, []);
});

test('⭐ services KHÔNG đụng req / res / express (để AI Agent gọi service như tool)', () => {
  const offenders = files(join(SRC, 'services'))
    .filter((f) => /from 'express'|\breq\.|\bres\.|\(req[,)]|\(res[,)]/.test(code(f)))
    .map(rel);
  assert.deepEqual(offenders, []);
});

test('controller chỉ gọi service, không chứa truy vấn (không prisma., không $transaction)', () => {
  const offenders = files(join(SRC, 'controllers')).filter((f) => /\bprisma\b|\$transaction/.test(code(f))).map(rel);
  assert.deepEqual(offenders, []);
});

test('⭐ ai/ (kênh trợ lý AI, docs/07 mục 9) KHÔNG import Prisma và không đụng req/res: chỉ gọi services', () => {
  const dir = join(SRC, 'ai');
  if (!existsSync(dir)) return; // thư mục được tạo ở bước 3 của giai đoạn AI; có rồi thì quy tắc tự áp dụng
  const offenders = files(dir)
    .filter((f) => /config\/prisma|@prisma\/client|from 'express'|\breq\.|\bres\./.test(code(f)))
    .map(rel);
  assert.deepEqual(offenders, []);
});

test('services có import Prisma là bình thường, nhưng KHÔNG import từ controllers / routes (không phụ thuộc ngược lớp)', () => {
  const offenders = files(join(SRC, 'services')).filter((f) => /from '\.\.\/(controllers|routes)\//.test(code(f))).map(rel);
  assert.deepEqual(offenders, []);
});

// ------------------------------------------------------------------ Truy vấn nằm trong service (docs/04 mục 5.2, v1.26) ------------------------------------------------------------------

// Mỗi service phụ trách MỘT thực thể và chỉ truy vấn bảng (model Prisma) của thực thể đó. Tên = tên accessor của Prisma Client (db.<tên>).
const MODELS = {
  showtime: ['showtime'], seat: ['seat'], ticket: ['ticket'], order: ['order', 'orderCombo'], payment: ['payment'],
  pricing: ['priceRule', 'seatTypeSurcharge'], auth: ['refreshToken'], user: ['user'], promotion: ['promotion'],
  movie: ['movie'], room: ['room'], combo: [], chat: ['chatSession', 'chatMessage'], emailCode: ['emailCode'],
  // Service quản trị / báo cáo ĐÃ chuyển: không còn truy vấn bảng nào trực tiếp, mọi truy vấn qua lớp thực thể (docs/04 v1.34).
  adminPricing: [], adminPromotion: [], adminOrder: [], adminUser: [], adminCatalog: [], adminBanner: [], adminCinema: [], adminMovie: [], audit: [], catalog: [], report: [],
};
// Service còn truy vấn NHIỀU bảng bằng prisma trực tiếp (tồn đọng, docs/04 v1.26: admin*, report, audit, catalog). Thêm service mới => phải chọn một trong hai.
const LEGACY_SERVICES = [];
const serviceName = (f) => basename(f).replace('.service.js', '');
const serviceFiles = () => files(join(SRC, 'services'));

test('⭐ không còn thư mục src/dao/ (tầng DAO đã bỏ, truy vấn nằm trong service cùng thực thể)', () => {
  assert.equal(existsSync(join(SRC, 'dao')), false);
  assert.deepEqual(files(SRC).filter((f) => /\/dao\/|\.dao\.js/.test(read(f)) && !f.endsWith('architecture.test.js')).map(rel), []);
});

test('mọi service đều được phân loại: có bảng sở hữu (MODELS) hoặc nằm trong danh sách tồn đọng (không có service mới nào lọt qua mà chưa quyết định)', () => {
  const all = serviceFiles().map(serviceName).sort();
  assert.deepEqual(all, [...Object.keys(MODELS), ...LEGACY_SERVICES].sort());
});

test('⭐ service chỉ truy vấn bảng của thực thể mình (cần thực thể khác thì gọi hàm public của service đó) và không gọi prisma.$transaction (dùng runInTransaction)', () => {
  const offenders = [];
  for (const f of serviceFiles()) {
    const name = serviceName(f);
    if (!MODELS[name]) continue;
    const src = code(f);
    for (const m of src.matchAll(/\b(?:prisma|db|tx)\.(\w+)\.(?:find\w*|create\w*|update\w*|delete\w*|upsert|count|groupBy|aggregate)\b/g)) {
      if (!MODELS[name].includes(m[1])) offenders.push(name + '.service truy vấn bảng ' + m[1]);
    }
    if (/\$transaction/.test(src)) offenders.push(name + '.service gọi $transaction trực tiếp');
  }
  assert.deepEqual([...new Set(offenders)], []);
});

/** Các hàm có JSDoc @internal của một file service: [{ name, params }]. */
function internalFunctions(file) {
  const src = read(file);
  const out = [];
  for (const m of src.matchAll(/\/\*\*((?:(?!\*\/)[\s\S])*?)@internal((?:(?!\*\/)[\s\S])*?)\*\/\s*\nexport\s+(?:async\s+function\s+(\w+)\s*\(|const\s+(\w+)\s*=\s*(?:async\s+)?\()/g)) {
    const open = m.index + m[0].length - 1;
    let depth = 0; let close = open;
    for (let i = open; i < src.length; i++) { if (src[i] === '(') depth++; else if (src[i] === ')' && --depth === 0) { close = i; break; } }
    out.push({ name: m[3] || m[4], params: src.slice(open + 1, close).trim() });
  }
  return out;
}

/** Các hàm `static async` (đọc / ghi bảng) của một file lớp thực thể (docs/04 v1.34): [{ name, params }]. */
function entityQueryFunctions(file) {
  const src = code(file);
  const out = [];
  for (const m of src.matchAll(/\bstatic\s+async\s+(\w+)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    let depth = 0; let close = open;
    for (let i = open; i < src.length; i++) { if (src[i] === '(') depth++; else if (src[i] === ')' && --depth === 0) { close = i; break; } }
    out.push({ name: m[1], params: src.slice(open + 1, close).trim() });
  }
  return out;
}
const entityFiles = () => files(join(SRC, 'entities')).filter((f) => basename(f) !== 'index.js');
const entityName = (f) => basename(f).replace('.entity.js', '');

test('⭐ có hàm truy vấn (@internal trong service HOẶC static async trong lớp thực thể) — đề phòng regex quét sai làm test "qua" vì không thấy hàm nào', () => {
  const total = [...serviceFiles().flatMap((f) => internalFunctions(f)), ...entityFiles().flatMap((f) => entityQueryFunctions(f))];
  assert.ok(total.length >= 40, 'chỉ thấy ' + total.length + ' hàm truy vấn');
  for (const n of ['insertTickets', 'releaseExpiredHeldTickets', 'insertOrder', 'claimPaymentSuccess', 'claimPendingAction', 'lockRoom']) {
    assert.ok(total.some((f) => f.name === n), 'không thấy hàm truy vấn ' + n + ' (ở service @internal hay thực thể static)');
  }
});

test('⭐ hàm @internal chỉ được gọi trong file khai báo: không file nào khác trong src/ import chúng (cần dữ liệu thì gọi hàm public của service phụ trách)', () => {
  const offenders = [];
  for (const declaring of serviceFiles()) {
    const internal = internalFunctions(declaring).map((f) => f.name);
    if (internal.length === 0) continue;
    const base = basename(declaring);
    for (const f of files(SRC)) {
      if (f === declaring) continue;
      const src = code(f);
      for (const m of src.matchAll(new RegExp("import\\s*\\{([^}]*)\\}\\s*from\\s*'[^']*/" + base.replace('.', '\\.') + "'", 'g'))) {
        for (const item of m[1].split(',')) {
          const name = item.trim().split(/\s+as\s+/)[0];
          if (internal.includes(name)) offenders.push(rel(f) + ' import ' + name + ' từ ' + base);
        }
      }
      for (const m of src.matchAll(new RegExp("import\\s*\\*\\s*as\\s+(\\w+)\\s+from\\s*'[^']*/" + base.replace('.', '\\.') + "'", 'g'))) {
        for (const name of internal) if (new RegExp('\\b' + m[1] + '\\.' + name + '\\b').test(src)) offenders.push(rel(f) + ' dùng ' + m[1] + '.' + name);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test('⭐ mọi hàm truy vấn (@internal trong service, static async trong thực thể) có tham số cuối db = prisma (truyền tx khi trong transaction), trừ lockRoom(tx, roomId) vì tx là bắt buộc', () => {
  const offenders = [];
  const all = [
    ...serviceFiles().flatMap((f) => internalFunctions(f).map((fn) => ({ owner: serviceName(f) + '.service', ...fn }))),
    ...entityFiles().flatMap((f) => entityQueryFunctions(f).map((fn) => ({ owner: entityName(f) + '.entity', ...fn }))),
  ];
  for (const fn of all) {
    if (fn.name === 'lockRoom') { assert.equal(fn.params, 'tx, roomId'); continue; }
    if (!/db = prisma\s*$/.test(fn.params)) offenders.push(fn.owner + '.' + fn.name + '(' + fn.params + ')');
  }
  assert.deepEqual(offenders, []);
});

test('⭐ bất biến giữ ghế: không dùng skipDuplicates khi chèn vé (nó lặng lẽ bỏ ghế trùng và gây bán trùng); vé chỉ được chèn bằng MỘT createMany trong ticket.entity (Ticket.insertTickets)', () => {
  assert.deepEqual(files(SRC).filter((f) => /skipDuplicates/.test(code(f)) && /ticket\.createMany/.test(code(f))).map(rel), []);
  assert.doesNotMatch(code(join(SRC, 'entities', 'ticket.entity.js')), /skipDuplicates/);
  assert.match(code(join(SRC, 'entities', 'ticket.entity.js')), /ticket\.createMany/); // đúng là đang dùng createMany (trọng tài là UNIQUE (showtimeId, occupiedSeatId))
  assert.deepEqual(files(SRC).filter((f) => !f.endsWith('ticket.entity.js') && /ticket\.(createMany|create)\b/.test(code(f))).map(rel), []); // không nơi nào khác chèn vé
});

test('⭐ bất biến giữ ghế: MỌI bước trong transaction giữ ghế (order.runHoldTransaction) gọi hàm truy vấn / service với cùng `tx`', () => {
  const src = code(join(SRC, 'services', 'order.service.js'));
  const start = src.indexOf('function runHoldTransaction');
  assert.ok(start >= 0, 'không thấy runHoldTransaction');
  const body = src.slice(src.indexOf('runInTransaction(async (tx) => {', start), src.indexOf('}, TX_OPTIONS);', start));
  assert.ok(body.length > 100, 'không cắt được thân transaction');
  const statements = body.split(/\n\s*(?=await |return |const \w+ = await )/).slice(1); // MỌI lệnh gọi DAO / service, kể cả trong khối if
  assert.ok(statements.length >= 6, `chỉ thấy ${statements.length} lệnh`);
  const missing = statements.filter((st) => !/\btx\b/.test(st)).map((st) => st.split('\n')[0].trim());
  assert.deepEqual(missing, []);
  // vé của đơn được chèn bằng ticketService.holdTickets (một createMany, không skipDuplicates) — không có đường chèn vé nào khác
  assert.ok(statements.some((st) => /ticketService\.holdTickets\(/.test(st)), 'phải giữ ghế qua ticketService.holdTickets');
});

test('⭐ ticket.service: mọi lệnh truy vấn (Ticket.*) trong holdTickets / sellTicketsOfOrder / releaseTicketsOfOrders / hasActiveSales truyền `db` (để chạy chung transaction của order.service)', () => {
  const src = code(join(SRC, 'services', 'ticket.service.js'));
  for (const name of ['holdTickets', 'sellTicketsOfOrder', 'releaseTicketsOfOrders', 'hasActiveSales']) {
    const start = src.indexOf(name);
    assert.ok(start >= 0, `không thấy ${name}`);
    const body = src.slice(start, src.indexOf('\n}\n', start) > 0 ? src.indexOf('\n}\n', start) : src.indexOf('\n', start + 200));
    const daoCalls = body.match(/(?:await )?(?:insertTickets|releaseExpiredHeldTickets|markTicketSold|listTicketsOfOrder|releaseHeldTicketsOfOrders|countActiveSalesOfShowtime)\([^;]*\);?/g) ?? [];
    assert.ok(daoCalls.length > 0, `${name}: không thấy lệnh truy vấn`);
    assert.deepEqual(daoCalls.filter((c) => !/\bdb\)/.test(c)), [], `${name}: có lệnh truy vấn không truyền db`);
  }
});

test('⭐ chat: mọi bước trong MỖI transaction (ghi tin + cập nhật trạng thái phiên) gọi hàm truy vấn với cùng `tx`', () => {
  const src = code(join(SRC, 'services', 'chat.service.js'));
  const bodies = [...src.matchAll(/runInTransaction\(async \(tx\) => \{([\s\S]*?)\n  \}\);/g)].map((m) => m[1]);
  assert.equal(bodies.length, 2, 'chat.service phải có đúng 2 transaction (chat và confirm)');
  for (const body of bodies) {
    const statements = body.split(/\n\s*(?=await )/).slice(1);
    assert.equal(statements.length, 2);
    assert.deepEqual(statements.filter((st) => !/\btx\b/.test(st)).map((st) => st.split('\n')[0].trim()), []);
  }
});

test('⭐ bất biến IPN: MỌI bước của order.markPaid và của transaction xác nhận (payment) dùng cùng tx / db; chỉ markOrderPaid mới đưa đơn sang PAID', () => {
  // (1) order.service.markPaid(…, db): mọi lệnh đụng dữ liệu phải truyền db
  const order = code(join(SRC, 'services', 'order.service.js'));
  const start = order.indexOf('export async function markPaid(');
  assert.ok(start >= 0, 'không thấy markPaid');
  const body = order.slice(start, order.indexOf('\n}\n', start));
  const statements = body.split(/\n\s*(?=await |return |const \w+ = await |if \(.*\) await )/).slice(1);
  assert.ok(statements.length >= 7, `chỉ thấy ${statements.length} lệnh`);
  const missing = statements
    .filter((st) => /\b(getOrderById|releaseTicketsOfOrders|setOrderStatus|sellTicketsOfOrder|markOrderPaid|recordUsage|addPoints)\(/.test(st))
    .filter((st) => !/\bdb\b/.test(st))
    .map((st) => st.split('\n')[0].trim());
  assert.deepEqual(missing, []);
  assert.ok(/ticketService\.sellTicketsOfOrder\(/.test(body), 'markPaid phải bán vé qua ticketService.sellTicketsOfOrder');

  // (2) payment.service: transaction xác nhận và nhánh "ghế đã mất" đều dùng tx
  const pay = code(join(SRC, 'services', 'payment.service.js'));
  const cs = pay.indexOf('async function confirmInTransaction(tx');
  assert.ok(cs >= 0, 'không thấy confirmInTransaction');
  const confirmBody = pay.slice(cs, pay.indexOf('\n}\n', cs));
  assert.ok(/claimPaymentSuccess\([^;]*\btx\)/.test(confirmBody) && /orderService\.markPaid\([^;]*\btx\)/.test(confirmBody), 'xác nhận thanh toán phải dùng tx');
  const branch = pay.slice(pay.indexOf('const marked = await runInTransaction'), pay.indexOf('return marked ?'));
  assert.ok(/claimPaymentSuccess\([^;]*\btx\)/.test(branch) && /markRefundPending\([^;]*\btx\)/.test(branch), 'nhánh REFUND_PENDING phải dùng tx');

  // (3) markOrderPaid được ĐỊNH NGHĨA ở order.entity.js (câu UPDATE) và chỉ order.service gọi nó; chỉ payment.service gọi orderService.markPaid
  assert.deepEqual(files(SRC).filter((f) => !/order\.(service|entity)\.js$/.test(f) && /markOrderPaid/.test(code(f))).map(rel), []);
  assert.match(code(join(SRC, 'services', 'order.service.js')), /Order\.markOrderPaid\(/);
  assert.doesNotMatch(code(join(SRC, 'services', 'order.service.js')), /status:\s*'PAID'/); // service không tự ghi PAID
  assert.deepEqual(files(SRC).filter((f) => !f.endsWith('payment.service.js') && !f.endsWith('order.service.js') && /\bmarkPaid\(/.test(code(f))).map(rel), []);
  // Không nơi nào ngoài order.entity.js (markOrderPaid) được GHI trạng thái PAID (đọc / lọc theo PAID ở report... thì bình thường).
  const writers = files(SRC).filter((f) => !f.endsWith('order.entity.js') && /data:\s*\{[^}]*status:\s*'PAID'/.test(code(f))).map(rel);
  assert.deepEqual(writers, []);
});

// ------------------------------------------------------------------ Vé là lớp trung gian Suất chiếu – Ghế (docs/03 v1.3) ------------------------------------------------------------------

test('⭐ không còn dấu vết của SeatLock trong src/ (đã bỏ bảng; trạng thái giữ / bán nằm trên Ticket.status)', () => {
  assert.deepEqual(files(SRC).filter((f) => /seatLock|SeatLock/.test(read(f))).map(rel), []);
});

test('⭐ schema.prisma có UNIQUE (showtimeId, occupiedSeatId) trên Ticket — trọng tài chống trùng ghế — và hai file schema (docs/ và code/) giống hệt', () => {
  const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
  const ticket = schema.slice(schema.indexOf('model Ticket {'), schema.indexOf('}', schema.indexOf('model Ticket {')));
  assert.match(ticket, /@@unique\(\[showtimeId, occupiedSeatId\]\)/);
  assert.match(ticket, /occupiedSeatId\s+String\?/); // nullable: vé RELEASED để NULL nên không chặn ai
  assert.doesNotMatch(schema, /model SeatLock|enum LockStatus/);
  const docs = new URL('../../../docs/schema.prisma', import.meta.url);
  if (existsSync(docs)) assert.equal(readFileSync(docs, 'utf8').replace(/\r\n/g, '\n'), schema.replace(/\r\n/g, '\n'));
});

test('⭐ occupiedSeatId CHỈ do ticket.entity.js ghi / đọc trong src/ (cột kỹ thuật, luôn cùng câu lệnh với status); ticket.service chỉ điều phối', () => {
  assert.deepEqual(files(SRC).filter((f) => !/ticket\.entity\.js$/.test(f) && /occupiedSeatId/.test(code(f))).map(rel), []);
  assert.match(code(join(SRC, 'entities', 'ticket.entity.js')), /occupiedSeatId/);
});

// ------------------------------------------------------------------ Lớp thực thể tự đọc / ghi bảng của mình (docs/04 mục 5.2, v1.34) ------------------------------------------------------------------

// Mỗi lớp thực thể: bảng (accessor Prisma) nó ĐƯỢC truy vấn + service phụ trách thực thể đó. Lớp thực thể chỉ truy vấn bảng của chính nó.
const ENTITY_OWNERS = {
  showtime: { tables: ['showtime'], service: 'showtime' },
  movie: { tables: ['movie', 'movieGenre'], service: 'movie' },
  room: { tables: ['room'], service: 'room' },
  seat: { tables: ['seat'], service: 'seat' },
  ticket: { tables: ['ticket'], service: 'ticket' },
  seatTypeSurcharge: { tables: ['seatTypeSurcharge'], service: 'pricing' },
  priceRule: { tables: ['priceRule'], service: 'pricing' },
  order: { tables: ['order', 'orderCombo'], service: 'order' },
  payment: { tables: ['payment'], service: 'payment' },
  promotion: { tables: ['promotion'], service: 'promotion' },
  user: { tables: ['user'], service: 'user' },
  emailCode: { tables: ['emailCode'], service: 'emailCode' },
  refreshToken: { tables: ['refreshToken'], service: 'auth' },
  chatSession: { tables: ['chatSession'], service: 'chat' },
  chatMessage: { tables: ['chatMessage'], service: 'chat' },
  combo: { tables: ['combo'], service: 'combo' },
  genre: { tables: ['genre'], service: 'adminCatalog' },
  city: { tables: ['city'], service: 'catalog' },
  cinema: { tables: ['cinema'], service: 'catalog' },
  banner: { tables: ['banner'], service: 'adminBanner' },
  auditLog: { tables: ['auditLog'], service: 'audit' },
};
// Thực thể ĐÃ chuyển hàm đọc / ghi từ service sang lớp thực thể (làm từng thực thể, thêm tên vào đây khi chuyển xong).
// Với thực thể trong danh sách này: service phụ trách KHÔNG còn gọi prisma.<bảng> / tx.<bảng> / db.<bảng> cho bảng đó.
const MIGRATED = ['seat', 'seatTypeSurcharge', 'priceRule', 'movie', 'room', 'user', 'emailCode', 'refreshToken', 'chatSession', 'chatMessage', 'payment', 'promotion', 'showtime', 'ticket', 'order', 'combo', 'genre', 'city', 'cinema', 'banner', 'auditLog'];
// Service còn được gọi $queryRaw / $executeRaw (khóa tư vấn, SQL thô). Đã rỗng: lockRoom -> Room, lockUserOrders -> Order, SQL thô của vé -> Ticket. Chỉ được rút gọn, không được nới.
const RAW_SQL_SERVICES = [];
const TABLE_CALL = /\b(?:prisma|db|tx)\.(\w+)\.(?:find\w*|create\w*|update\w*|delete\w*|upsert|count|groupBy|aggregate)\b/g;

test('entities/ (docs/04 v1.34): mỗi file thực thể được khai báo trong ENTITY_OWNERS; có thể import Prisma và dùng async, nhưng KHÔNG import service / controller / routes / ai / middlewares', () => {
  const list = entityFiles();
  assert.ok(list.length >= 14, 'thiếu file trong entities/');
  assert.deepEqual(list.map(entityName).filter((n) => !ENTITY_OWNERS[n]), [], 'thực thể chưa được khai báo trong ENTITY_OWNERS');
  const bad = list.filter((f) => /from '\.\.\/(services|controllers|routes|ai|middlewares|validators)\//.test(code(f))).map(rel);
  assert.deepEqual(bad, []);
});

test('⭐ lớp thực thể chỉ truy vấn bảng của CHÍNH NÓ (cần bảng khác thì service gọi service / thực thể tương ứng); không gọi $transaction (transaction là việc của service)', () => {
  const offenders = [];
  for (const f of entityFiles()) {
    const owner = ENTITY_OWNERS[entityName(f)];
    if (!owner) continue;
    const src = code(f);
    for (const m of src.matchAll(TABLE_CALL)) if (!owner.tables.includes(m[1])) offenders.push(entityName(f) + '.entity truy vấn bảng ' + m[1]);
    if (/\$transaction/.test(src)) offenders.push(entityName(f) + '.entity gọi $transaction');
  }
  assert.deepEqual([...new Set(offenders)], []);
});

test('⭐ thực thể ĐÃ chuyển (MIGRATED): service phụ trách không còn truy vấn bảng đó bằng prisma / tx / db (mọi truy vấn nằm trong lớp thực thể)', () => {
  for (const name of MIGRATED) assert.ok(ENTITY_OWNERS[name], 'MIGRATED có thực thể lạ: ' + name);
  const offenders = [];
  for (const name of MIGRATED) {
    const { tables, service } = ENTITY_OWNERS[name];
    assert.ok(entityQueryFunctions(join(SRC, 'entities', name + '.entity.js')).length > 0, name + ' đã MIGRATED nhưng lớp thực thể chưa có hàm static async nào');
    const f = join(SRC, 'services', service + '.service.js');
    for (const m of code(f).matchAll(TABLE_CALL)) if (tables.includes(m[1])) offenders.push(service + '.service còn truy vấn bảng ' + m[1] + ' (thực thể ' + name + ' đã chuyển)');
  }
  assert.deepEqual([...new Set(offenders)], []);
});

test('SQL thô ($queryRaw / $executeRaw) chỉ nằm trong lớp thực thể hoặc các service trong RAW_SQL_SERVICES (danh sách này chỉ được rút gọn, không được nới)', () => {
  const offenders = serviceFiles()
    .filter((f) => /\$(?:queryRaw|executeRaw)/.test(code(f)) && !RAW_SQL_SERVICES.includes(serviceName(f)) && !LEGACY_SERVICES.includes(serviceName(f)))
    .map(rel);
  assert.deepEqual(offenders, []);
  const stale = RAW_SQL_SERVICES.filter((n) => !/\$(?:queryRaw|executeRaw)/.test(code(join(SRC, 'services', n + '.service.js'))));
  assert.deepEqual(stale, [], 'đã hết SQL thô trong service này: xóa khỏi RAW_SQL_SERVICES');
});

test('⭐ (v1.35) KHÔNG nơi nào ngoài src/entities/ (và config/prisma.js) gọi prisma / db / tx .<bảng>.<thao tác> hay $queryRaw / $executeRaw / $transaction: mọi truy vấn nằm trong lớp thực thể', () => {
  const offenders = files(SRC)
    .filter((f) => !/[\\/]entities[\\/]/.test(f) && !f.endsWith('prisma.js'))
    .filter((f) => new RegExp(TABLE_CALL.source).test(code(f)) || /\$(?:queryRaw|executeRaw|transaction)\b/.test(code(f)))
    .map(rel);
  assert.deepEqual(offenders, []);
});

test('⭐ controllers / routes / middlewares / validators / ai KHÔNG import lớp thực thể (chỉ service được dùng hàm truy vấn của thực thể)', () => {
  const offenders = ['controllers', 'routes', 'middlewares', 'validators', 'ai']
    .flatMap((d) => files(join(SRC, d)))
    .filter((f) => /from '(?:\.\.\/)+entities\//.test(code(f)))
    .map(rel);
  assert.deepEqual(offenders, []);
});

test('vòng import showtime.service <-> seat.service (docs/04 v1.25) an toàn: không dùng import của nhau ở mức module (chỉ trong thân hàm)', () => {
  for (const [file, other] of [['showtime', 'seat'], ['seat', 'showtime']]) {
    const lines = code(join(SRC, 'services', `${file}.service.js`)).split('\n');
    // dòng "import * as xService" / "import { ... } from './other.service.js'" chỉ được dùng bên trong function / arrow có thân; top-level không gọi hàm của other
    const topLevelCalls = lines.filter((l) => /^(const|let|var)\s+\w+\s*=\s*(await\s+)?\w*(Service|seat|showtime)\w*\./.test(l) && new RegExp(`${other}`, 'i').test(l));
    assert.deepEqual(topLevelCalls, [], `${file}.service gọi ${other}.service ở mức module`);
  }
});

test('⭐ mô hình ngôn ngữ chỉ được gọi trong ai/llm/gemini.js (còn lại chỉ biết giao diện `complete`); khóa API chỉ đọc ở env.js / server.js / factory.js và không bao giờ bị in ra', () => {
  const callers = files(SRC).filter((f) => /generativelanguage\.googleapis\.com/.test(code(f))).map(rel);
  assert.deepEqual(callers, ['ai/llm/gemini.js']);
  assert.deepEqual(files(SRC).filter((f) => /@anthropic-ai\/sdk|anthropic/i.test(code(f))).map(rel), [], 'đã bỏ nhà cung cấp Claude'); // quyết định D1 (04/12/2026)
  const readers = files(SRC).filter((f) => /GEMINI_API_KEY/.test(code(f))).map(rel).sort();
  assert.deepEqual(readers, ['ai/llm/factory.js', 'config/env.js', 'server.js']); // factory.js: nơi duy nhất chọn nhà cung cấp theo khóa
  const leaks = files(SRC).filter((f) => /console\.\w+\(\s*(env\.)?(GEMINI_API_KEY|apiKey)\s*[,)]|\$\{[^}]*(GEMINI_API_KEY|apiKey)[^}]*\}/.test(code(f))).map(rel);
  assert.deepEqual(leaks, []);
});
