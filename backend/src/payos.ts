import { PayOS } from '@payos/node';
import { payosConfig } from './config.js';
import { fail } from './helpers.js';

export function payosConfigured() {
  return Boolean(payosConfig.PAYOS_CLIENT_ID && payosConfig.PAYOS_API_KEY && payosConfig.PAYOS_CHECKSUM_KEY);
}

export function getPayOS() {
  if (!payosConfigured()) fail(503, 'PAYOS_NOT_CONFIGURED', 'Thanh toán PayOS chưa được cấu hình. Vui lòng liên hệ quản trị viên.');
  return new PayOS({
    clientId: payosConfig.PAYOS_CLIENT_ID, apiKey: payosConfig.PAYOS_API_KEY,
    checksumKey: payosConfig.PAYOS_CHECKSUM_KEY, timeout: 15000, maxRetries: 1, logLevel: 'off'
  });
}

// Keep the transport separate so integration tests can simulate the merchant API
// while exercising the real signature verifier, routes and database transactions.
export const paymentGateway = {
  create: (input: Parameters<PayOS['paymentRequests']['create']>[0]) => getPayOS().paymentRequests.create(input),
  get: (orderCode: number) => getPayOS().paymentRequests.get(orderCode),
  cancel: (orderCode: number) => getPayOS().paymentRequests.cancel(orderCode, 'Người dùng hủy nạp ví'),
  verify: (body: Parameters<PayOS['webhooks']['verify']>[0]) => getPayOS().webhooks.verify(body)
};
