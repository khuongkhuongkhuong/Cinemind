// Lớp thực thể (docs/04 mục 5.2, v1.34): dữ liệu + hàm nghiệp vụ + hàm đọc/ghi bảng của CHÍNH NÓ (static async, db = prisma). Không import service / controller; làm theo từng thực thể (xem MIGRATED trong tests/architecture.test.js).
export { Showtime } from './showtime.entity.js';
export { Movie } from './movie.entity.js';
export { Room } from './room.entity.js';
export { Seat } from './seat.entity.js';
export { Ticket } from './ticket.entity.js';
export { SeatTypeSurcharge } from './seatTypeSurcharge.entity.js';
export { PriceRule } from './priceRule.entity.js';
export { Order } from './order.entity.js';
export { Payment } from './payment.entity.js';
export { Promotion } from './promotion.entity.js';
export { User } from './user.entity.js';
export { EmailCode } from './emailCode.entity.js';
export { RefreshToken } from './refreshToken.entity.js';
export { ChatSession } from './chatSession.entity.js';
export { ChatMessage } from './chatMessage.entity.js';
export { Combo } from './combo.entity.js';
export { Genre } from './genre.entity.js';
