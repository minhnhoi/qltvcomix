import { test, expect, type Page } from '@playwright/test';
import QRCode from 'qrcode';

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Địa chỉ email').fill('admin@e2e.invalid');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('E2E-Admin!927364');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL('http://127.0.0.1:4010/');
}

async function payosFixture(page: Page) {
  const state = { status: 'pending', amount: 100000, balance: 0, failures: 0, requests: [] as any[], restored: false };
  const order = {
    _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', provider: 'payos', status: 'pending', amount: 100000, orderCode: 123456789,
    checkoutUrl: 'https://pay.payos.vn/web/e2e-fixture', qrImage: await QRCode.toDataURL('COMIX-E2E-NO-BANK-TRANSFER'),
    accountNumber: '123456789', accountName: 'COMIX TEST', description: 'COMIX6789',
    expiresAt: new Date(Date.now() + 900000).toISOString(), createdAt: new Date().toISOString()
  };
  await page.route('**/api/wallet', async route => {
    await route.fulfill({ json: { data: { balance: state.balance, transactions: [], orders: state.restored ? [order] : [], payment: { provider: 'payos', available: true, minAmount: 10000, maxAmount: 5000000 } } } });
  });
  await page.route('**/api/wallet/topup', async route => {
    state.requests.push(route.request().postDataJSON());
    if (state.failures-- > 0) { await route.fulfill({ status: 502, json: { error: { message: 'PayOS tạm gián đoạn. Thử lại đơn này.' } } }); return; }
    state.amount = state.requests.at(-1).amount;
    await route.fulfill({ json: { data: { ...order, amount: state.amount } } });
  });
  await page.route('**/api/wallet/orders/*', async route => {
    if (state.status === 'completed') state.balance = state.amount;
    await route.fulfill({ json: { data: { ...order, amount: state.amount, status: state.status } } });
  });
  await page.route('**/api/wallet/orders/*/cancel', async route => {
    state.status = 'cancelled';
    await route.fulfill({ json: { data: { ...order, amount: state.amount, status: state.status } } });
  });
  return state;
}

test('selects or enters an amount and creates a PayOS order only after payment click', async ({ page }) => {
  await login(page); const state = await payosFixture(page);
  await page.goto('/account/wallet');
  await page.getByRole('button', { name: 'Nạp tiền', exact: true }).click();
  await page.getByRole('button', { name: '200.000 ₫', exact: true }).click();
  const input = page.getByLabel('Số tiền muốn nạp (VNĐ)');
  await expect(input).toHaveValue('200000'); expect(state.requests).toHaveLength(0);
  await input.fill('9999');
  await expect(page.getByRole('button', { name: /^Thanh toán/ })).toBeDisabled();
  await expect(page.locator('#topup-amount-help')).toContainText('10.000');
  await input.fill('125678');
  await page.getByRole('button', { name: /^Thanh toán/ }).click();
  await expect(page.getByRole('img', { name: /Mã VietQR/ })).toBeVisible();
  expect(state.requests).toHaveLength(1); expect(state.requests[0].amount).toBe(125678);
  await expect(page.locator('.wallet-feature h2')).toContainText('0');
  await expect(page.getByRole('link', { name: 'Mở trang thanh toán PayOS' })).toHaveAttribute('href', 'https://pay.payos.vn/web/e2e-fixture');
  state.status = 'completed';
  await page.getByRole('button', { name: 'Kiểm tra lại trạng thái' }).click();
  await expect(page.getByRole('heading', { name: 'Nạp ví thành công' })).toBeVisible();
  await page.getByRole('button', { name: 'Về ví của tôi' }).click();
  await expect(page.locator('.wallet-feature h2')).toContainText('125.678');
});

test('keeps the amount and idempotency key after a failed payment request', async ({ page }) => {
  await login(page); const state = await payosFixture(page); state.failures = 1;
  await page.goto('/account/wallet'); await page.getByRole('button', { name: 'Nạp tiền', exact: true }).click();
  await page.getByLabel('Số tiền muốn nạp (VNĐ)').fill('123456');
  await page.getByRole('button', { name: /^Thanh toán/ }).click();
  await expect(page.getByRole('alert')).toContainText('PayOS tạm gián đoạn');
  await expect(page.getByLabel('Số tiền muốn nạp (VNĐ)')).toHaveValue('123456');
  await page.getByRole('button', { name: /^Thanh toán/ }).click();
  await expect(page.getByRole('img', { name: /Mã VietQR/ })).toBeVisible();
  expect(state.requests[0].key).toBe(state.requests[1].key);
});

test('restores a pending order, ignores a forged success return URL and handles cancellation', async ({ page }) => {
  await login(page); const state = await payosFixture(page); state.restored = true;
  await page.goto('/account/wallet?payment=aaaaaaaaaaaaaaaaaaaaaaaa&status=PAID&code=00');
  await expect(page.getByRole('heading', { name: 'Thanh toán nạp ví' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Đang chờ xác nhận');
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await page.getByRole('button', { name: 'Xem thanh toán' }).click();
  await page.getByRole('button', { name: 'Hủy đơn thanh toán' }).click();
  await expect(page.getByRole('heading', { name: 'Đơn thanh toán đã hủy' })).toBeVisible();
  expect(state.balance).toBe(0);
});

test('payment form and QR remain usable on mobile, landscape and dark theme', async ({ page }) => {
  await login(page); await payosFixture(page);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/account/wallet'); await page.getByRole('button', { name: 'Nạp tiền', exact: true }).click();
  await expect(page.getByLabel('Số tiền muốn nạp (VNĐ)')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: /^Thanh toán/ }).click();
  await expect(page.getByRole('img', { name: /Mã VietQR/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 812, height: 375 });
  await expect(page.getByRole('button', { name: 'Đóng', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Hủy đơn thanh toán' }).click();
  await expect(page.getByRole('heading', { name: 'Đơn thanh toán đã hủy' })).toBeVisible();
});

test('explicit demo mode exercises the real local backend without bank transfers', async ({ page }) => {
  await login(page); await page.goto('/account/wallet');
  await page.getByRole('button', { name: 'Nạp tiền', exact: true }).click();
  await expect(page.getByText('Ví thử nghiệm', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Nạp thử/ }).click();
  await expect(page.getByRole('heading', { name: 'Nạp ví thành công' })).toBeVisible();
  await page.getByRole('button', { name: 'Về ví của tôi' }).click();
  await expect(page.locator('.wallet-feature h2')).toContainText('100.000');
});
