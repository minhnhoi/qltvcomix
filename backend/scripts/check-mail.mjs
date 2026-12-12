import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

async function checkMail() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM?.trim();
  const domain = from?.match(/(?:<|^)([^<>\s]+@[^<>\s]+)>?$/)?.[1]?.split('@')[1]?.toLowerCase();
  if (!apiKey || !from) throw new Error('Thiếu RESEND_API_KEY hoặc RESEND_FROM trong backend/.env.');
  if (!domain) throw new Error('RESEND_FROM phải là địa chỉ email hợp lệ, ví dụ COMIX <noreply@domain-cua-ban.com>.');
  console.log('Kiểm tra Resend cho domain gửi: ' + domain);
  const headers = { Authorization: 'Bearer ' + apiKey };
  let page = 'https://api.resend.com/domains';
  let matched;
  do {
    const response = await fetch(page, { headers, signal: AbortSignal.timeout(15000) });
    const body = await response.json().catch(() => null);
    if (body?.name === 'restricted_api_key' && [401, 403].includes(response.status)) {
      throw new Error('Khóa chỉ có quyền gửi email nên không đọc được domain. Kiểm tra domain ' + domain + ' trên https://resend.com/domains.');
    }
    if (!response.ok) throw new Error('Không kiểm tra được domain Resend (HTTP ' + response.status + '). Kiểm tra khóa API và quyền truy cập.');
    if (!Array.isArray(body?.data)) throw new Error('Resend trả dữ liệu domain không hợp lệ.');
    matched = body.data.find(item => item.name === domain);
    const lastId = body.data.at(-1)?.id;
    page = !matched && body.has_more && lastId
      ? 'https://api.resend.com/domains?after=' + encodeURIComponent(lastId) : '';
  } while (page);
  if (!matched) throw new Error('RESEND_FROM dùng domain chưa có trong Resend. Đổi sang domain đã xác minh tại https://resend.com/domains.');
  const response = await fetch('https://api.resend.com/domains/' + encodeURIComponent(matched.id), {
    headers, signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('Không đọc được trạng thái domain (HTTP ' + response.status + ').');
  const details = await response.json();
  if (details.status !== 'verified' || details.capabilities?.sending === 'disabled') {
    throw new Error('Domain gửi chưa được xác minh hoặc chưa bật gửi email. Kiểm tra SPF/DKIM trong Resend.');
  }
  console.log('OK: khóa API truy cập được; domain đã xác minh và được phép gửi email.');
  console.log('Kiểm tra này không gửi email. Khởi động lại backend sau khi sửa .env.');
}

checkMail().catch(error => {
  console.error(error instanceof Error && ['TimeoutError', 'TypeError'].includes(error.name)
    ? 'Không kết nối được Resend. Kiểm tra Internet rồi chạy lại.' : error.message);
  process.exitCode = 1;
});
