/** Bỏ dấu tiếng Việt + chữ thường: "Nhà Bà Nữ" -> "nha ba nu" (dùng cho searchKey). */
export function removeAccents(str) {
  return str
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/**
 * Vô hiệu hóa ký tự đại diện của LIKE ("%", "_", "\\") trong từ khóa người dùng gõ: Prisma `contains` không tự làm việc này.
 */
export const escapeLike = (str) => str.replace(/[\\%_]/g, '\\$&');

/** "Nhà Bà Nữ" -> "nha-ba-nu" */
export function slugify(str) {
  return removeAccents(str)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
