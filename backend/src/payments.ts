import { randomInt } from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import QRCode from 'qrcode';
import { config, payosConfig } from './config.js';
import { PaymentOrder, Notification } from './models.js';
import { ledger, topup } from './finance.js';
import { AppError, fail } from './helpers.js';
import { payosConfigured, paymentGateway } from './payos.js';

export function paymentSettings() {
  const partial = [payosConfig.PAYOS_CLIENT_ID, payosConfig.PAYOS_API_KEY, payosConfig.PAYOS_CHECKSUM_KEY].some(Boolean);
  const provider = payosConfigured() ? 'payos' : !partial && config.DEMO_PAYMENTS === 'true' ? 'demo' : 'unavailable';
  return { provider, available: provider !== 'unavailable', minAmount: 10000, maxAmount: 5000000 };
}

export async function publicPayment(order: any) {
  return {
    _id: String(order._id), amount: order.amount, provider: order.provider || 'demo',
    status: order.status, demo: order.demo, orderCode: order.orderCode, checkoutUrl: order.checkoutUrl,
    qrImage: order.status === 'pending' && order.qrCode
      ? await QRCode.toDataURL(order.qrCode, { width: 320, margin: 4, errorCorrectionLevel: 'M' }) : undefined,
    accountNumber: order.accountNumber, accountName: order.accountName, bankBin: order.bankBin,
    description: order.description, expiresAt: order.expiresAt, paidAt: order.paidAt, createdAt: order.createdAt
  };
}

function returnUrl(orderId: string) {
  const url = new URL(config.CLIENT_URL || config.CLIENT_ORIGIN);
  if (url.href.includes('#')) url.hash = '/account/wallet?payment=' + orderId;
  else { url.pathname = url.pathname.replace(/\/$/, '') + '/account/wallet'; url.search = '?payment=' + orderId; }
  return url.href;
}

function providerError(error: unknown): never {
  if (error instanceof AppError) throw error;
  fail(502, 'PAYOS_UNAVAILABLE', 'Chưa thể kết nối PayOS. Vui lòng thử lại; số dư chỉ cập nhật sau khi xác nhận thanh toán.');
}

// One stored order code per idempotency key, even when requests arrive together.
// A retry always reuses that code at PayOS; it never creates a second payable order.
const creating = new Map<string, Promise<any>>();
export async function createTopup(user: string, amount: number, requestKey: string) {
  const key = `topup:${user}:${requestKey}`;
  const previous = await PaymentOrder.findOne({ key });
  if (previous && previous.amount !== amount) fail(409, 'KEY_REUSED', 'Mã yêu cầu đã dùng với số tiền khác.');
  if (previous?.provider === 'demo') return previous;
  const settings = paymentSettings();
  if (settings.provider === 'demo') return topup(user, amount, requestKey);
  if (!settings.available) fail(503, 'PAYOS_NOT_CONFIGURED', 'Thanh toán PayOS chưa được cấu hình. Vui lòng liên hệ quản trị viên.');
  let order = previous;
  if (!order) {
    try {
      order = await PaymentOrder.findOneAndUpdate({ key }, { $setOnInsert: {
        user, amount, key, provider: 'payos', demo: false, status: 'pending',
        orderCode: randomInt(1, 2 ** 48), expiresAt: new Date(Date.now() + payosConfig.PAYOS_EXPIRE_MINUTES * 60000)
      } }, { upsert: true, new: true, setDefaultsOnInsert: true });
    } catch (error: any) {
      if (error.code !== 11000) throw error;
      order = await PaymentOrder.findOne({ key });
      if (!order) throw error;
    }
  }
  if (order.amount !== amount) fail(409, 'KEY_REUSED', 'Mã yêu cầu đã dùng với số tiền khác.');
  if (order.checkoutUrl || order.status !== 'pending') return order;
  const running = creating.get(key);
  if (running) return running;
  const work = provisionLink(order).finally(() => creating.delete(key));
  creating.set(key, work);
  return work;
}

async function provisionLink(order: any) {
  try {
    const callback = returnUrl(String(order._id));
    let link;
    try {
      link = await paymentGateway.create({
        orderCode: order.orderCode, amount: order.amount,
        description: 'COMIX' + String(order.orderCode).slice(-4),
        items: [{ name: 'Nạp ví COMIX', quantity: 1, price: order.amount }],
        returnUrl: callback, cancelUrl: callback, expiredAt: Math.floor(order.expiresAt.getTime() / 1000)
      });
    } catch (error) {
      // The create response can be lost after PayOS accepted it. Recover the
      // same code through the authenticated API before asking the user to retry.
      const existing = await paymentGateway.get(order.orderCode).catch(() => { throw error; });
      if (existing.amount !== order.amount || existing.orderCode !== order.orderCode) fail(409, 'PAYMENT_MISMATCH', 'Thông tin đơn thanh toán không khớp.');
      if (!/^[a-zA-Z0-9-]+$/.test(existing.id)) throw error;
      await PaymentOrder.updateOne({ _id: order._id }, { $set: {
        paymentLinkId: existing.id, checkoutUrl: `https://pay.payos.vn/web/${existing.id}`
      } });
      return applyProviderStatus(await PaymentOrder.findById(order._id), existing);
    }
    if (link.orderCode !== order.orderCode || link.amount !== order.amount || link.currency !== 'VND') fail(409, 'PAYMENT_MISMATCH', 'Thông tin đơn thanh toán không khớp.');
    const checkout = new URL(link.checkoutUrl);
    if (checkout.protocol !== 'https:' || checkout.hostname !== 'pay.payos.vn' || checkout.username || checkout.password) fail(502, 'PAYMENT_URL', 'Liên kết thanh toán PayOS không hợp lệ.');
    await PaymentOrder.updateOne({ _id: order._id }, { $set: {
      paymentLinkId: link.paymentLinkId, checkoutUrl: link.checkoutUrl, qrCode: link.qrCode,
      accountNumber: link.accountNumber, accountName: link.accountName, bankBin: link.bin,
      description: link.description
    } });
    return PaymentOrder.findById(order._id);
  } catch (error) { providerError(error); }
}

async function completePayment(orderId: string) {
  return mongoose.connection.transaction(async session => {
    const order = await PaymentOrder.findById(orderId).session(session);
    if (!order || order.provider !== 'payos') fail(404, 'NOT_FOUND', 'Không tìm thấy đơn thanh toán.');
    if (order.status === 'completed') return order;
    // Order, wallet, append-only ledger and notification commit together.
    order.status = 'completed'; order.paidAt = new Date();
    await order.save({ session });
    await ledger(String(order.user), order.amount, 'topup', `payos:${order._id}`, String(order._id), 'Nạp ví qua PayOS', session, false);
    await Notification.create([{ user: order.user, title: 'Nạp ví thành công',
      message: `Đã cộng ${order.amount.toLocaleString('vi-VN')}đ vào ví qua PayOS.` }], { session });
    return order;
  });
}

async function applyProviderStatus(order: any, link: Awaited<ReturnType<typeof paymentGateway.get>>) {
  if (link.orderCode !== order.orderCode || link.amount !== order.amount || (order.paymentLinkId && link.id !== order.paymentLinkId)) {
    fail(409, 'PAYMENT_MISMATCH', 'Thông tin đơn thanh toán không khớp.');
  }
  if (link.status === 'PAID' && link.amountPaid >= order.amount) return completePayment(String(order._id));
  const status = link.status === 'CANCELLED' ? 'cancelled' : link.status === 'EXPIRED' ? 'expired' : undefined;
  await PaymentOrder.updateOne({ _id: order._id, status: { $ne: 'completed' } }, {
    $set: { lastCheckedAt: new Date(), ...(status ? { status } : {}) }
  });
  return PaymentOrder.findById(order._id);
}

const checking = new Map<string, Promise<any>>();
export async function getPayment(user: string, orderId: string, cancel = false) {
  const order = await PaymentOrder.findOne({ _id: orderId, user });
  if (!order) fail(404, 'NOT_FOUND', 'Không tìm thấy đơn thanh toán.');
  if (order.provider !== 'payos' || order.status === 'completed') return order;
  if (!cancel && order.lastCheckedAt && Date.now() - order.lastCheckedAt.getTime() < 5000) return order;
  if (cancel) {
    try { return await applyProviderStatus(order, await paymentGateway.cancel(order.orderCode)); }
    catch (error) { providerError(error); }
  }
  return reconcile(order);
}

function reconcile(order: any) {
  const id = String(order._id);
  const existing = checking.get(id);
  if (existing) return existing;
  const work = (async () => {
    try { return await applyProviderStatus(order, await paymentGateway.get(order.orderCode)); }
    catch (error) {
      // An interrupted create may have left only the local intent. Reopening
      // that intent safely provisions its original order code again.
      if (!order.paymentLinkId) return provisionLink(order);
      providerError(error);
    }
  })().finally(() => checking.delete(id));
  checking.set(id, work);
  return work;
}

export const paymentWebhookRouter = Router();
paymentWebhookRouter.post('/payos/webhook', async (req, res) => {
  if (!payosConfigured()) fail(503, 'PAYOS_NOT_CONFIGURED', 'PayOS chưa được cấu hình.');
  let data;
  try { data = await paymentGateway.verify(req.body); }
  catch { fail(400, 'INVALID_SIGNATURE', 'Chữ ký PayOS không hợp lệ.'); }
  // Only signed data controls fulfillment. The outer success/code fields and
  // browser return URL are never proof of payment.
  if (data.code !== '00') { res.json({ success: true }); return; }
  const order = await PaymentOrder.findOne({ orderCode: data.orderCode, provider: 'payos' });
  // PayOS sends a signed sample while registering the webhook.
  if (!order) { res.json({ success: true }); return; }
  if (data.currency !== 'VND' || (order.paymentLinkId && order.paymentLinkId !== data.paymentLinkId)) fail(409, 'PAYMENT_MISMATCH', 'Thông tin thanh toán không khớp.');
  if (order.status !== 'completed') await reconcile(order);
  res.json({ success: true });
});
