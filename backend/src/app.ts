import {purchaseRouter} from './purchases.js';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookies from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { pinoHttp as pino } from 'pino-http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import mongoose from 'mongoose';
import { config } from './config.js';
import { errors } from './helpers.js';
import { authRouter } from './auth.js';
import { catalogRouter } from './catalog.js';
import { accountRouter } from './account.js';
import { readerRouter } from './reader.js';
import { adminRouter } from './admin-routes.js';
import { frontendDist } from './paths.js';
import { paymentWebhookRouter } from './payments.js';
import { oauthRouter } from './oauth.js';
import { loginSession } from './auth.js';
export const app=express();
app.disable('x-powered-by');
if(config.TRUST_PROXY)app.set('trust proxy',config.TRUST_PROXY);
app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],imgSrc:["'self'",'data:','blob:','https:'],styleSrc:["'self'","'unsafe-inline'"],scriptSrc:["'self'"],fontSrc:["'self'"],connectSrc:["'self'"],objectSrc:["'none'"],frameAncestors:["'none'"],upgradeInsecureRequests:config.NODE_ENV==='production'?[]:null}}}));
app.use(cors({origin:config.CLIENT_ORIGIN,credentials:true,allowedHeaders:['Content-Type','Authorization','X-Requested-With'],exposedHeaders:['X-Server-Time'],methods:['GET','POST','PATCH','PUT','DELETE','OPTIONS']}));
app.use(pino({autoLogging:config.NODE_ENV!=='test',redact:['req.headers.authorization','req.headers.cookie','res.headers.set-cookie','req.query.ticket'],serializers:{req(req){return {method:req.method,url:String(req.url).split('?')[0]};}}}));
app.use(cookies());app.use(express.json({limit:'2mb'}));
// Server-to-server callbacks use PayOS signature verification instead of browser CSRF headers.
app.use('/api/payments', rateLimit({windowMs:60000,limit:300,standardHeaders:'draft-8',legacyHeaders:false}), paymentWebhookRouter);
app.use('/api',(req,res,next)=>{
 // Stamp at transmission, after database/transaction work has completed. The
 // browser anchors this epoch to performance.now(), independent of its wall clock.
 const original=res.writeHead;
 res.writeHead=function(this:typeof res,...args:any[]){this.setHeader('X-Server-Time',String(Date.now()));return Reflect.apply(original,this,args);} as typeof original;
 res.set('Cache-Control','no-store');if(!['GET','HEAD','OPTIONS'].includes(req.method)){if(req.get('X-Requested-With')!=='COMIX'||(req.get('Origin')&&req.get('Origin')!==config.CLIENT_ORIGIN)){res.status(403).json({error:{code:'CSRF',message:'Nguồn yêu cầu không hợp lệ.'}});return;}}next();
});
const limiterMessage={error:{code:'RATE_LIMIT',message:'Quá nhiều yêu cầu. Hãy thử lại sau.'}};
const isPage=(url:string)=>/^\/(preview-page|reader-page)\//.test(url);
app.use('/api',rateLimit({windowMs:60000,limit:600,skip:req=>isPage(req.path),standardHeaders:'draft-8',legacyHeaders:false,message:limiterMessage}));
app.use('/api',rateLimit({windowMs:60000,limit:1800,skip:req=>!isPage(req.path),standardHeaders:'draft-8',legacyHeaders:false,message:limiterMessage}));
app.get('/api/health',(_req,res)=>res.status(mongoose.connection.readyState===1?200:503).json({data:{status:mongoose.connection.readyState===1?'ok':'unavailable',demo:config.DEMO_PAYMENTS==='true'}}));
app.get('/api/time',(_req,res)=>res.json({data:{serverNow:Date.now()}}));
const isSessionRoute=(url:string)=>['/refresh','/logout'].includes(url);
export const authLimiter=rateLimit({windowMs:900000,limit:60,skip:req=>isSessionRoute(req.path),standardHeaders:'draft-8',legacyHeaders:false,message:limiterMessage});
const sessionLimiter=rateLimit({windowMs:60000,limit:180,skip:req=>!isSessionRoute(req.path),standardHeaders:'draft-8',legacyHeaders:false,message:limiterMessage});
app.use('/api/auth',sessionLimiter,authLimiter,authRouter,oauthRouter({ loginSession }));
app.use('/api',catalogRouter,readerRouter,purchaseRouter);app.use('/api/admin',adminRouter);app.use('/api',accountRouter);
app.use('/api',(_req,res)=>res.status(404).json({error:{code:'NOT_FOUND',message:'API không tồn tại.'}}));
if(existsSync(path.join(frontendDist,'index.html'))){app.use(express.static(frontendDist));app.get('/{*path}',(_req,res)=>res.sendFile(path.join(frontendDist,'index.html')));}
app.use(errors);
