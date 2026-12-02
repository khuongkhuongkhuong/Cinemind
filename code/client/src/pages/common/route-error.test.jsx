import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import RouteErrorPage from './RouteErrorPage';
import { routes, adminRoutes } from '@/routes/router';

function Boom() { throw new Error('chi tiết kỹ thuật không được lộ'); }
const open = (children, path = '/') => render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <Boom />, errorElement: <RouteErrorPage />, children }], { initialEntries: [path] })} />);

describe('RouteErrorPage', () => {
  let log;
  beforeEach(() => { log = vi.spyOn(console, 'error').mockImplementation(() => {}); }); // React in lỗi ra console khi bắt lỗi vẽ
  afterEach(() => log.mockRestore());

  it('⭐ trang bị lỗi: báo tiếng Việt, có nút tải lại và về trang chủ, không lộ chi tiết kỹ thuật', () => {
    open();
    expect(screen.getByRole('alert')).toHaveTextContent('Có lỗi xảy ra');
    expect(screen.getByRole('button', { name: 'Tải lại trang' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/');
    expect(document.body).not.toHaveTextContent('chi tiết kỹ thuật');
    expect(document.body).not.toHaveTextContent('Unexpected Application Error');
  });

  it('đường dẫn không có trong router: báo 404, không có nút tải lại', () => {
    render(<RouterProvider router={createMemoryRouter([{ path: '/chi-co-trang-nay', element: <p>ok</p>, errorElement: <RouteErrorPage /> }], { initialEntries: ['/khong-co'] })} />);
    expect(screen.getByRole('heading', { name: 'Không tìm thấy trang' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tải lại trang' })).not.toBeInTheDocument();
  });

  it('⭐ cả khu khách hàng lẫn khu quản trị đều có trang báo lỗi (không còn màn hình lỗi mặc định)', () => {
    for (const group of [routes, adminRoutes]) {
      expect(group.every((r) => r.errorElement), 'mỗi nhóm route gốc phải có errorElement').toBe(true);
    }
  });
});
