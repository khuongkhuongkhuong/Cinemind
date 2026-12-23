// Báo cho các TAB KHÁC khi tab này đăng nhập / đăng xuất. Mọi tab dùng chung cookie refresh nên chỉ có MỘT phiên; không báo
// thì tab cũ vẫn hiện người cũ nhưng lần refresh sau lại thao tác bằng quyền của người mới.
// Gửi kèm access token để tab kia dùng ngay, KHÔNG tự gọi /auth/refresh: server xoay vòng refresh token, nhiều tab cùng gọi
// một lúc thì chỉ một tab thành công, các tab còn lại bị đăng xuất oan. BroadcastChannel chỉ đi trong cùng origin và không lưu lại.
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('cinemind:auth') : null;

/** @param {{ user: object|null, accessToken?: string }} session `user: null` = đã đăng xuất */
export const announceSession = (session) => channel?.postMessage(session);

/** Nghe phiên đổi ở tab khác. Trả về hàm hủy đăng ký. */
export function onSessionChanged(listener) {
  if (!channel) return () => {};
  const handle = (event) => listener(event.data);
  channel.addEventListener('message', handle);
  return () => channel.removeEventListener('message', handle);
}
