import { z } from 'zod';
import { Router } from 'express';
import mongoose from 'mongoose';
import { Book,Chapter,Genre,Review,Favorite,Purchase,Rental } from './models.js';
import { auth,optionalAuth,verified } from './auth.js';
import { fail,id,paging } from './helpers.js';
import {coverMetadata} from './cover-metadata.js';
import {rentalTiming} from './rental-time.js';
export const catalogRouter=Router();
// Fixed character classes make unaccented Vietnamese queries work without accepting
// caller supplied regular expressions or adding unbounded wildcard repetitions.
const searchLetters:Record<string,string>={a:'aàáạảãâầấậẩẫăằắặẳẵ',e:'eèéẹẻẽêềếệểễ',i:'iìíịỉĩ',o:'oòóọỏõôồốộổỗơờớợởỡ',u:'uùúụủũưừứựửữ',y:'yỳýỵỷỹ',d:'dđ'};
function escapeSearch(value:string){return Array.from(value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').normalize('NFC')).map(character=>{const letters=searchLetters[character.toLowerCase()];return letters?`[${letters}]`:character.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}).join('');}
export const genres=['Manga','Manhwa','Manhua','Comic','Superhero','Fantasy','Action','Adventure','Romance','Drama','Horror','Mystery','Sci-Fi','Isekai','Slice of Life','Historical','Comedy','Psychological','Thriller'];
catalogRouter.get('/genres',async(_req,res)=>res.json({data:await Book.aggregate([{$match:{hidden:false,deletedAt:null}},{$unwind:'$genres'},{$group:{_id:'$genres',count:{$sum:1}}},{$project:{_id:0,name:'$_id',count:1}},{$sort:{count:-1,name:1}}])}));
catalogRouter.get('/books',async(req,res)=>{
 const input=paging.extend({search:z.string().trim().max(100).optional(),genre:z.string().max(50).optional(),language:z.enum(['vi','en']).optional(),access:z.enum(['free','rentable','external']).optional(),sort:z.enum(['newest','popular','rating','price','featured']).default('featured')}).parse(req.query);
 const filter:any={hidden:false,deletedAt:null};
 if(input.search){const term=escapeSearch(input.search);filter.$or=[{title:{$regex:term,$options:'i'}},{author:{$regex:term,$options:'i'}}];}
 if(input.genre)filter.genres=input.genre;if(input.access)filter.access=input.access;if(input.language)filter.language=input.language;
 const orders:Record<string,any>={newest:{createdAt:-1,_id:-1},popular:{rentals:-1,_id:1},rating:{rating:-1,reviews:-1,_id:1},price:{price:1,_id:1},featured:{featured:-1,sourceId:-1,title:1,_id:1}};
 const [items,total]=await Promise.all([Book.find(filter).sort(orders[input.sort]).skip((input.page-1)*input.limit).limit(input.limit).lean(),Book.countDocuments(filter)]);
 res.json({data:{items,total,page:input.page,pages:Math.max(1,Math.ceil(total/input.limit))}});
});
catalogRouter.get('/books/search',async(req,res)=>{const search=escapeSearch(z.string().max(100).parse(req.query.q));res.json({data:await Book.find({hidden:false,deletedAt:null,$or:[{title:{$regex:search,$options:'i'}},{author:{$regex:search,$options:'i'}}]}).limit(10).lean()});});
catalogRouter.get('/books/:id/chapters',async(req,res)=>{const book=await Book.findOne({_id:id.parse(req.params.id),hidden:false,deletedAt:null});if(!book)fail(404,'NOT_FOUND','Không tìm thấy truyện.');res.json({data:await Chapter.find({book:book._id}).select('-pages').sort({number:1}).lean()});});
catalogRouter.get('/books/:slug',optionalAuth,async(req,res)=>{
 const book=await Book.findOne({slug:z.string().max(220).parse(req.params.slug),hidden:false,deletedAt:null}).lean<any>();if(!book)fail(404,'NOT_FOUND','Không tìm thấy truyện.');
 const [chapters,reviews,favorite,owned,rental]=await Promise.all([
  Chapter.find({book:book._id}).select('-pages').sort({number:1}).lean(),
  Review.find({book:book._id}).populate('user','name').sort({createdAt:-1}).limit(30).lean(),
  req.user?Favorite.exists({user:req.user._id,book:book._id}):false,
  req.user?Purchase.exists({user:req.user._id,book:book._id}):false,
  req.user?Rental.findOne({user:req.user._id,book:book._id,status:'active'}).select('_id status startedAt createdAt expiresAt').lean<{_id:mongoose.Types.ObjectId;status:'active';startedAt?:Date;createdAt:Date;expiresAt:Date}>():null
 ]);
 res.json({data:{book:{...book,...coverMetadata(book.slug)},chapters,reviews:reviews.filter((review:any)=>review.user),favorite:!!favorite,readAccess:{owned:!!owned,rental:rental?{...rentalTiming(rental),_id:String(rental._id)}:null}}});
});
catalogRouter.post('/books/:id/favorite',auth,async(req,res)=>{const bookId=id.parse(req.params.id);if(!await Book.exists({_id:bookId,hidden:false,deletedAt:null}))fail(404,'NOT_FOUND','Không tìm thấy truyện.');const {saved}=z.object({saved:z.boolean()}).strict().parse(req.body);if(saved)await Favorite.updateOne({user:req.user._id,book:bookId},{$setOnInsert:{user:req.user._id,book:bookId}},{upsert:true});else await Favorite.deleteOne({user:req.user._id,book:bookId});res.json({data:{saved}});});
catalogRouter.post('/books/:id/reviews',auth,verified,async(req,res)=>{const bookId=id.parse(req.params.id);const input=z.object({rating:z.number().int().min(1).max(5),comment:z.string().trim().min(5).max(2000)}).strict().parse(req.body);if(!await Book.exists({_id:bookId,hidden:false,deletedAt:null}))fail(404,'NOT_FOUND','Không tìm thấy truyện.');await mongoose.connection.transaction(async session=>{await Review.updateOne({user:req.user._id,book:bookId},{$set:input},{upsert:true,session,runValidators:true});const stats=await Review.aggregate([{$match:{book:new mongoose.Types.ObjectId(bookId)}},{$group:{_id:null,rating:{$avg:'$rating'},reviews:{$sum:1}}}]).session(session);await Book.updateOne({_id:bookId},{$set:{rating:stats[0].rating,reviews:stats[0].reviews}},{session});});res.json({data:{ok:true}});});
