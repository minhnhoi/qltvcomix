import {Router} from 'express';
import mongoose from 'mongoose';
import {auth,verified} from './auth.js';
import {Book,Purchase,Transaction,Notification} from './models.js';
import {fail,id,key} from './helpers.js';
import {z} from 'zod';
import {ledger,demoFinancials} from './finance.js';
import {config} from './config.js';
import {payosConfigured} from './payos.js';

export const purchaseRouter=Router();
purchaseRouter.get('/users/purchases',auth,async(req,res)=>res.json({data:await Purchase.find({user:req.user._id}).populate('book').sort({createdAt:-1}).lean()}));
purchaseRouter.post('/purchases',auth,verified,async(req,res)=>{
 if(config.DEMO_PAYMENTS!=='true'&&!payosConfigured())fail(503,'PAYMENTS_UNAVAILABLE','Chức năng mua đang chờ cấu hình thanh toán.');
 const input=z.object({book:id,key}).strict().parse(req.body);const operationKey=`purchase:${req.user._id}:${input.key}`;
 const existing=await Purchase.findOne({user:req.user._id,book:input.book});
 if(existing){res.json({data:existing});return;}
 let purchase;
 try{purchase=await mongoose.connection.transaction(async session=>{
  const previous=await Purchase.findOne({key:operationKey}).session(session);if(previous){if(String(previous.user)!==String(req.user._id)||String(previous.book)!==input.book)fail(409,'KEY_REUSED','Mã giao dịch đã được sử dụng.');return previous;}
  const book=await Book.findOne({_id:input.book,hidden:false,deletedAt:null,access:'rentable','license.verified':true}).session(session);if(!book)fail(404,'UNAVAILABLE','Sách hiện chưa mở mua.');
  await ledger(req.user._id,-book.price,'purchase',operationKey,String(book._id),`Mua quyền đọc: ${book.title}`,session);
  const [created]=await Purchase.create([{user:req.user._id,book:book._id,price:book.price,key:operationKey,demo:demoFinancials()}],{session});
  await Notification.create([{user:req.user._id,title:'Sách đã ở trong thư viện của bạn',message:`Đã mở quyền đọc ${book.title}.` }],{session});return created;
 });}catch(error){if((error as {code?:number}).code!==11000)throw error;purchase=await Purchase.findOne({user:req.user._id,book:input.book});if(!purchase)throw error;}
 res.status(201).json({data:purchase});
});
