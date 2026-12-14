import { z } from 'zod';

// Rạp dùng cả máy bàn (11 chữ số, vd 02838000001) lẫn di động (10). Số của người dùng vẫn chỉ 10.
const phone = z.string().trim().regex(/^0\d{9,10}$/, 'Số điện thoại gồm 10 hoặc 11 chữ số, bắt đầu bằng 0');
const fields = {
  cityId: z.uuid('cityId không hợp lệ'),
  name: z.string().trim().min(1, 'Vui lòng nhập tên rạp').max(100),
  address: z.string().trim().min(1, 'Vui lòng nhập địa chỉ').max(255),
  phone: phone.nullable(),
  isActive: z.boolean(),
};

export const createCinemaSchema = z.object({
  cityId: fields.cityId, name: fields.name, address: fields.address,
  phone: fields.phone.optional(), isActive: fields.isActive.optional(),
}).strict();

export const updateCinemaSchema = z.object(
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()])),
).strict().refine((v) => Object.keys(v).length > 0, { message: 'Cần ít nhất một trường để sửa.' });

const roomName = z.string().trim().min(1, 'Vui lòng nhập tên phòng').max(30, 'Tên phòng tối đa 30 ký tự');

export const createRoomSchema = z.object({
  name: roomName,
  template: z.enum(['SMALL', 'MEDIUM', 'LARGE'], 'Chọn mẫu sơ đồ ghế'),
}).strict();

export const updateRoomSchema = z.object({ name: roomName.optional(), isActive: z.boolean().optional() })
  .strict().refine((v) => Object.keys(v).length > 0, { message: 'Cần ít nhất một trường để sửa.' });
