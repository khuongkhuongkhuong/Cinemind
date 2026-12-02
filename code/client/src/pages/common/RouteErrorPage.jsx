import { useEffect } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import Button from '@/components/ui/Button';

/**
 * Trang báo lỗi khi một trang bị lỗi lúc vẽ (thay màn hình tiếng Anh "Unexpected Application Error" của React Router).
 * Không hiện chi tiết kỹ thuật cho người dùng (chỉ ghi vào console để lập trình viên xem). Dùng <a> thay vì <Link>:
 * khi ứng dụng đã lỗi, tải lại hẳn trang là cách chắc chắn nhất để thoát khỏi trạng thái hỏng.
 */
export default function RouteErrorPage() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  useEffect(() => { if (!notFound) console.error('[Cinemind] lỗi khi vẽ trang:', error); }, [error, notFound]);

  return (
    <main role="alert" className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
      <p aria-hidden="true" className="text-7xl font-black text-ink-600">{notFound ? '404' : '!'}</p>
      <h1 className="text-2xl font-bold">{notFound ? 'Không tìm thấy trang' : 'Có lỗi xảy ra'}</h1>
      <p className="text-ink-300">
        {notFound
          ? 'Đường dẫn bạn truy cập không tồn tại hoặc đã được di chuyển.'
          : 'Trang gặp sự cố ngoài ý muốn. Bạn thử tải lại trang; nếu vẫn lỗi, hãy quay về trang chủ. Đơn hàng đang giữ ghế của bạn không bị ảnh hưởng.'}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {!notFound && <Button onClick={() => window.location.reload()}>Tải lại trang</Button>}
        <a href="/" className="inline-flex h-10 items-center justify-center rounded border border-ink-500 bg-ink-900 px-4 text-sm font-bold text-ink-100 hover:bg-ink-800">Về trang chủ</a>
      </div>
    </main>
  );
}
