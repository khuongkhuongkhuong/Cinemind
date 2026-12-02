import { useEffect, useRef, useState } from 'react';
import { cameraErrorText, isTicketQr, readFrame } from '@/lib/qrScan';
import Button from '@/components/ui/Button';

const INTERVAL_MS = 150; // đọc khoảng 6 khung hình mỗi giây là đủ, đỡ tốn pin

/**
 * Khung quét QR bằng camera sau của điện thoại / webcam. Đọc thấy mã vé thì gọi `onCode(nội dung)` MỘT lần rồi tắt camera;
 * mã QR không phải vé Cinemind bị bỏ qua (kèm nhắc). Tắt camera cả khi đóng khung hoặc rời trang.
 * `decode` (tùy chọn) thay bộ giải mã mặc định để kiểm thử.
 */
export default function QrScanner({ onCode, onClose, decode }) {
  const video = useRef(null);
  const [state, setState] = useState({ status: 'starting', message: '' });
  const callbacks = useRef({ onCode, onClose });
  callbacks.current = { onCode, onClose };

  useEffect(() => {
    let alive = true;
    let stream; let timer;
    const canvas = document.createElement('canvas');
    const stop = () => { alive = false; clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'NotFoundError' });
        const read = decode ?? (await import('jsqr')).default; // nạp thư viện giải mã khi thật sự cần (không làm nặng trang chủ)
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play?.();
        setState({ status: 'scanning', message: '' });
        timer = setInterval(() => {
          const text = decode ? decode(video.current) : readFrame(video.current, canvas, read);
          if (!text) return;
          if (isTicketQr(text)) { stop(); callbacks.current.onCode(text); } // chỉ báo một lần: stop() chặn các lần đọc sau
          else setState({ status: 'scanning', message: 'Đây không phải mã QR vé Cinemind.' });
        }, INTERVAL_MS);
      } catch (error) {
        if (alive) setState({ status: 'error', message: cameraErrorText(error) });
      }
    })();
    return stop;
  }, [decode]);

  return (
    <section aria-label="Quét mã QR bằng camera" className="space-y-3 rounded-2xl border border-ink-600 bg-ink-900 p-4">
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-black">
        <video ref={video} playsInline muted className="h-full w-full object-cover" />
        {state.status === 'scanning' && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-8 rounded-xl border-4 border-white/80" />
        )}
        {state.status === 'starting' && <p role="status" className="absolute inset-0 flex items-center justify-center text-sm text-white">Đang mở camera…</p>}
      </div>
      {state.status === 'scanning' && <p role="status" className="text-sm text-ink-300">Đưa mã QR trên vé vào khung hình.</p>}
      {state.message && <p role="alert" className={`text-sm ${state.status === 'error' ? 'text-red-300' : 'text-gold-400'}`}>{state.message}</p>}
      <Button variant="secondary" onClick={() => callbacks.current.onClose()}>Đóng camera</Button>
    </section>
  );
}
