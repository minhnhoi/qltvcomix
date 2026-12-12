import { contentRoot } from './paths.js';
import { Router,type Response } from 'express';
import jwt from 'jsonwebtoken';
import path from 'node:path';
import { z } from 'zod';
import { auth,optionalAuth } from './auth.js';
import { Book,Chapter,Rental,Purchase,Progress,Session,User } from './models.js';
import { config } from './config.js';
import { fail,id } from './helpers.js';
import { readFile } from 'node:fs/promises';
import {rentalTiming} from './rental-time.js';

export async function entitlement(bookId:string,userId?:string) {
 const book=await Book.findOne({_id:bookId,deletedAt:null,hidden:false,'license.verified':true});
 if(!book||book.access==='external')fail(404,'UNAVAILABLE','Nội dung chỉ có tại nguồn được cấp phép.');
 if(book.access==='free')return book;
 if(!userId||(!await Purchase.exists({user:userId,book:bookId})&&!await Rental.exists({user:userId,book:bookId,status:'active',expiresAt:{$gt:new Date()}})))fail(403,'RENTAL_REQUIRED','Bạn cần quyền mua hoặc đơn thuê còn hạn để đọc sách này.');
 return book;
}
async function sendPage(res:Response,chapter:any,page:number){
 const file=chapter?.pages[page-1];if(!file)fail(404,'NOT_FOUND','Không tìm thấy trang.');
 const target=path.resolve(contentRoot,file);
 if(!target.startsWith(contentRoot+path.sep))fail(403,'INVALID_PATH','Tệp không hợp lệ.');
 res.set('Cache-Control','private, no-store');
 try {
  if(chapter.kind==='text')res.json({data:{text:await readFile(target,'utf8'),page}});
  else {await readFile(target);res.sendFile(target,{dotfiles:'allow'});}
 }catch(error:any){if(error.code==='ENOENT')fail(404,'CONTENT_MISSING','Trang sách chưa có trên máy chủ. Vui lòng liên hệ hỗ trợ.');throw error;}
}
export const readerRouter=Router();
readerRouter.get('/preview/:bookId',async(req,res)=>{
 const book=await Book.findOne({_id:id.parse(req.params.bookId),hidden:false,deletedAt:null,'license.verified':true});
 if(!book||book.access==='external')fail(404,'UNAVAILABLE','Sách này chưa có nội dung đọc thử.');
 const chapters=await Chapter.find({book:book._id}).sort({number:1}).lean<any[]>();
 const first=chapters[0];if(!first)fail(404,'NOT_FOUND','Nội dung đang được chuẩn bị.');
 const limit=Math.min(book.previewPages??5,first.pageCount,5);
 if(!limit)fail(404,'PREVIEW_UNAVAILABLE','Sách này chưa mở phần đọc thử.');
 // Public samples never need an expiring ticket or a login.
 res.json({data:{book,chapter:first,chapters:[first],preview:true,rental:null,totalPages:chapters.reduce((sum,item)=>sum+item.pageCount,0),pages:Array.from({length:limit},(_,index)=>({page:index+1,url:`/api/preview-page/${book._id}/${index+1}`}))}});
});
readerRouter.get('/preview-page/:bookId/:page',async(req,res)=>{
 const book=await Book.findOne({_id:id.parse(req.params.bookId),hidden:false,deletedAt:null,'license.verified':true,access:{$ne:'external'}});
 if(!book)fail(404,'PREVIEW_UNAVAILABLE','Sách không còn khả dụng.');
 const page=z.coerce.number().int().min(1).max(20000).parse(req.params.page);
 const chapter=await Chapter.findOne({book:book._id}).sort({number:1}).select('+pages');
 if(page>Math.min(5,book.previewPages??5,chapter?.pageCount??0))fail(403,'PREVIEW_LIMIT','Bạn đã đọc hết phần xem thử. Hãy mở quyền đọc để tiếp tục.');
 await sendPage(res,chapter,page);
});
readerRouter.get('/reader/:bookId/:chapterId',optionalAuth,async(req,res)=>{
 const book=await entitlement(id.parse(req.params.bookId),req.user?String(req.user._id):undefined);
 const chapter=await Chapter.findOne({_id:id.parse(req.params.chapterId),book:book._id});
 if(!chapter)fail(404,'NOT_FOUND','Không tìm thấy chương.');
 const ticket=book.access==='free'?null:jwt.sign({book:String(book._id),chapter:String(chapter._id),user:String(req.user._id),sid:req.sessionId},config.JWT_SECRET,{expiresIn:'15m',issuer:'comix',audience:'media',algorithm:'HS256'});
 const timed=book.access!=='free'&&!!req.user;
 const [chapters,progress,owned,activeRental]=await Promise.all([
  Chapter.find({book:book._id}).sort({number:1}).lean(),
  req.user?Progress.findOne({user:req.user._id,book:book._id}).lean():null,
  timed?Purchase.exists({user:req.user._id,book:book._id}):false,
  timed?Rental.findOne({user:req.user._id,book:book._id,status:'active',expiresAt:{$gt:new Date()}}).select('_id status startedAt createdAt expiresAt').lean<{_id:import('mongoose').Types.ObjectId;status:'active';startedAt?:Date;createdAt:Date;expiresAt:Date}>():null
 ]);
 if(timed&&!owned&&!activeRental)fail(403,'RENTAL_REQUIRED','Quyền thuê đã hết hạn. Vui lòng trở lại trang sách.');
 // Purchased/free reading must never be interrupted by a previous rental clock.
 const rental=!owned&&activeRental?{...rentalTiming(activeRental),_id:String(activeRental._id)}:null;
 res.json({data:{book,chapter,chapters,progress,rental,pages:Array.from({length:chapter.pageCount},(_,index)=>({page:index+1,url:`/api/reader-page/${chapter._id}/${index+1}${ticket?`?ticket=${ticket}`:''}`}))}});
});
readerRouter.get('/reader-page/:chapterId/:page',async(req,res)=>{
 const chapter=await Chapter.findById(id.parse(req.params.chapterId)).select('+pages');
 if(!chapter)fail(404,'NOT_FOUND','Không tìm thấy chương.');
 const book=await Book.findOne({_id:chapter.book,hidden:false,deletedAt:null,'license.verified':true});
 if(!book||book.access==='external')fail(404,'UNAVAILABLE','Sách không còn khả dụng.');
 if(book.access!=='free'){
  const input=z.object({ticket:z.string().max(3000)}).parse(req.query);
  let claims:jwt.JwtPayload;
  try{claims=jwt.verify(input.ticket,config.JWT_SECRET,{algorithms:['HS256'],issuer:'comix',audience:'media'}) as jwt.JwtPayload;}catch{fail(401,'TICKET_EXPIRED','Đang cần gia hạn phiên đọc.');}
  if(claims!.chapter!==String(chapter._id)||claims!.book!==String(book._id)||!claims!.user||!claims!.sid)fail(403,'INVALID_TICKET','Vé đọc không hợp lệ.');
  const [session,user]=await Promise.all([Session.exists({_id:claims!.sid,user:claims!.user,revoked:null,expiresAt:{$gt:new Date()}}),User.exists({_id:claims!.user,locked:false})]);
  if(!session||!user)fail(401,'SESSION_EXPIRED','Phiên đã kết thúc. Vui lòng đăng nhập lại.');
  await entitlement(String(book._id),claims!.user);
 }
 await sendPage(res,chapter,z.coerce.number().int().min(1).max(20000).parse(req.params.page));
});
readerRouter.put('/reader/progress',auth,async(req,res)=>{
 const input=z.object({book:id,chapter:id,page:z.number().int().min(1),mode:z.enum(['vertical','paged'])}).strict().parse(req.body);
 await entitlement(input.book,String(req.user._id));
 const chapter=await Chapter.findOne({_id:input.chapter,book:input.book});
 if(!chapter||input.page>chapter.pageCount)fail(400,'INVALID_PAGE','Vị trí đọc không hợp lệ.');
 const progress=await Progress.findOneAndUpdate({user:req.user._id,book:input.book},{$set:{...input,user:req.user._id}},{upsert:true,new:true,runValidators:true});
 res.json({data:progress});
});
