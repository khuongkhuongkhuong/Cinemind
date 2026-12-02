// Quét mã QR bằng camera (FR-22). Phần "đọc một khung hình" tách riêng để component dễ kiểm thử.

/** Nội dung QR của vé Cinemind ("CINEMIND:K7Q2M9XA") hoặc chính mã vé ("K7Q2-M9XA"). Mã QR lạ (link, wifi...) bị bỏ qua. */
export const isTicketQr = (text) => /^cinemind:[a-z0-9-]{8,12}$/i.test(String(text).trim()) || /^[a-z0-9]{4}-?[a-z0-9]{4}$/i.test(String(text).trim());

const MAX_WIDTH = 640; // thu nhỏ khung hình trước khi giải mã: nhanh hơn nhiều mà vẫn đọc được QR đưa gần camera

/**
 * Giải mã một khung hình của thẻ <video>.
 * @param {HTMLVideoElement} video
 * @param {HTMLCanvasElement} canvas thẻ canvas dùng lại giữa các lần gọi (không tạo mới mỗi khung hình)
 * @param {(data: Uint8ClampedArray, width: number, height: number, options?: object) => ({ data: string } | null)} jsQR
 * @returns {string | null} nội dung QR, hoặc null nếu khung hình chưa có mã
 */
export function readFrame(video, canvas, jsQR) {
  if (!video.videoWidth || !video.videoHeight) return null; // camera chưa sẵn sàng
  const scale = Math.min(1, MAX_WIDTH / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
}

/** Lời giải thích dễ hiểu cho lỗi mở camera. */
export function cameraErrorText(error) {
  if (!window.isSecureContext) return 'Trình duyệt chỉ cho mở camera trên trang HTTPS (hoặc localhost). Hãy dùng ô nhập mã bên dưới.';
  switch (error?.name) {
    case 'NotAllowedError': case 'SecurityError': return 'Bạn chưa cho phép dùng camera. Hãy cấp quyền camera cho trang này trong trình duyệt rồi thử lại.';
    case 'NotFoundError': case 'OverconstrainedError': return 'Không tìm thấy camera trên thiết bị này.';
    case 'NotReadableError': return 'Camera đang được ứng dụng khác sử dụng.';
    default: return 'Không mở được camera. Hãy dùng ô nhập mã bên dưới.';
  }
}
