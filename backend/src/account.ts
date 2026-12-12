import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { auth,verified,profile } from './auth.js';
import { User,Wallet,Transaction,Purchase,PaymentOrder,Rental,Progress,Favorite,Notification,Dispute,Session,Audit } from './models.js';
import { id,key,password,paging,fail } from './helpers.js';
import { rent,returnBook,refundCalculation } from './finance.js';
import { createTopup, getPayment, publicPayment, paymentSettings } from './payments.js';
import { rateLimit } from 'express-rate-limit';
import { requestPasswordChange,confirmPasswordChange,resendPasswordChange } from './password-otp.js';
import {rentalTiming} from './rental-time.js';
export const accountRouter=Router();
accountRouter.use(auth);
accountRouter.get('/users/me',async(req,res)=>res.json({data:await profile(req.user)}));
accountRouter.patch('/users/me',async(req,res)=>{const input=z.object({name:z.string().trim().min(2).max(80)}).strict().parse(req.body);await User.updateOne({_id:req.user._id},{$set:input});res.json({data:await profile(await User.findById(req.user._id))});});
const passwordLimiter=rateLimit({windowMs:900000,limit:15,standardHeaders:'draft-8',legacyHeaders:false,message:{error:{code:'PASSWORD_LIMIT',message:'Quá nhiều yêu cầu đổi mật khẩu. Vui lòng thử lại sau 15 phút.'}}});
accountRouter.post('/users/change-password/otp',passwordLimiter,requestPasswordChange);
accountRouter.patch('/users/change-password',passwordLimiter,confirmPasswordChange);
accountRouter.post('/users/change-password/resend',passwordLimiter,resendPasswordChange);
accountRouter.get('/users/library',async(req,res)=>{
 const input=paging.extend({rentalStatus:z.enum(['active','returned']).optional(),view:z.enum(['rentals','favorites','history','purchased']).optional()}).parse(req.query);
 const user=req.user._id,offset=(input.page-1)*input.limit;
 const rentalFilter={user,...(input.rentalStatus?{status:input.rentalStatus}:{})};
 const [rentals,favorites,progress,purchases,rentalCounts,favoriteCount,historyCount,purchasedCount]=await Promise.all([
  Rental.find(rentalFilter).populate('book').sort({createdAt:-1,_id:-1}).skip(offset).limit(input.limit).lean(),
  Favorite.find({user}).populate('book').sort({createdAt:-1,_id:-1}).skip(input.view==='favorites'?offset:0).limit(input.limit).lean(),
  Progress.find({user}).populate('book').populate('chapter','title number').sort({updatedAt:-1,_id:-1}).skip(input.view==='history'?offset:0).limit(input.limit).lean(),
  input.view==='purchased'?Purchase.find({user}).populate('book').sort({createdAt:-1,_id:-1}).skip(offset).limit(input.limit).lean():Purchase.find({user}).populate('book').sort({createdAt:-1,_id:-1}).lean(),
  Rental.aggregate([{$match:{user}},{$group:{_id:'$status',total:{$sum:1}}}]),Favorite.countDocuments({user}),Progress.countDocuments({user}),Purchase.countDocuments({user})
 ]);
 const active=rentalCounts.find(item=>item._id==='active')?.total||0,returned=rentalCounts.find(item=>item._id==='returned')?.total||0;
 const counts={active,returned,favorites:favoriteCount,history:historyCount,purchased:purchasedCount};
 const total=input.view==='favorites'?favoriteCount:input.view==='history'?historyCount:input.view==='purchased'?purchasedCount:input.rentalStatus==='active'?active:input.rentalStatus==='returned'?returned:active+returned;
 res.json({data:{purchases:purchases.filter((item:any)=>item.book),rentals:rentals.map(rentalTiming),favorites:favorites.map((item:any)=>item.book).filter(Boolean),progress:progress.filter((item:any)=>item.book&&item.chapter),counts,page:input.page,pages:Math.max(1,Math.ceil(total/input.limit)),total}});
});
accountRouter.get('/wallet',async(req,res)=>{const [wallet,transactions,orders]=await Promise.all([Wallet.findOne({user:req.user._id}).lean<any>(),Transaction.find({user:req.user._id}).sort({createdAt:-1}).limit(30).lean(),PaymentOrder.find({user:req.user._id}).sort({createdAt:-1}).limit(20).lean()]);res.json({data:{balance:wallet?.balance||0,transactions,orders:await Promise.all(orders.map(publicPayment)),payment:paymentSettings()}});});
accountRouter.get('/wallet/transactions',async(req,res)=>{const input=paging.parse(req.query);res.json({data:await Transaction.find({user:req.user._id}).sort({createdAt:-1}).skip((input.page-1)*input.limit).limit(input.limit).lean()});});
const paymentLimiter=rateLimit({windowMs:60000,limit:20,keyGenerator:req=>String(req.user._id),standardHeaders:'draft-8',legacyHeaders:false,message:{error:{code:'PAYMENT_LIMIT',message:'Bạn tạo quá nhiều yêu cầu thanh toán. Vui lòng thử lại sau một phút.'}}});
accountRouter.post('/wallet/topup',verified,paymentLimiter,async(req,res)=>{const input=z.object({amount:z.number().int().min(10000).max(5000000),key}).strict().parse(req.body);res.json({data:await publicPayment(await createTopup(String(req.user._id),input.amount,input.key))});});
accountRouter.get('/wallet/orders/:id',async(req,res)=>res.json({data:await publicPayment(await getPayment(String(req.user._id),id.parse(req.params.id)))}));
accountRouter.post('/wallet/orders/:id/cancel',verified,paymentLimiter,async(req,res)=>{z.object({}).strict().parse(req.body);res.json({data:await publicPayment(await getPayment(String(req.user._id),id.parse(req.params.id),true))});});
accountRouter.get('/rentals',async(req,res)=>{const input=paging.parse(req.query);const rentals=await Rental.find({user:req.user._id}).populate('book').sort({createdAt:-1}).skip((input.page-1)*input.limit).limit(input.limit).lean();res.json({data:rentals.map(rentalTiming)});});
accountRouter.post('/rentals',verified,async(req,res)=>{const input=z.object({book:id,key}).strict().parse(req.body);const rental=await rent(String(req.user._id),input.book,input.key);res.status(201).json({data:rentalTiming(rental.toObject())});});
accountRouter.get('/rentals/:id',async(req,res)=>{const rental=await Rental.findOne({_id:id.parse(req.params.id),user:req.user._id}).populate('book').lean<any>();if(!rental)fail(404,'NOT_FOUND','Không tìm thấy đơn thuê.');res.json({data:{...rentalTiming(rental),estimate:refundCalculation(rental.price,rental.refundRate,rental.penaltyRate,rental.expiresAt,new Date())}});});
accountRouter.post('/rentals/:id/return',verified,async(req,res)=>{z.object({}).strict().parse(req.body);res.json({data:await returnBook(String(req.user._id),id.parse(req.params.id))});});
accountRouter.post('/disputes',async(req,res)=>{const input=z.object({rental:id,reason:z.string().trim().min(10).max(3000),evidence:z.array(z.url().max(2000).refine(value=>value.startsWith('https://'))).max(10).default([])}).strict().parse(req.body);if(!await Rental.exists({_id:input.rental,user:req.user._id}))fail(404,'NOT_FOUND','Không tìm thấy đơn thuê.');res.status(201).json({data:await Dispute.create({...input,user:req.user._id,history:[{actor:String(req.user._id),note:'Mở tranh chấp truy cập kỹ thuật số',at:new Date()}]})});});
accountRouter.get('/disputes',async(req,res)=>res.json({data:await Dispute.find({user:req.user._id}).sort({createdAt:-1}).limit(50).lean()}));
accountRouter.get('/notifications',async(req,res)=>res.json({data:await Notification.find({user:req.user._id}).sort({createdAt:-1}).limit(50).lean()}));
accountRouter.patch('/notifications/read-all',async(req,res)=>{z.object({}).strict().parse(req.body);const result=await Notification.updateMany({user:req.user._id,read:false},{$set:{read:true}});res.json({data:{updated:result.modifiedCount}});});
accountRouter.patch('/notifications/:id',async(req,res)=>{const notice=await Notification.findOneAndUpdate({_id:id.parse(req.params.id),user:req.user._id},{$set:{read:true}},{new:true});if(!notice)fail(404,'NOT_FOUND','Thông báo không tồn tại.');res.json({data:notice});});
