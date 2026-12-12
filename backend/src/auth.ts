import { Router, type RequestHandler, type Response } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { randomInt, createHmac, timingSafeEqual } from 'node:crypto';
import { sendOtp, sendAccountLink } from './mail.js';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { User,Wallet,Session,Audit,Registration } from './models.js';
import { config } from './config.js';
import { fail,email,registrationEmail,password,hash,token,AppError } from './helpers.js';
import { requestPasswordReset,confirmPasswordReset,resendPasswordReset } from './password-otp.js';
declare global { namespace Express { interface Request { user?: any; sessionId?: string } } }
const cookie = { httpOnly:true,secure:config.NODE_ENV==='production',sameSite:'strict' as const,path:'/api/auth',maxAge:30*86400000 };
export async function profile(user: any) { const wallet=await Wallet.findOne({ user:user._id }); return { _id:String(user._id),name:user.name,email:user.email,role:user.role,verified:user.verified,balance:wallet?.balance||0 }; }
function access(user: string,session: string) { return jwt.sign({ sid:session },config.JWT_SECRET,{ subject:user,issuer:'comix',audience:'web',expiresIn:'10m',algorithm:'HS256' }); }
function refreshResponse(secret:string){return config.SESSION_TRANSPORT==='body'?{refreshToken:secret}:{};}
function requestRefresh(req:{body?:any;cookies?:any}){return config.SESSION_TRANSPORT==='body'?req.body?.refreshToken:req.cookies?.comix_refresh;}
export async function loginSession(user: any,res: Response) { const secret=token(); const session=await Session.create({ user:user._id,hash:hash(secret),family:token(),expiresAt:new Date(Date.now()+30*86400000) }); if(config.SESSION_TRANSPORT==='cookie')res.cookie('comix_refresh',secret,cookie); return { user:await profile(user),accessToken:access(String(user._id),String(session._id)),...refreshResponse(secret) }; }
export const auth: RequestHandler=async(req,_res,next)=>{ try { let claims:jwt.JwtPayload; try { claims=jwt.verify((req.get('Authorization')||'').replace(/^Bearer /,''),config.JWT_SECRET,{ algorithms:['HS256'],issuer:'comix',audience:'web' }) as jwt.JwtPayload; } catch { return next(new AppError(401,'LOGIN_REQUIRED','Vui lòng đăng nhập.')); } const [user,session]=await Promise.all([User.findById(claims.sub),Session.findOne({ _id:claims.sid,user:claims.sub,revoked:null,expiresAt:{$gt:new Date()} })]); if(!user||!session) fail(401,'SESSION_EXPIRED','Phiên đăng nhập không còn hợp lệ.'); if(user.locked) fail(403,'LOCKED','Tài khoản đã bị khóa.'); req.user=user; req.sessionId=String(session._id); next(); } catch(error){next(error);} };
export const optionalAuth:RequestHandler=(req,res,next)=>req.get('Authorization')?auth(req,res,next):next();
export const verified:RequestHandler=(req,_res,next)=>req.user?.verified?next():next(new AppError(403,'VERIFY_REQUIRED','Vui lòng xác minh email trước khi giao dịch.'));
export const adminOnly:RequestHandler=(req,_res,next)=>req.user?.role==='admin'?next():next(new AppError(403,'FORBIDDEN','Bạn không có quyền quản trị.'));
async function mail(userEmail:string,secret:string,kind:'verify-email'|'reset-password') { await sendAccountLink(userEmail,secret,kind); }
export const authRouter=Router();
const registrationInput=z.object({name:z.string().trim().min(2).max(80),email:registrationEmail,password}).strict();
const otpHash=(registrationId:string,code:string)=>createHmac('sha256',config.JWT_SECRET).update(`${registrationId}:${code}`).digest('hex');
function sameHash(a:string,b:string){return a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));}
const registrationLimiter=rateLimit({windowMs:3600000,limit:30,standardHeaders:'draft-8',legacyHeaders:false,message:{error:{code:'REGISTRATION_LIMIT',message:'Quá nhiều yêu cầu đăng ký. Vui lòng thử lại sau.'}}});
authRouter.post('/register',registrationLimiter,async(req,res)=>{
 const input=registrationInput.parse(req.body);
 if(await User.exists({email:input.email}))fail(409,'EMAIL_EXISTS','Email này đã có tài khoản. Hãy đăng nhập hoặc khôi phục mật khẩu.');
 const now=new Date(),existing=await Registration.findOne({email:input.email});
 if(existing?.sentAt&&now.getTime()-existing.sentAt.getTime()<60000)fail(429,'OTP_COOLDOWN','Vui lòng chờ 60 giây trước khi yêu cầu mã mới.');
 const registrationId=token(),code=String(randomInt(0,1000000)).padStart(6,'0');
 const passwordHash=await bcrypt.hash(input.password,12);
 const pending=await Registration.findOneAndUpdate({email:input.email,$or:[{sentAt:{$lte:new Date(Date.now()-60000)}},{sentAt:{$exists:false}}]},{$set:{name:input.name,passwordHash,challengeHash:hash(registrationId),otpHash:otpHash(registrationId,code),expiresAt:new Date(Date.now()+600000),sentAt:now,attempts:0}},{new:true,upsert:!existing,runValidators:true});
 if(!pending)fail(429,'OTP_COOLDOWN','Vui lòng chờ trước khi yêu cầu mã mới.');
 try {await sendOtp(input.email,code,`register/${pending._id}/${pending.sentAt.getTime()}`);}
 catch(error){await Registration.deleteOne({_id:pending._id,challengeHash:hash(registrationId)});throw error;}
 res.status(202).json({data:{registrationId,email:input.email,expiresIn:600,resendAfter:60,message:'Mã xác minh đã được gửi. Nhập 6 chữ số để hoàn tất đăng ký.'}});
});
authRouter.post('/register/resend',registrationLimiter,async(req,res)=>{
 const {registrationId}=z.object({registrationId:z.string().length(64)}).strict().parse(req.body);
 const pending=await Registration.findOneAndUpdate({challengeHash:hash(registrationId),expiresAt:{$gt:new Date()},sentAt:{$lte:new Date(Date.now()-60000)},attempts:{$lt:5}},{$set:{sentAt:new Date()}},{new:true});
 if(!pending)fail(429,'OTP_UNAVAILABLE','Chưa thể gửi lại mã. Chờ 60 giây hoặc đăng ký lại khi phiên hết hạn.');
 const code=String(randomInt(0,1000000)).padStart(6,'0');
 await Registration.updateOne({_id:pending._id,challengeHash:hash(registrationId)},{$set:{otpHash:otpHash(registrationId,code),expiresAt:new Date(Date.now()+600000)}});
 await sendOtp(pending.email,code,`register/${pending._id}/${pending.sentAt.getTime()}`);
 res.json({data:{expiresIn:600,resendAfter:60,message:'Đã gửi mã xác minh mới.'}});
});
authRouter.post('/register/verify',async(req,res)=>{
 const input=z.object({registrationId:z.string().length(64),code:z.string().regex(/^\d{6}$/)}).strict().parse(req.body);
 const pending=await Registration.findOneAndUpdate({challengeHash:hash(input.registrationId),expiresAt:{$gt:new Date()},attempts:{$lt:5}},{$inc:{attempts:1}},{new:true}).select('+otpHash +passwordHash');
 if(!pending)fail(400,'OTP_EXPIRED','Mã đã hết hạn hoặc vượt quá số lần thử. Vui lòng đăng ký lại.');
 if(!sameHash(pending.otpHash,otpHash(input.registrationId,input.code)))fail(400,'OTP_INVALID',`Mã xác minh chưa đúng. Còn ${5-pending.attempts} lần thử.`);
 const user=await mongoose.connection.transaction(async session=>{
  const consumed=await Registration.deleteOne({_id:pending._id,challengeHash:hash(input.registrationId),otpHash:pending.otpHash,expiresAt:{$gt:new Date()}},{session});
  if(!consumed.deletedCount)fail(400,'OTP_USED','Mã đã được sử dụng hoặc thay thế.');
  const [created]=await User.create([{name:pending.name,email:pending.email,passwordHash:pending.passwordHash,verified:true}],{session});
  await Wallet.create([{user:created._id}],{session});await Audit.create([{actor:created._id,action:'auth.register_verified'}],{session});return created;
 });
 res.status(201).json({data:await loginSession(user,res)});
});
const dummyHash=bcrypt.hashSync('Dummy-password-!93847',12);
authRouter.post('/login',async(req,res)=>{const input=z.object({email,password:z.string().min(1).max(256)}).strict().parse(req.body);const user=await User.findOne({email:input.email}).select('+passwordHash');const valid=await bcrypt.compare(input.password,user?.passwordHash||dummyHash);if(user?.lockedUntil>new Date())fail(429,'LOGIN_THROTTLED','Đăng nhập tạm khóa 15 phút do quá nhiều lần sai.');if(!user||!valid){if(user){const failed=await User.findByIdAndUpdate(user._id,{$inc:{failedLogins:1}},{new:true});if(failed.failedLogins>=5)await User.updateOne({_id:user._id},{$set:{lockedUntil:new Date(Date.now()+900000)}});await Audit.create({actor:user._id,action:'auth.login_failed'});}fail(401,'INVALID_LOGIN','Email hoặc mật khẩu chưa chính xác.');}if(user.locked)fail(403,'LOCKED','Tài khoản đã bị khóa.');await User.updateOne({_id:user._id},{$set:{failedLogins:0,lastActive:new Date()},$unset:{lockedUntil:1}});res.json({data:await loginSession(user,res)});});
authRouter.post('/refresh',async(req,res)=>{const secret=requestRefresh(req);if(typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret))fail(401,'NO_SESSION','Vui lòng đăng nhập.');const old=await Session.findOne({hash:hash(secret)});if(!old||old.revoked||old.expiresAt<=new Date())fail(401,'EXPIRED','Phiên đã hết hạn.');if(old.used){await Session.updateMany({family:old.family},{$set:{revoked:new Date()}});res.clearCookie('comix_refresh',cookie);fail(401,'REUSE','Phát hiện dùng lại refresh token. Hãy đăng nhập lại.');}const user=await User.findOne({_id:old.user,locked:false});if(!user)fail(401,'NO_USER','Tài khoản không khả dụng.');const fresh=token();let sessionId='';await mongoose.connection.transaction(async session=>{const consumed=await Session.updateOne({_id:old._id,used:null,revoked:null},{$set:{used:new Date()}},{session});if(!consumed.modifiedCount)fail(401,'REUSED','Phiên đã được thay thế.');const [created]=await Session.create([{user:user._id,hash:hash(fresh),family:old.family,expiresAt:old.expiresAt}],{session});sessionId=String(created._id);});if(config.SESSION_TRANSPORT==='cookie')res.cookie('comix_refresh',fresh,{...cookie,maxAge:old.expiresAt.getTime()-Date.now()});res.json({data:{user:await profile(user),accessToken:access(String(user._id),sessionId),...refreshResponse(fresh)}});});
authRouter.post('/logout',async(req,res)=>{const secret=requestRefresh(req);const old=typeof secret==='string'&&/^[a-f0-9]{64}$/.test(secret)?await Session.findOne({hash:hash(secret)}):null;if(old)await Session.updateMany({family:old.family},{$set:{revoked:new Date()}});res.clearCookie('comix_refresh',cookie);res.json({data:{ok:true}});});
authRouter.post('/verify-email',async(req,res)=>{const input=z.object({token:z.string().length(64)}).strict().parse(req.body);const user=await User.findOneAndUpdate({verifyHash:hash(input.token),verifyExpires:{$gt:new Date()}},{$set:{verified:true},$unset:{verifyHash:1,verifyExpires:1}},{new:true});if(!user)fail(400,'INVALID_TOKEN','Liên kết đã dùng hoặc hết hạn.');res.json({data:{user:await profile(user)}});});
authRouter.post('/resend-verification',auth,async(req,res)=>{if(req.user.verified){res.json({data:{message:'Email đã xác minh.'}});return;}const secret=token();await User.updateOne({_id:req.user._id},{$set:{verifyHash:hash(secret),verifyExpires:new Date(Date.now()+1800000)}});res.json({data:{devLink:await mail(req.user.email,secret,'verify-email'),message:'Đã gửi hướng dẫn xác minh.'}});});
authRouter.post('/forgot-password',requestPasswordReset);
authRouter.post('/reset-password',confirmPasswordReset);
authRouter.post('/password-otp/resend',resendPasswordReset);
