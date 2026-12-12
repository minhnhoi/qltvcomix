import mongoose, { type ClientSession } from 'mongoose';
import { Wallet, Transaction, PaymentOrder, Rental, Refund, Book, Notification } from './models.js';
import { fail } from './helpers.js';
import { config } from './config.js';
import { payosConfigured } from './payos.js';
export const demoFinancials = () => config.DEMO_PAYMENTS === 'true' && !payosConfigured();
export function refundCalculation(price: number, refundRate: number, penaltyRate: number, expiresAt: Date, returnedAt: Date) {
  const base = Math.floor(price * Math.round(refundRate * 10000) / 10000);
  const lateDays = Math.max(0,Math.ceil((returnedAt.getTime() - expiresAt.getTime()) / 86400000));
  const penalty = Math.min(base,Math.floor(base * Math.round(penaltyRate * 10000) * lateDays / 10000));
  return { base,lateDays,penalty,damageFee:0,amount:Math.max(0,base-penalty) };
}
export async function ledger(user: string, amount: number, type: string, key: string, reference: string, description: string, session: ClientSession, demo = demoFinancials()) {
  if (!Number.isSafeInteger(amount)) fail(400,'INVALID_AMOUNT','Số tiền không hợp lệ.');
  const wallet = await Wallet.findOneAndUpdate({ user, balance: amount < 0 ? { $gte: -amount } : { $lte: Number.MAX_SAFE_INTEGER - amount } },{ $inc: { balance: amount } },{ new:true,session });
  if (!wallet) fail(409,'INSUFFICIENT_BALANCE','Số dư chưa đủ hoặc vượt giới hạn ví.');
  await Transaction.create([{ user,amount,type,key,reference,description,balanceAfter:wallet.balance,demo }],{ session });
}
export async function topup(user: string, amount: number, requestKey: string) {
  if (config.DEMO_PAYMENTS !== 'true') fail(503,'PAYMENT_UNAVAILABLE','Nạp ví demo đang tắt. Chưa có cổng thanh toán tiền thật.');
  const operationKey = `topup:${user}:${requestKey}`;
  try { return await mongoose.connection.transaction(async session => {
    const previous = await PaymentOrder.findOne({ key:operationKey }).session(session);
    if (previous) { if (previous.amount !== amount) fail(409,'KEY_REUSED','Mã yêu cầu đã dùng với số tiền khác.'); return previous; }
    const [order] = await PaymentOrder.create([{ user,amount,key:operationKey }],{ session });
    await ledger(user,amount,'topup',operationKey,String(order._id),'Nạp ví — DEMO WORKFLOW',session);
    await Notification.create([{ user,title:'Nạp ví demo hoàn tất',message:`Đã cộng ${amount.toLocaleString('vi-VN')}đ vào ví demo. Không có tiền thật được thu.` }],{ session });
    return order;
  }); } catch (error) { const previous = await PaymentOrder.findOne({ key:operationKey,amount }); if (previous) return previous; throw error; }
}
export async function rent(user: string, bookId: string, requestKey: string) {
  const operationKey = `rent:${user}:${requestKey}`;
  try { return await mongoose.connection.transaction(async session => {
    const previous = await Rental.findOne({ key:operationKey }).session(session);
    if (previous) { if (String(previous.book) !== bookId) fail(409,'KEY_REUSED','Mã yêu cầu đã dùng với truyện khác.'); return previous; }
    const book = await Book.findOne({ _id:bookId,hidden:false,deletedAt:null,access:'rentable','license.verified':true }).session(session);
    if (!book || !await ChapterExists(bookId,session)) fail(404,'UNAVAILABLE','Truyện chưa sẵn sàng để thuê.');
    if (await Rental.exists({ user,book:bookId,status:'active' }).session(session)) fail(409,'ALREADY_RENTED','Bạn đang có đơn thuê truyện này. Hãy trả trước khi thuê lại.');
    const rentalId=new mongoose.Types.ObjectId();
    await ledger(user,-book.price,'rental',operationKey,String(rentalId),`Thuê ${book.title}`,session);
    // Start only after the debit succeeds. A failed transaction persists neither
    // this clock nor its ledger entry; idempotent retries return the committed one.
    const startedAt=new Date();
    const [rental] = await Rental.create([{ _id:rentalId,user,book:bookId,key:operationKey,price:book.price,refundRate:book.refundRate,penaltyRate:book.penaltyRate,refundBase:refundCalculation(book.price,book.refundRate,0,startedAt,startedAt).base,startedAt,createdAt:startedAt,expiresAt:new Date(startedAt.getTime()+book.days*86400000) }],{ session });
    await Book.updateOne({ _id:bookId },{ $inc:{ rentals:1 } },{ session });
    return rental;
  }); } catch (error) { const previous = await Rental.findOne({ key:operationKey,book:bookId }); if (previous) return previous; throw error; }
}
import { Chapter } from './models.js';
async function ChapterExists(bookId: string,session: ClientSession) { return Chapter.exists({ book:bookId,pageCount:{ $gt:0 } }).session(session); }
export async function returnBook(user: string,rentalId: string) {
  return mongoose.connection.transaction(async session => {
    const rental = await Rental.findOne({ _id:rentalId,user }).session(session);
    if (!rental) fail(404,'NOT_FOUND','Không tìm thấy đơn thuê.');
    if (rental.status === 'returned') return Refund.findOne({ rental:rentalId }).session(session);
    const now = new Date();
    const calculation = refundCalculation(rental.price,rental.refundRate,rental.penaltyRate,rental.expiresAt,now);
    const [refund] = await Refund.create([{ user,rental:rentalId,...calculation,demo:demoFinancials() }],{ session });
    await ledger(user,calculation.amount,'refund',`return:${rentalId}`,String(refund._id),'Trả quyền truy cập',session);
    rental.status='returned'; rental.returnedAt=now; rental.refund=calculation.amount; await rental.save({ session });
    await Notification.create([{ user,title:'Đã trả quyền truy cập',message:`Hoàn ${calculation.amount.toLocaleString('vi-VN')}đ vào ví. Trễ ${calculation.lateDays} ngày. Quyền đọc đã kết thúc.` }],{ session });
    return refund;
  });
}
