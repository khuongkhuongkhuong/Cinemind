// Quét QR bằng camera (FR-22). jsdom không có camera nên giả lập getUserMedia và bộ giải mã.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { http } from 'msw';
import { setupServer } from 'msw/node';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StaffCheckInPage from './StaffCheckInPage';
import QrScanner from '@/components/staff/QrScanner';
import { cameraErrorText, isTicketQr, readFrame } from '@/lib/qrScan';
import { ok, renderPage } from '@/test/helpers';

const secure = (value) => Object.defineProperty(window, 'isSecureContext', { configurable: true, value });
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterAll(() => server.close());
afterEach(() => server.resetHandlers());

describe('lib/qrScan (hàm thuần)', () => {
  it('chỉ nhận QR của vé Cinemind hoặc chính mã vé; QR lạ bị bỏ qua', () => {
    for (const ok1 of ['CINEMIND:K7Q2M9XA', 'cinemind:k7q2-m9xa', 'K7Q2-M9XA', 'k7q2m9xa']) expect(isTicketQr(ok1), ok1).toBe(true);
    for (const bad of ['https://gia-mao.com', 'WIFI:S:abc;;', 'CINEMIND:', 'hello world', '']) expect(isTicketQr(bad), bad).toBe(false);
  });

  it('đọc khung hình: thu nhỏ khung lớn, chưa có hình thì trả null, trả đúng nội dung giải mã được', () => {
    const calls = [];
    const context = { drawImage: () => {}, getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(4), width: w, height: h }) };
    const canvas = { getContext: () => context };
    const jsQR = (data, w, h) => { calls.push([w, h]); return { data: 'CINEMIND:K7Q2M9XA' }; };
    expect(readFrame({ videoWidth: 0, videoHeight: 0 }, canvas, jsQR)).toBeNull();
    expect(readFrame({ videoWidth: 1920, videoHeight: 1080 }, canvas, jsQR)).toBe('CINEMIND:K7Q2M9XA');
    expect(calls[0]).toEqual([640, 360]);
    expect(readFrame({ videoWidth: 320, videoHeight: 240 }, canvas, () => null)).toBeNull();
  });

  it('lỗi camera được giải thích bằng tiếng Việt', () => {
    secure(true);
    expect(cameraErrorText({ name: 'NotAllowedError' })).toMatch(/chưa cho phép/);
    expect(cameraErrorText({ name: 'NotFoundError' })).toMatch(/Không tìm thấy camera/);
    expect(cameraErrorText({ name: 'NotReadableError' })).toMatch(/đang được ứng dụng khác/);
    expect(cameraErrorText(new Error('lạ'))).toMatch(/Không mở được camera/);
    secure(false);
    expect(cameraErrorText({ name: 'NotAllowedError' })).toMatch(/HTTPS/); // trang HTTP thường (không phải localhost) bị trình duyệt chặn camera
  });
});

describe('QrScanner', () => {
  let stop; let getUserMedia;
  beforeEach(() => {
    secure(true);
    stop = vi.fn();
    getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }));
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    HTMLMediaElement.prototype.play = vi.fn(async () => {});
  });

  it('⭐ đọc thấy mã vé: báo ĐÚNG MỘT lần và tắt camera; xin camera sau của thiết bị', async () => {
    const onCode = vi.fn();
    render(<QrScanner decode={() => 'CINEMIND:K7Q2M9XA'} onCode={onCode} onClose={() => {}} />);
    await waitFor(() => expect(onCode).toHaveBeenCalledWith('CINEMIND:K7Q2M9XA'));
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); }); // chờ thêm vài nhịp đọc
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalled();
    expect(getUserMedia.mock.calls[0][0].video.facingMode).toEqual({ ideal: 'environment' });
  });

  it('QR lạ: không báo, vẫn quét tiếp và nhắc nhân viên', async () => {
    const onCode = vi.fn();
    render(<QrScanner decode={() => 'https://gia-mao.com'} onCode={onCode} onClose={() => {}} />);
    expect(await screen.findByText('Đây không phải mã QR vé Cinemind.')).toBeInTheDocument();
    expect(onCode).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  });

  it('không cho phép camera: báo cách xử lý, không sập', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    render(<QrScanner decode={() => null} onCode={() => {}} onClose={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('chưa cho phép');
  });

  it('thiết bị không có camera API: báo không tìm thấy camera', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    render(<QrScanner decode={() => null} onCode={() => {}} onClose={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Không tìm thấy camera');
  });

  it('⭐ rời khỏi khung quét thì camera được tắt (không để đèn camera sáng)', async () => {
    const { unmount } = render(<QrScanner decode={() => null} onCode={() => {}} onClose={() => {}} />);
    await screen.findByText('Đưa mã QR trên vé vào khung hình.');
    unmount();
    expect(stop).toHaveBeenCalled();
  });
});

describe('Trang soát vé + camera', () => {
  beforeEach(() => {
    secure(true);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
    HTMLMediaElement.prototype.play = vi.fn(async () => {});
  });

  it('⭐ bấm "Quét QR bằng camera", quét được thì tự tra cứu bằng mã đã chuẩn hóa và đóng camera', async () => {
    const seen = [];
    server.use(http.get('/api/v1/staff/tickets/:code', ({ params }) => {
      seen.push(params.code);
      return ok({ canCheckIn: true, order: { id: 'o1', code: 'K7Q2M9XA', status: 'PAID', checkedInAt: null, seats: [{ seatId: 'a', label: 'G7' }], showtime: { startTime: '2026-10-02T12:45:00.000Z', format: 'F2D', audio: 'SUBTITLE', movie: { title: 'Phim thử', ageRating: 'T13' }, cinema: { name: 'Rạp A' }, room: { name: 'Phòng 3' } } } });
    }));
    // bộ giải mã mặc định là jsQR nên thay bằng khung giả qua mock module
    vi.doMock('jsqr', () => ({ default: () => ({ data: 'cinemind:k7q2-m9xa' }) }));
    const canvasContext = { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(canvasContext);
    vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(640);
    vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(480);

    const user = userEvent.setup();
    renderPage([{ path: '/', element: <StaffCheckInPage /> }], '/');
    await user.click(screen.getByRole('button', { name: 'Quét QR bằng camera' }));
    expect(await screen.findByText('Phim thử')).toBeInTheDocument();
    expect(seen).toEqual(['K7Q2M9XA']);
    expect(screen.getByLabelText('Mã đặt vé hoặc nội dung mã QR')).toHaveValue('cinemind:k7q2-m9xa');
    expect(screen.queryByRole('region', { name: 'Quét mã QR bằng camera' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quét QR bằng camera' })).toBeInTheDocument();
    vi.doUnmock('jsqr');
  });
});
