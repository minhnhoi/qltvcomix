import { config } from './config.js';
import { AppError } from './helpers.js';

export type EmailMessage = { to: string; subject: string; text: string; html: string; key: string };

function senderDomain() {
  return config.RESEND_FROM.match(/(?:<|^)([^<>\s]+@[^<>\s]+)>?$/)?.[1]?.split('@')[1]?.toLowerCase() || '';
}

class EmailDeliveryError extends AppError {
  constructor(status: number, code: string, message: string, public delivery: {
    provider: 'resend'; status: number; reason: string; senderDomain: string;
  }) { super(status, code, message); }
}

function rejectedEmail(status: number, body: unknown) {
  const data = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  const name = typeof data.name === 'string' ? data.name : '';
  const message = typeof data.message === 'string' ? data.message : '';
  let reason = 'provider_rejected', code = 'EMAIL_REJECTED', publicStatus = 502;
  let publicMessage = 'Dịch vụ email chưa gửi được thư. Vui lòng thử lại sau hoặc liên hệ quản trị viên.';
  if (/domain.*not verified|verify a domain|only send testing emails/i.test(message)) {
    reason = 'sender_domain_unverified'; code = 'EMAIL_SENDER_UNVERIFIED'; publicStatus = 503;
    publicMessage = 'Địa chỉ gửi email chưa được xác minh. Vui lòng liên hệ quản trị viên.';
  } else if (status === 401 || ['suspended_api_key', 'restricted_api_key', 'missing_api_key'].includes(name) || /API key is invalid/i.test(message)) {
    reason = 'invalid_credentials'; code = 'EMAIL_AUTH_FAILED'; publicStatus = 503;
    publicMessage = 'Cấu hình dịch vụ email không hợp lệ. Vui lòng liên hệ quản trị viên.';
  } else if (['daily_quota_exceeded', 'monthly_quota_exceeded'].includes(name)) {
    reason = 'quota_exceeded'; code = 'EMAIL_QUOTA_EXCEEDED'; publicStatus = 503;
    publicMessage = 'Dịch vụ email đã đạt giới hạn gửi thư. Vui lòng thử lại sau hoặc liên hệ quản trị viên.';
  } else if (status === 429) {
    reason = 'rate_limited'; code = 'EMAIL_RATE_LIMIT'; publicStatus = 503;
    publicMessage = 'Dịch vụ email đang quá tải. Vui lòng thử lại sau ít phút.';
  }
  // Keep provider response bodies, credentials, recipients and OTPs out of logs
  // and API responses. These fields are sufficient to diagnose configuration.
  return new EmailDeliveryError(publicStatus, code, publicMessage, {
    provider: 'resend', status, reason, senderDomain: senderDomain()
  });
}

// Tests replace this boundary; OTPs never leave the server in an API response.
export const mailTransport = {
  async send(message: EmailMessage) {
    if (!config.RESEND_API_KEY || !config.RESEND_FROM) {
      throw new AppError(503, 'EMAIL_NOT_CONFIGURED', 'Chức năng gửi email chưa sẵn sàng. Vui lòng liên hệ quản trị viên.');
    }
    let response: globalThis.Response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': message.key },
        body: JSON.stringify({ from: config.RESEND_FROM, to: [message.to], subject: message.subject, text: message.text, html: message.html })
      });
    } catch { throw new AppError(502, 'EMAIL_UNAVAILABLE', 'Chưa gửi được email. Vui lòng thử lại sau.'); }
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      throw rejectedEmail(response.status, body);
    }
    const result = await response.json().catch(() => null) as { id?: unknown } | null;
    if (!result || typeof result.id !== 'string' || !result.id) throw new AppError(502, 'EMAIL_UNAVAILABLE', 'Chưa xác nhận được email đã gửi. Vui lòng thử lại sau.');
    return result.id;
  }
};

function frame(content: string) {
  return `<div style="background:#f6f4ee;padding:40px 20px;font-family:Arial,sans-serif;color:#193b34"><div style="max-width:480px;margin:auto;background:#fff;padding:36px;border-radius:16px"><h2>comix<span style="color:#286651">.</span></h2>${content}<p style="font-size:12px;color:#66736a">Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email.</p></div></div>`;
}

export async function sendOtp(to: string, code: string, key: string, purpose: 'register'|'change'|'reset' = 'register') {
  const action=purpose==='register'?'đăng ký':purpose==='change'?'đổi mật khẩu':'khôi phục mật khẩu';
  return mailTransport.send({ to, key, subject: `${code} — Mã xác minh ${action} COMIX`,
    text: `Mã xác minh ${action} COMIX: ${code}. Mã có hiệu lực 10 phút. Không chia sẻ mã này với bất kỳ ai.`,
    html: frame(`<h1>Xác minh ${action}</h1><p>Nhập mã sau để xác nhận ${action}:</p><p style="font-size:36px;font-weight:700;letter-spacing:10px">${code}</p><p>Mã có hiệu lực <strong>10 phút</strong>. Không chia sẻ mã này.</p>`) });
}

export async function sendAccountLink(to: string, secret: string, kind: 'verify-email' | 'reset-password') {
  const frontend = (config.CLIENT_URL || config.CLIENT_ORIGIN).replace(/\/$/, '');
  const link = `${frontend}/${kind}?token=${encodeURIComponent(secret)}`;
  const title = kind === 'reset-password' ? 'Đặt lại mật khẩu COMIX' : 'Xác minh email COMIX';
  await mailTransport.send({ to, key: `${kind}/${secret}`, subject: title,
    text: `${title}: ${link}. Liên kết có hiệu lực 30 phút và chỉ dùng một lần.`,
    html: frame(`<h1>${title}</h1><p>Liên kết có hiệu lực 30 phút và chỉ dùng một lần.</p><a href="${link}" style="display:inline-block;padding:14px 24px;background:#193b34;color:#fff;border-radius:8px">Tiếp tục</a>`) });
}
