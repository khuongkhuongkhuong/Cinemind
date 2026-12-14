import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import HomePage from './HomePage';

const server = setupServer(
  http.get('/api/v1/banners', () => HttpResponse.json({ success: true, data: [] })),
  http.get('/api/v1/movies', () => HttpResponse.json({ success: true, data: [], meta: { page: 1, pageSize: 10, total: 0, totalPages: 0 } })),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterAll(() => server.close());
afterEach(() => server.resetHandlers());

const renderHome = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><HomePage /></MemoryRouter>
  </QueryClientProvider>,
);

describe('HomePage (P01)', () => {
  it('"Xem tất cả" mở đúng nhóm phim đang chọn (URL dùng now | soon)', async () => {
    const user = userEvent.setup();
    renderHome();
    const link = screen.getByRole('link', { name: /Xem tất cả/ });
    expect(link).toHaveAttribute('href', '/movies?status=now');

    await user.click(screen.getByRole('tab', { name: 'Sắp chiếu' }));
    expect(link).toHaveAttribute('href', '/movies?status=soon');
  });
});
