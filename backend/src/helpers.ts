import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { type ErrorRequestHandler } from 'express';
export class AppError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
export function fail(status: number, code: string, message: string): never { throw new AppError(status,code,message); }
export const id = z.string().regex(/^[a-f\d]{24}$/i);
export const key = z.string().min(8).max(100).regex(/^[\w:.\-]+$/);
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const token = () => randomBytes(32).toString('hex');
export function normalizeEmail(value: string) { let [local,domain] = value.trim().normalize('NFKC').toLowerCase().split('@'); if (domain === 'googlemail.com') domain = 'gmail.com'; if (['gmail.com','outlook.com','hotmail.com','live.com','icloud.com','me.com','mac.com','proton.me','protonmail.com','fastmail.com'].includes(domain)) local = local.split('+')[0]; if (domain === 'gmail.com') local = local.replace(/\./g,''); return `${local}@${domain}`; }
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email()).refine(value=>!value.split('@')[0].includes('+')||['gmail.com','googlemail.com','outlook.com','hotmail.com','live.com','icloud.com','me.com','mac.com','proton.me','protonmail.com','fastmail.com'].includes(value.split('@')[1]),'Vui lòng sử dụng địa chỉ email gốc không có +tag.').transform(normalizeEmail).pipe(z.email());
// Registration policy is deliberately stricter than sign-in for existing accounts.
export const registrationEmail = z.string().trim().toLowerCase().max(254).pipe(z.email())
 .refine(value=>!/[.+]/.test(value.split('@')[0]),'Đăng ký bằng email gốc: phần trước @ không được có dấu chấm (.) hoặc dấu cộng (+).')
 .refine(value=>!['gmail.com','googlemail.com','outlook.com','hotmail.com','yahoo.com','icloud.com'].some(provider=>value.split('@')[1]!==provider&&value.split('@')[1].endsWith(provider)),'Tên miền email không hợp lệ. Kiểm tra chính xác phần sau @.')
 .transform(normalizeEmail);
export const password = z.string().min(12,'Cần ít nhất 12 ký tự.').max(72).refine(value => Buffer.byteLength(value) <= 72 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^a-zA-Z\d]/.test(value),'Cần chữ hoa, chữ thường, số, ký tự đặc biệt; tối đa 72 byte.');
export const paging = z.object({ page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(48).default(18) });
export const errors: ErrorRequestHandler = (error,req,res,_next) => {
  if (error instanceof AppError) { if ('delivery' in error) req.log?.warn({code:error.code,delivery:error.delivery},'Email delivery failed'); res.status(error.status).json({ error: { code: error.code, message: error.message } }); return; }
  if (error instanceof z.ZodError) { res.status(400).json({ error: { code: 'VALIDATION', message: error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join(' · ') } }); return; }
  if (error.code === 11000) { res.status(409).json({ error: { code: 'DUPLICATE', message: 'Dữ liệu hoặc email đã tồn tại. Vui lòng tải lại.' } }); return; }
  if (['ValidationError','CastError','StrictModeError'].includes(error.name) || error.type === 'entity.parse.failed') { res.status(400).json({ error: { code: 'INVALID_DATA', message: 'Dữ liệu không hợp lệ.' } }); return; }
  if (error.type === 'entity.too.large') { res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Dữ liệu vượt giới hạn.' } }); return; }
  req.log?.error({ err: error }); res.status(500).json({ error: { code: 'INTERNAL', message: 'Máy chủ gặp lỗi. Vui lòng thử lại.' } });
};
