import type { RequestHandler } from 'express';
import { randomInt,createHmac,timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { z } from 'zod';
import { PasswordChallenge,User,Session,Audit } from './models.js';
import { config } from './config.js';
import { email,password,hash,token,fail } from './helpers.js';
import { sendOtp } from './mail.js';

const challengeInput=z.object({challengeId:z.string().length(64),code:z.string().regex(/^\d{6}$/)}).strict();
const digest=(challengeId:string,code:string)=>createHmac('sha256',config.JWT_SECRET).update(`password:${challengeId}:${code}`).digest('hex');
const genericMessage='Nếu email có tài khoản, mã xác minh đã được gửi. Mã có hiệu lực 10 phút.';

async function issue(user:any,purpose:'change'|'reset',newPasswordHash?:string){
 const challengeId=token(),code=String(randomInt(0,1000000)).padStart(6,'0'),now=new Date();
 const previous=user?await PasswordChallenge.findOne({user:user._id,purpose}):null;
 if(previous&&now.getTime()-previous.sentAt.getTime()<60000)fail(429,'OTP_COOLDOWN','Vui lòng chờ 60 giây trước khi yêu cầu mã mới.');
 const values={purpose,challengeHash:hash(challengeId),otpHash:digest(challengeId,code),credentialHash:user?.passwordHash,passwordHash:newPasswordHash,sentAt:now,expiresAt:new Date(Date.now()+600000),attempts:0};
 let pending;
 try {
  pending=user?await PasswordChallenge.findOneAndUpdate({user:user._id,purpose,$or:[{sentAt:{$lte:new Date(Date.now()-60000)}},{sentAt:{$exists:false}}]},{$set:values},{new:true,upsert:!previous}):await PasswordChallenge.create(values);
 }catch(error:any){if(error.code===11000)fail(429,'OTP_COOLDOWN','Vui lòng chờ 60 giây trước khi yêu cầu mã mới.');throw error;}
 if(!pending)fail(429,'OTP_COOLDOWN','Vui lòng chờ 60 giây trước khi yêu cầu mã mới.');
 if(user)try{await sendOtp(user.email,code,`password/${purpose}/${pending._id}/${now.getTime()}`,purpose);}catch(error){await PasswordChallenge.deleteOne({_id:pending._id,challengeHash:hash(challengeId)});throw error;}
 return {challengeId,expiresIn:600,resendAfter:60,message:purpose==='reset'?genericMessage:'Đã gửi mã xác nhận đổi mật khẩu đến email của bạn.'};
}

export const requestPasswordChange:RequestHandler=async(req,res)=>{
 const input=z.object({currentPassword:z.string().min(1).max(256),password}).strict().parse(req.body);
 const user=await User.findById(req.user._id).select('+passwordHash');
 if(!await bcrypt.compare(input.currentPassword,user.passwordHash))fail(400,'WRONG_PASSWORD','Mật khẩu hiện tại chưa đúng.');
 if(await bcrypt.compare(input.password,user.passwordHash))fail(400,'SAME_PASSWORD','Hãy chọn mật khẩu mới khác mật khẩu hiện tại.');
 res.status(202).json({data:await issue(user,'change',await bcrypt.hash(input.password,12))});
};

async function consume(challengeId:string,code:string,purpose:'change'|'reset',userId?:string,newPassword?:string){
 const pending=await PasswordChallenge.findOneAndUpdate({challengeHash:hash(challengeId),purpose,...(userId?{user:userId}:{}),expiresAt:{$gt:new Date()},attempts:{$lt:5}},{$inc:{attempts:1}},{new:true}).select('+otpHash +passwordHash +credentialHash');
 if(!pending)fail(400,'OTP_EXPIRED','Mã đã hết hạn, đã dùng hoặc vượt quá 5 lần thử. Hãy yêu cầu mã mới.');
 const expected=digest(challengeId,code);
 if(!timingSafeEqual(Buffer.from(expected),Buffer.from(pending.otpHash))||!pending.user)fail(400,'OTP_INVALID',`Mã xác minh chưa đúng. Còn ${5-pending.attempts} lần thử.`);
 const passwordHash=purpose==='change'?pending.passwordHash:await bcrypt.hash(newPassword!,12);
 await mongoose.connection.transaction(async session=>{
  const consumed=await PasswordChallenge.deleteOne({_id:pending._id,otpHash:expected,challengeHash:hash(challengeId),expiresAt:{$gt:new Date()}},{session});
  if(!consumed.deletedCount)fail(400,'OTP_USED','Mã đã được sử dụng hoặc thay thế.');
  const updated=await User.updateOne({_id:pending.user,locked:false,passwordHash:pending.credentialHash},{$set:{passwordHash,failedLogins:0},$unset:{resetHash:1,resetExpires:1,lockedUntil:1}},{session});
  if(!updated.modifiedCount)fail(400,'OTP_EXPIRED','Thông tin tài khoản đã thay đổi. Hãy yêu cầu mã mới.');
  await PasswordChallenge.deleteMany({user:pending.user},{session});
  await Session.updateMany({user:pending.user},{$set:{revoked:new Date()}},{session});
  await Audit.create([{actor:pending.user,action:purpose==='change'?'auth.password_changed':'auth.password_reset'}],{session});
 });
}
export const confirmPasswordChange:RequestHandler=async(req,res)=>{const input=challengeInput.parse(req.body);await consume(input.challengeId,input.code,'change',String(req.user._id));res.json({data:{message:'Đã xác minh OTP và đổi mật khẩu. Hãy đăng nhập lại.'}});};
export const requestPasswordReset:RequestHandler=async(req,res)=>{const input=z.object({email}).strict().parse(req.body);const user=await User.findOne({email:input.email,locked:false}).select('+passwordHash');res.status(202).json({data:await issue(user,'reset')});};
export const confirmPasswordReset:RequestHandler=async(req,res)=>{const input=challengeInput.extend({password}).parse(req.body);await consume(input.challengeId,input.code,'reset',undefined,input.password);res.json({data:{message:'Đã đổi mật khẩu. Hãy đăng nhập lại.'}});};
async function resend(challengeId:string,purpose:'change'|'reset',userId?:string){
 const pending=await PasswordChallenge.findOne({challengeHash:hash(challengeId),purpose,...(userId?{user:userId}:{}),expiresAt:{$gt:new Date()},attempts:{$lt:5}}).select('+passwordHash +credentialHash');
 if(!pending)fail(400,'OTP_EXPIRED','Phiên xác minh đã hết hạn hoặc vượt quá 5 lần thử. Hãy bắt đầu lại.');
 const user=pending.user?await User.findOne({_id:pending.user,locked:false}).select('+passwordHash'):null;
 if(user&&user.passwordHash!==pending.credentialHash)fail(400,'OTP_EXPIRED','Thông tin tài khoản đã thay đổi. Hãy bắt đầu lại.');
 if(!user&&Date.now()-pending.sentAt.getTime()<60000)fail(429,'OTP_COOLDOWN','Vui lòng chờ 60 giây trước khi yêu cầu mã mới.');
 const result=await issue(user,purpose,pending.passwordHash);
 if(!user)await PasswordChallenge.deleteOne({_id:pending._id});
 return result;
}
export const resendPasswordReset:RequestHandler=async(req,res)=>{const {challengeId}=z.object({challengeId:z.string().length(64)}).strict().parse(req.body);res.json({data:await resend(challengeId,'reset')});};
export const resendPasswordChange:RequestHandler=async(req,res)=>{const {challengeId}=z.object({challengeId:z.string().length(64)}).strict().parse(req.body);res.json({data:await resend(challengeId,'change',String(req.user._id))});};
