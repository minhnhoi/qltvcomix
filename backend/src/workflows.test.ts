import { beforeAll,afterAll,describe,it,expect,vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { existsSync,mkdirSync,writeFileSync,rmSync } from 'node:fs';
import path from 'node:path';
import {contentRoot} from './paths.js';
// Runtime settings come from the Vitest setup fixture before configuration imports.
let replica:MongoMemoryReplSet,app:any,models:any,token='',userId='',bookId='',rentalId='',refreshCookie='';
const headers={'X-Requested-With':'COMIX',Origin:'http://127.0.0.1:5173'};
const password='Valid-Password!9284';
const sentMail:Array<{to:string;text:string}>=[];
function otpFor(email:string){return sentMail.filter(message=>message.to===email).at(-1)!.text.match(/COMIX: (\d{6})/)![1];}
async function register(email:string,name='Test reader'){const response=await request(app).post('/api/auth/register').set(headers).send({name,email,password});if(response.status!==202)return response;return request(app).post('/api/auth/register/verify').set(headers).send({registrationId:response.body.data.registrationId,code:otpFor(response.body.data.email)});}
async function login(email:string){const response=await request(app).post('/api/auth/login').set(headers).send({email,password});expect(response.status).toBe(200);return response.body.data.accessToken as string;}
beforeAll(async()=>{const systemBinary='C:/Program Files/MongoDB/Server/8.2/bin/mongod.exe';process.env.MONGOMS_SYSTEM_BINARY_VERSION_CHECK='false';replica=await MongoMemoryReplSet.create({binary:existsSync(systemBinary)?{systemBinary}:{},replSet:{count:1,storageEngine:'wiredTiger'},instanceOpts:[{launchTimeout:60000}]});const {connect}=await import('./config.js');await connect(replica.getUri('comix-tests'));models=await import('./models.js');await Promise.all(models.models.map((model:any)=>model.init()));const {mailTransport}=await import('./mail.js');vi.spyOn(mailTransport,'send').mockImplementation(async(message)=>{sentMail.push(message);return 'test-email-id';});app=(await import('./app.js')).app;});
afterAll(async()=>{await mongoose.disconnect();await replica?.stop();});
describe('Authentication and permissions',()=>{
 it('isolates origins, session transport and disabled providers from the local environment',async()=>{const {config,payosConfig}=await import('./config.js');expect(config).toMatchObject({NODE_ENV:'test',CLIENT_ORIGIN:headers.Origin,CLIENT_URL:headers.Origin,API_PUBLIC_URL:'http://127.0.0.1:4000',SESSION_TRANSPORT:'cookie',DEMO_PAYMENTS:'true',GOOGLE_CLIENT_ID:'',GOOGLE_CLIENT_SECRET:'',FACEBOOK_APP_ID:'',FACEBOOK_APP_SECRET:''});expect(payosConfig).toMatchObject({PAYOS_CLIENT_ID:'',PAYOS_API_KEY:'',PAYOS_CHECKSUM_KEY:''});});
 it('requires OTP before creating a user or a session, then consumes the code once',async()=>{const started=await request(app).post('/api/auth/register').set(headers).send({name:'Test reader',email:'reader@example.com',password});expect(started.status).toBe(202);expect(started.body.data.accessToken).toBeUndefined();expect(started.body.data.code).toBeUndefined();expect(started.headers['set-cookie']).toBeUndefined();expect(await models.User.countDocuments()).toBe(0);const registrationId=started.body.data.registrationId;const wrong=await request(app).post('/api/auth/register/verify').set(headers).send({registrationId,code:'000000'===otpFor('reader@example.com')?'111111':'000000'});expect(wrong.status).toBe(400);const response=await request(app).post('/api/auth/register/verify').set(headers).send({registrationId,code:otpFor('reader@example.com')});expect(response.status).toBe(201);expect(response.body.data.user.verified).toBe(true);expect(response.body.data.user.balance).toBe(0);token=response.body.data.accessToken;userId=response.body.data.user._id;refreshCookie=response.headers['set-cookie'][0].split(';')[0];expect((await request(app).post('/api/auth/register/verify').set(headers).send({registrationId,code:otpFor('reader@example.com')})).status).toBe(400);const role=await request(app).post('/api/auth/register').set(headers).send({name:'Intruder',email:'other@example.com',password,role:'admin'});expect(role.status).toBe(400);});
 it('blocks dotted and plus-tag registrations while canonicalizing legacy sign-in',async()=>{const response=await register('GMAILUSER@gmail.com','Gmail test');expect(response.status).toBe(201);expect(response.body.data.user.email).toBe('gmailuser@gmail.com');for(const alias of ['gmail.user@gmail.com','gmailuser+another@gmail.com','abc.abcabcxyz@abcxyzgmail.com','abcabcabc+2324@2324gmail.com'])expect((await request(app).post('/api/auth/register').set(headers).send({name:'Duplicate',email:alias,password})).status).toBe(400);expect((await request(app).post('/api/auth/register').set(headers).send({name:'Duplicate',email:'GMAILUSER@googlemail.com',password})).status).toBe(409);expect((await request(app).post('/api/auth/login').set(headers).send({email:'G.mail.User+tag@googlemail.com',password})).status).toBe(200);});
 it('rejects weak passwords and query objects',async()=>{for(const weak of ['short','alllowercase123!','ALLUPPERCASE123!','NoNumbersHere!','NoSpecialChars123'])expect((await request(app).post('/api/auth/register').set(headers).send({name:'Weak',email:'weak@example.com',password:weak})).status).toBe(400);expect((await request(app).post('/api/auth/login').set(headers).send({email:{$ne:null},password})).status).toBe(400);});
 it('throttles repeated bad passwords',async()=>{for(let index=0;index<5;index++)expect((await request(app).post('/api/auth/login').set(headers).send({email:'reader@example.com',password:'wrong'})).status).toBe(401);expect((await request(app).post('/api/auth/login').set(headers).send({email:'reader@example.com',password})).status).toBe(429);await models.User.updateOne({_id:userId},{$unset:{lockedUntil:1},$set:{failedLogins:0}});});
 it('blocks user from admin, role changes and CSRF',async()=>{expect((await request(app).get('/api/admin/dashboard').auth(token,{type:'bearer'})).status).toBe(403);expect((await request(app).patch('/api/users/me').set(headers).auth(token,{type:'bearer'}).send({name:'Admin',role:'admin'})).status).toBe(400);expect((await request(app).post('/api/wallet/topup').auth(token,{type:'bearer'}).send({amount:100000,key:'csrf-attack-key'})).status).toBe(403);});
 it('rotates refresh tokens and revokes family on replay',async()=>{const response=await request(app).post('/api/auth/refresh').set(headers).set('Cookie',refreshCookie).send({});expect(response.status).toBe(200);expect((await request(app).post('/api/auth/refresh').set(headers).set('Cookie',refreshCookie).send({})).status).toBe(401);expect((await request(app).get('/api/users/me').auth(response.body.data.accessToken,{type:'bearer'})).status).toBe(401);token=await login('reader@example.com');});
});
describe('Financial workflow with real replica-set transactions',()=>{
 beforeAll(async()=>{const book=await models.Book.create({title:'Licensed workflow fixture',slug:'workflow-fixture',author:'Test author',cover:'/assets/test.webp',banner:'/assets/test.webp',description:'Test fixture only in isolated database.',genres:['Comic'],year:2026,access:'rentable',price:100000,days:7,refundRate:.8,penaltyRate:.1,hidden:false,license:{name:'Test license',url:'https://example.com/license',source:'https://example.com',attribution:'Isolated test fixture',verified:true}});bookId=String(book._id);await models.Chapter.create({book:bookId,number:1,title:'Chapter 1',pages:['test/1.webp'],pageCount:1});});
 it('rejects rental with insufficient balance; no ledger or rental survives rollback',async()=>{expect((await request(app).post('/api/rentals').set(headers).auth(token,{type:'bearer'}).send({book:bookId,key:'insufficient-001'})).status).toBe(409);expect(await models.Rental.countDocuments()).toBe(0);expect(await models.Transaction.countDocuments()).toBe(0);});
 it('credits successful demo topup once across concurrent requests',async()=>{const responses=await Promise.all(Array.from({length:8},()=>request(app).post('/api/wallet/topup').set(headers).auth(token,{type:'bearer'}).send({amount:200000,key:'same-topup-001'})));expect(responses.every(response=>response.status===200)).toBe(true);expect((await models.Wallet.findOne({user:userId})).balance).toBe(200000);expect(await models.Transaction.countDocuments({type:'topup'})).toBe(1);expect((await request(app).post('/api/wallet/topup').set(headers).auth(token,{type:'bearer'}).send({amount:500000,key:'same-topup-001'})).status).toBe(409);});
 it('rents once across concurrent retries; checks protected reader entitlement',async()=>{const responses=await Promise.all(Array.from({length:6},()=>request(app).post('/api/rentals').set(headers).auth(token,{type:'bearer'}).send({book:bookId,key:'same-rental-001'})));expect(responses.every(response=>response.status===201)).toBe(true);rentalId=responses[0].body.data._id;expect((await models.Wallet.findOne({user:userId})).balance).toBe(100000);expect(await models.Transaction.countDocuments({type:'rental'})).toBe(1);const chapter=await models.Chapter.findOne({book:bookId});expect((await request(app).get(`/api/reader/${bookId}/${chapter._id}`)).status).toBe(403);expect((await request(app).get(`/api/reader/${bookId}/${chapter._id}`).auth(token,{type:'bearer'})).status).toBe(200);});
 it('returns on time, credits exactly once under concurrent requests, revokes reading',async()=>{const responses=await Promise.all(Array.from({length:6},()=>request(app).post(`/api/rentals/${rentalId}/return`).set(headers).auth(token,{type:'bearer'}).send({})));expect(responses.every(response=>response.status===200)).toBe(true);expect(responses[0].body.data.amount).toBe(80000);expect(await models.Refund.countDocuments({rental:rentalId})).toBe(1);expect((await models.Wallet.findOne({user:userId})).balance).toBe(180000);const chapter=await models.Chapter.findOne({book:bookId});expect((await request(app).get(`/api/reader/${bookId}/${chapter._id}`).auth(token,{type:'bearer'})).status).toBe(403);});
 it('handles one day and multiple days late; caps deductions; never accepts frontend refund',async()=>{for(const [days,expected] of [[1,72000],[2,64000],[30,0]]){await request(app).post('/api/wallet/topup').set(headers).auth(token,{type:'bearer'}).send({amount:100000,key:`topup-late-${days}`});const rental=await request(app).post('/api/rentals').set(headers).auth(token,{type:'bearer'}).send({book:bookId,key:`rental-late-${days}`});expect(rental.status).toBe(201);await models.Rental.updateOne({_id:rental.body.data._id},{$set:{expiresAt:new Date(Date.now()-(days-.1)*86400000)}});const chapter=await models.Chapter.findOne({book:bookId});expect((await request(app).get(`/api/reader/${bookId}/${chapter._id}`).auth(token,{type:'bearer'})).status).toBe(403);expect((await request(app).post(`/api/rentals/${rental.body.data._id}/return`).set(headers).auth(token,{type:'bearer'}).send({amount:999999999,damageFee:0})).status).toBe(400);const response=await request(app).post(`/api/rentals/${rental.body.data._id}/return`).set(headers).auth(token,{type:'bearer'}).send({});expect(response.body.data.amount).toBe(expected);expect(response.body.data.damageFee).toBe(0);expect(response.body.data.amount).toBeLessThanOrEqual(80000);}});
 it('prevents financial history edits and rejects fake physical damage reports',async()=>{await expect(models.Transaction.updateOne({user:userId},{$set:{amount:1}})).rejects.toThrow('append-only');const response=await request(app).post('/api/disputes').set(headers).auth(token,{type:'bearer'}).send({rental:rentalId,reason:'Test physical inspection is not allowed.',kind:'physical-inspection',approvedFee:50000});expect(response.status).toBe(400);});
 it('ledger reconciles with wallet balance and every rental/refund',async()=>{const entries=await models.Transaction.find({user:userId}).sort({createdAt:1});expect(entries.reduce((sum:number,item:any)=>sum+item.amount,0)).toBe((await models.Wallet.findOne({user:userId})).balance);expect(await models.Transaction.countDocuments({type:'rental'})).toBe(await models.Rental.countDocuments());expect(await models.Transaction.countDocuments({type:'refund'})).toBe(await models.Refund.countDocuments());});
});

describe('OTP abuse protection and email identity',()=>{
 it('normalizes supported aliases without merging distinct non-Gmail dot addresses',async()=>{const {normalizeEmail}=await import('./helpers.js');expect(normalizeEmail('G.Mail+tag@googlemail.com')).toBe('gmail@gmail.com');expect(normalizeEmail('reader+tag@outlook.com')).toBe('reader@outlook.com');expect(normalizeEmail('first.last@example.com')).toBe('first.last@example.com');});
 it('enforces per-address cooldown, expiry and a five-attempt ceiling',async()=>{const start=await request(app).post('/api/auth/register').set(headers).send({name:'OTP test',email:'otp@example.com',password});expect(start.status).toBe(202);const registrationId=start.body.data.registrationId;expect((await request(app).post('/api/auth/register/resend').set(headers).send({registrationId})).status).toBe(429);const wrong=otpFor('otp@example.com')==='000000'?'111111':'000000';for(let i=0;i<5;i++)expect((await request(app).post('/api/auth/register/verify').set(headers).send({registrationId,code:wrong})).status).toBe(400);expect((await request(app).post('/api/auth/register/verify').set(headers).send({registrationId,code:otpFor('otp@example.com')})).status).toBe(400);expect(await models.User.exists({email:'otp@example.com'})).toBeNull();await models.Registration.updateOne({email:'otp@example.com'},{$set:{attempts:0,expiresAt:new Date(Date.now()-1000)}});expect((await request(app).post('/api/auth/register/verify').set(headers).send({registrationId,code:otpFor('otp@example.com')})).status).toBe(400);});
 it('replaces a code on resend and rejects the previous one',async()=>{const start=await request(app).post('/api/auth/register').set(headers).send({name:'Resend test',email:'resend@example.com',password});const registrationId=start.body.data.registrationId,old=otpFor('resend@example.com');await models.Registration.updateOne({email:'resend@example.com'},{$set:{sentAt:new Date(Date.now()-61000)}});expect((await request(app).post('/api/auth/register/resend').set(headers).send({registrationId})).status).toBe(200);const fresh=otpFor('resend@example.com');if(fresh!==old)expect((await request(app).post('/api/auth/register/verify').set(headers).send({registrationId,code:old})).status).toBe(400);expect((await request(app).post('/api/auth/register/verify').set(headers).send({registrationId,code:fresh})).status).toBe(201);});
 it('does not create a user when Resend rejects delivery',async()=>{const {mailTransport}=await import('./mail.js');vi.mocked(mailTransport.send).mockRejectedValueOnce(new Error('Provider unavailable'));expect((await request(app).post('/api/auth/register').set(headers).send({name:'Mail failure',email:'mailfailure@example.com',password})).status).toBe(500);expect(await models.User.exists({email:'mailfailure@example.com'})).toBeNull();expect(await models.Registration.exists({email:'mailfailure@example.com'})).toBeNull();});
});

describe('Preview boundaries and permanent demo purchases',()=>{
 let previewBook:any,chapter:any;const fixtureFolder='preview-test-'+Date.now();
 beforeAll(async()=>{const folder=path.join(contentRoot,fixtureFolder);mkdirSync(folder,{recursive:true});for(let n=1;n<=8;n++)writeFileSync(path.join(folder,n+'.txt'),'Real fixture content on page '+n);previewBook=await models.Book.create({title:'Preview security fixture',slug:'preview-security-fixture',author:'Test author',cover:'/assets/test.webp',banner:'/assets/test.webp',genres:['Test'],description:'Isolated preview and purchase integration fixture.',access:'rentable',price:50000,hidden:false,previewPages:5,license:{name:'Test',verified:true}});chapter=await models.Chapter.create({book:previewBook._id,number:1,title:'Test chapter',kind:'text',pages:Array.from({length:8},(_,i)=>fixtureFolder+'/'+(i+1)+'.txt'),pageCount:8});});
 afterAll(()=>rmSync(path.join(contentRoot,fixtureFolder),{recursive:true,force:true}));
 it('offers five public pages without expiring tickets and blocks boundary bypasses',async()=>{const preview=await request(app).get('/api/preview/'+previewBook._id);expect(preview.status).toBe(200);expect(preview.body.data.pages).toHaveLength(5);const first=preview.body.data.pages[0].url;expect(first).not.toContain('ticket');expect((await request(app).get(first)).body.data.text).toContain('page 1');expect((await request(app).get(first.replace(/\/1$/,'/6'))).status).toBe(403);expect((await request(app).get(first.replace(/\/1$/,'/0'))).status).toBe(400);expect((await request(app).get(first+'tampered')).status).toBe(400);expect((await request(app).get(first+'?ticket=expired')).status).toBe(200);expect((await request(app).get('/api/reader/'+previewBook._id+'/'+chapter._id)).status).toBe(403);await models.Book.updateOne({_id:previewBook._id},{$set:{hidden:true}});expect((await request(app).get(first)).status).toBe(404);await models.Book.updateOne({_id:previewBook._id},{$set:{hidden:false}});});
 it('charges the wallet once under concurrent purchase requests and opens the full book',async()=>{await request(app).post('/api/wallet/topup').set(headers).auth(token,{type:'bearer'}).send({amount:100000,key:'purchase-topup-001'});const before=(await models.Wallet.findOne({user:userId})).balance;const responses=await Promise.all(Array.from({length:6},()=>request(app).post('/api/purchases').set(headers).auth(token,{type:'bearer'}).send({book:String(previewBook._id),key:'permanent-purchase-001'})));expect(responses.every(r=>[200,201].includes(r.status))).toBe(true);expect(await models.Purchase.countDocuments({user:userId,book:previewBook._id})).toBe(1);expect(await models.Transaction.countDocuments({user:userId,type:'purchase'})).toBe(1);expect((await models.Wallet.findOne({user:userId})).balance).toBe(before-50000);const reader=await request(app).get('/api/reader/'+previewBook._id+'/'+chapter._id).auth(token,{type:'bearer'});expect(reader.status).toBe(200);expect(reader.body.data.pages).toHaveLength(8);expect(reader.body.data.rental).toBeNull();expect((await request(app).get(reader.body.data.pages[5].url)).body.data.text).toContain('page 6');const library=await request(app).get('/api/users/library').auth(token,{type:'bearer'});expect(library.body.data.purchases).toHaveLength(1);const detail=await request(app).get('/api/books/'+previewBook.slug).auth(token,{type:'bearer'});expect(detail.body.data.readAccess.owned).toBe(true);expect(detail.body.data.chapters.every((chapter:any)=>chapter.pages===undefined)).toBe(true);const metadata=await request(app).get('/api/books/'+previewBook._id+'/chapters');expect(metadata.body.data.every((chapter:any)=>chapter.pages===undefined)).toBe(true);});
 it('treats search metacharacters as literal text',async()=>{const response=await request(app).get('/api/books').query({search:'[.*'});expect(response.status).toBe(200);expect(response.body.data.items).toHaveLength(0);expect((await request(app).get('/api/books/search').query({q:'['})).status).toBe(200);});
 it('serves authorized comic images from the private dot-directory and keeps public samples bounded',async()=>{
  writeFileSync(path.join(contentRoot,fixtureFolder,'image.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
  const imageChapter=await models.Chapter.create({book:previewBook._id,number:2,title:'Image chapter',kind:'image',pages:[fixtureFolder+'/image.png'],pageCount:1});
  const reader=await request(app).get(`/api/reader/${previewBook._id}/${imageChapter._id}`).auth(token,{type:'bearer'});expect(reader.status).toBe(200);
  const image=await request(app).get(reader.body.data.pages[0].url);expect(image.status).toBe(200);expect(image.headers['content-type']).toContain('image/png');
  expect((await request(app).get(`/api/reader-page/${imageChapter._id}/1`)).status).toBe(400);
  const {config}=await import('./config.js'),url=new URL(reader.body.data.pages[0].url,'http://localhost');
  const claims=jwt.decode(url.searchParams.get('ticket')!) as jwt.JwtPayload;delete claims.exp;delete claims.iat;
  url.searchParams.set('ticket',jwt.sign(claims,config.JWT_SECRET,{expiresIn:-1}));
  const expired=await request(app).get(url.pathname+url.search);expect(expired.status).toBe(401);expect(expired.body.error.code).toBe('TICKET_EXPIRED');
  await models.Book.updateOne({_id:previewBook._id},{$set:{access:'free'}});
  const free=await request(app).get(`/api/reader/${previewBook._id}/${imageChapter._id}`);expect(free.status).toBe(200);expect(free.body.data.rental).toBeNull();expect(free.body.data.pages[0].url).not.toContain('ticket');expect((await request(app).get(free.body.data.pages[0].url)).status).toBe(200);
  await models.Book.updateOne({_id:previewBook._id},{$set:{access:'rentable'}});
 });
});

describe('Vietnamese discovery and account library completeness',()=>{
 let vietnameseBook:any;
 it('finds accented titles and authors from unaccented input, with validated language filters',async()=>{
  await models.Book.collection.createIndex({title:'text',author:'text'},{name:'title_text_author_text'});await models.prepareBookIndexes();expect((await models.Book.collection.indexes()).some((index:any)=>index.name==='title_text_author_text')).toBe(false);vietnameseBook=await models.Book.create({title:'Truyện Kiều (integration fixture)',slug:'vietnamese-discovery-fixture',author:'Nguyễn Du',cover:'/assets/test.webp',banner:'/assets/test.webp',description:'Isolated metadata fixture for Vietnamese search verification.',genres:['Văn học Việt Nam'],language:'vi',access:'free',hidden:false,license:{name:'Test fixture',verified:true}});
  for(const search of ['truyen kieu','Truyện Kiều','nguyen du']){
   const result=await request(app).get('/api/books').query({search,language:'vi'});
   expect(result.status).toBe(200);expect(result.body.data.items.map((book:any)=>book.slug)).toContain(vietnameseBook.slug);
  }
  expect((await request(app).get('/api/books/search').query({q:'nguyen du'})).body.data.map((book:any)=>book.slug)).toContain(vietnameseBook.slug);
  expect((await request(app).get('/api/books').query({search:'truyen kieu',language:'en'})).body.data.total).toBe(0);
  expect((await request(app).get('/api/books').query({language:'fr'})).status).toBe(400);
  expect((await request(app).get('/api/books').query({search:'.*'})).body.data.total).toBe(0);
 });
 it('filters rental status before pagination and reports global library counts',async()=>{
  const base={user:userId,book:vietnameseBook._id,price:10000,refundBase:8000,refundRate:.8,penaltyRate:.1,expiresAt:new Date(Date.now()+86400000)};
  await models.Rental.create({...base,status:'active',key:'library-active-fixture'});
  await models.Rental.create(Array.from({length:3},(_,index)=>({...base,status:'returned',returnedAt:new Date(),refund:8000,key:`library-returned-fixture-${index}`})));
  const expected=await models.Rental.countDocuments({user:userId,status:'returned'});
  const result=await request(app).get('/api/users/library').query({rentalStatus:'returned',page:2,limit:1}).auth(token,{type:'bearer'});
  expect(result.status).toBe(200);expect(result.body.data.rentals).toHaveLength(1);expect(result.body.data.rentals[0].status).toBe('returned');
  expect(result.body.data.total).toBe(expected);expect(result.body.data.pages).toBe(expected);expect(result.body.data.counts.returned).toBe(expected);
  const active=await request(app).get('/api/users/library').query({rentalStatus:'active',limit:48}).auth(token,{type:'bearer'});
  expect(active.body.data.rentals.every((rental:any)=>rental.status==='active')).toBe(true);
  expect((await request(app).get('/api/users/library').query({rentalStatus:'unrecognized'}).auth(token,{type:'bearer'})).status).toBe(400);
 });
 it('marks only the signed-in reader notifications as read',async()=>{
  const other=await models.User.findOne({email:'gmailuser@gmail.com'});
  const own=await models.Notification.create({user:userId,title:'Own test notice',message:'Fixture',read:false});
  const theirs=await models.Notification.create({user:other._id,title:'Other reader notice',message:'Fixture',read:false});
  const response=await request(app).patch('/api/notifications/read-all').set(headers).auth(token,{type:'bearer'}).send({});
  expect(response.status).toBe(200);expect(response.body.data.updated).toBeGreaterThan(0);
  expect((await models.Notification.findById(own._id)).read).toBe(true);expect((await models.Notification.findById(theirs._id)).read).toBe(false);
 });
});

describe('Server-authoritative rental countdown',()=>{
 let readerToken='',readerId='',timedBook:any,timedChapter:any,clockRental:any;
 const fixtureFolder='rental-clock-test-'+Date.now();
 beforeAll(async()=>{
  const {authLimiter}=await import('./app.js');authLimiter.resetKey('::ffff:127.0.0.1');authLimiter.resetKey('127.0.0.1');
  const user=await models.User.create({name:'Rental clock fixture',email:'rentalclock@fixture.invalid',passwordHash:await bcrypt.hash(password,12),verified:true});readerId=String(user._id);await models.Wallet.create({user:user._id});readerToken=await login('rentalclock@fixture.invalid');
  timedBook=await models.Book.create({title:'Rental clock integration fixture',slug:'rental-clock-fixture',author:'Test fixture',cover:'/assets/test.webp',banner:'/assets/test.webp',description:'Isolated rental countdown test fixture.',genres:['Test'],language:'en',access:'rentable',hidden:false,price:50000,days:2,refundRate:.8,penaltyRate:.1,license:{name:'Test fixture',verified:true}});
  const folder=path.join(contentRoot,fixtureFolder);mkdirSync(folder,{recursive:true});writeFileSync(path.join(folder,'1.txt'),'Isolated fixture page for the server rental clock.');
  timedChapter=await models.Chapter.create({book:timedBook._id,number:1,title:'Clock fixture',kind:'text',pages:[fixtureFolder+'/1.txt'],pageCount:1});
 });
 afterAll(()=>rmSync(path.join(contentRoot,fixtureFolder),{recursive:true,force:true}));
 it('exposes a public uncached server clock and readable cross-origin millisecond header',async()=>{
  const before=Date.now(),response=await request(app).get('/api/time').set('Origin',headers.Origin),after=Date.now();
  expect(response.status).toBe(200);expect(response.body.data.serverNow).toBeGreaterThanOrEqual(before);expect(response.body.data.serverNow).toBeLessThanOrEqual(after);
  expect(Number(response.headers['x-server-time'])).toBeGreaterThanOrEqual(response.body.data.serverNow);expect(Number(response.headers['x-server-time'])).toBeLessThanOrEqual(after);
  expect(response.headers['access-control-expose-headers']).toContain('X-Server-Time');expect(response.headers['cache-control']).toBe('no-store');
 });
 it('starts only after a confirmed debit and never resets for an idempotent retry or reload',async()=>{
  const requestBody={book:String(timedBook._id),key:'countdown-confirmed-fixture'};
  const denied=await request(app).post('/api/rentals').set(headers).auth(readerToken,{type:'bearer'}).send(requestBody);
  expect(denied.status).toBe(409);expect(await models.Rental.countDocuments({user:readerId})).toBe(0);expect(await models.Transaction.countDocuments({user:readerId})).toBe(0);
  expect((await request(app).post('/api/wallet/topup').set(headers).auth(readerToken,{type:'bearer'}).send({amount:100000,key:'countdown-topup-fixture'})).status).toBe(200);
  const before=Date.now(),created=await request(app).post('/api/rentals').set(headers).auth(readerToken,{type:'bearer'}).send(requestBody),after=Date.now();
  expect(created.status).toBe(201);clockRental=created.body.data;
  expect(new Date(clockRental.startedAt).getTime()).toBeGreaterThanOrEqual(before);expect(new Date(clockRental.startedAt).getTime()).toBeLessThanOrEqual(after);
  expect(clockRental.startedAt).toBe(clockRental.createdAt);expect(new Date(clockRental.expiresAt).getTime()-new Date(clockRental.startedAt).getTime()).toBe(2*86400000);
  const repeated=await request(app).post('/api/rentals').set(headers).auth(readerToken,{type:'bearer'}).send(requestBody);
  expect(repeated.status).toBe(201);expect(repeated.body.data._id).toBe(clockRental._id);expect(repeated.body.data.startedAt).toBe(clockRental.startedAt);expect(repeated.body.data.expiresAt).toBe(clockRental.expiresAt);
  const detail=await request(app).get('/api/books/'+timedBook.slug).auth(readerToken,{type:'bearer'});expect(detail.body.data.readAccess.rental.startedAt).toBe(clockRental.startedAt);
  const reloaded=await request(app).get('/api/rentals/'+clockRental._id).auth(readerToken,{type:'bearer'});expect(reloaded.body.data.startedAt).toBe(clockRental.startedAt);expect(reloaded.body.data.expiresAt).toBe(clockRental.expiresAt);
  expect(await models.Transaction.countDocuments({user:readerId,type:'rental'})).toBe(1);
 });
 it('keeps expired rentals visible, enforces expiry on the server and stops access after return',async()=>{
  const reading=await request(app).get(`/api/reader/${timedBook._id}/${timedChapter._id}`).auth(readerToken,{type:'bearer'});expect(reading.status).toBe(200);expect(reading.body.data.rental).toMatchObject({_id:clockRental._id,status:'active',startedAt:clockRental.startedAt,createdAt:clockRental.createdAt,expiresAt:clockRental.expiresAt});
  const pageUrl=reading.body.data.pages[0].url;expect((await request(app).get(pageUrl)).status).toBe(200);
  await models.Rental.updateOne({_id:clockRental._id},{$set:{expiresAt:new Date(Date.now()-1000)}});
  const expired=await request(app).get('/api/books/'+timedBook.slug).auth(readerToken,{type:'bearer'});expect(expired.body.data.readAccess.rental._id).toBe(clockRental._id);expect(expired.body.data.readAccess.rental.startedAt).toBe(clockRental.startedAt);
  expect((await request(app).get(`/api/reader/${timedBook._id}/${timedChapter._id}`).query({clientNow:'1970-01-01T00:00:00Z'}).set('X-Client-Time','0').auth(readerToken,{type:'bearer'})).status).toBe(403);
  expect((await request(app).get(pageUrl)).status).toBe(403);
  expect((await request(app).post('/api/rentals').set(headers).auth(readerToken,{type:'bearer'}).send({book:String(timedBook._id),key:'countdown-blocked-repeat'})).status).toBe(409);
  expect((await request(app).post('/api/rentals/'+clockRental._id+'/return').set(headers).auth(readerToken,{type:'bearer'}).send({})).status).toBe(200);
  const returned=await request(app).get('/api/rentals/'+clockRental._id).auth(readerToken,{type:'bearer'});expect(returned.body.data.status).toBe('returned');expect(returned.body.data.returnedAt).toBeTruthy();expect(returned.body.data.startedAt).toBe(clockRental.startedAt);
  expect((await request(app).get('/api/books/'+timedBook.slug).auth(readerToken,{type:'bearer'})).body.data.readAccess.rental).toBeNull();
  expect((await request(app).get(pageUrl)).status).toBe(403);
 });
 it('enables production demo topups only with the explicit demo flag and keeps real payments unavailable',async()=>{
  const {config}=await import('./config.js'),previousMode=config.NODE_ENV,previousDemo=config.DEMO_PAYMENTS;
  try{
   config.NODE_ENV='production';config.DEMO_PAYMENTS='true';
   const before=(await models.Wallet.findOne({user:readerId})).balance;
   const enabled=await request(app).post('/api/wallet/topup').set(headers).auth(readerToken,{type:'bearer'}).send({amount:10000,key:'explicit-production-demo-fixture'});
   expect(enabled.status).toBe(200);expect(enabled.body.data.demo).toBe(true);expect((await models.Wallet.findOne({user:readerId})).balance).toBe(before+10000);
   config.DEMO_PAYMENTS='false';
   expect((await request(app).post('/api/wallet/topup').set(headers).auth(readerToken,{type:'bearer'}).send({amount:10000,key:'disabled-production-demo-fixture'})).status).toBe(503);
   expect((await models.Wallet.findOne({user:readerId})).balance).toBe(before+10000);
  }finally{config.NODE_ENV=previousMode;config.DEMO_PAYMENTS=previousDemo;}
 });
});

describe('Separate frontend session transport',()=>{
 it('rotates body refresh tokens, rejects replays and revokes logout without third-party cookies',async()=>{
  const {config}=await import('./config.js');const {authLimiter}=await import('./app.js');
  authLimiter.resetKey('::ffff:127.0.0.1');authLimiter.resetKey('127.0.0.1');
  const email='body-session@fixture.invalid',user=await models.User.create({name:'Body transport fixture',email,passwordHash:await bcrypt.hash(password,12),verified:true});
  await models.Wallet.create({user:user._id});const previous=config.SESSION_TRANSPORT;
  try{
   config.SESSION_TRANSPORT='body';
   const signed=await request(app).post('/api/auth/login').set(headers).send({email,password});
   expect(signed.status).toBe(200);expect(signed.body.data.refreshToken).toMatch(/^[a-f0-9]{64}$/);expect(signed.headers['set-cookie']).toBeUndefined();
   const original=signed.body.data.refreshToken;
   const renewed=await request(app).post('/api/auth/refresh').set(headers).send({refreshToken:original});
   expect(renewed.status).toBe(200);expect(renewed.body.data.refreshToken).not.toBe(original);expect(renewed.headers['set-cookie']).toBeUndefined();
   expect((await request(app).post('/api/auth/refresh').set(headers).send({refreshToken:original})).status).toBe(401);
   expect((await request(app).get('/api/users/me').auth(renewed.body.data.accessToken,{type:'bearer'})).status).toBe(401);
   const fresh=await request(app).post('/api/auth/login').set(headers).send({email,password});
   expect((await request(app).post('/api/auth/refresh').set({...headers,Origin:'https://invalid-origin.example'}).send({refreshToken:fresh.body.data.refreshToken})).status).toBe(403);
   expect((await request(app).post('/api/auth/logout').set(headers).send({refreshToken:fresh.body.data.refreshToken})).status).toBe(200);
   expect((await request(app).post('/api/auth/refresh').set(headers).send({refreshToken:fresh.body.data.refreshToken})).status).toBe(401);
  }finally{config.SESSION_TRANSPORT=previous;}
 });
});

describe('Password changes require a one-time email OTP',()=>{
 beforeAll(async()=>{const {authLimiter}=await import('./app.js');authLimiter.resetKey('::ffff:127.0.0.1');authLimiter.resetKey('127.0.0.1');});
 const changed='Changed-Password!9284',recovered='Recovered-Password!9284';
 let challengeId='',changedToken='';
 it('keeps the password unchanged until a valid, account-bound OTP is supplied',async()=>{
  expect((await request(app).patch('/api/users/change-password').set(headers).auth(token,{type:'bearer'}).send({currentPassword:password,password:changed})).status).toBe(400);
  expect((await request(app).post('/api/users/change-password/otp').set(headers).auth(token,{type:'bearer'}).send({currentPassword:'incorrect',password:changed})).status).toBe(400);
  const started=await request(app).post('/api/users/change-password/otp').set(headers).auth(token,{type:'bearer'}).send({currentPassword:password,password:changed});
  expect(started.status).toBe(202);challengeId=started.body.data.challengeId;expect(started.body.data.code).toBeUndefined();expect(started.body.data.password).toBeUndefined();
  expect((await request(app).post('/api/auth/login').set(headers).send({email:'reader@example.com',password})).status).toBe(200);
  const code=otpFor('reader@example.com'),wrong=code==='000000'?'111111':'000000';
  expect((await request(app).patch('/api/users/change-password').set(headers).auth(token,{type:'bearer'}).send({challengeId,code:wrong})).status).toBe(400);
  const otherToken=await login('gmailuser@gmail.com');
  expect((await request(app).patch('/api/users/change-password').set(headers).auth(otherToken,{type:'bearer'}).send({challengeId,code})).status).toBe(400);
  const results=await Promise.all([1,2].map(()=>request(app).patch('/api/users/change-password').set(headers).auth(token,{type:'bearer'}).send({challengeId,code})));
  expect(results.filter(r=>r.status===200)).toHaveLength(1);expect(results.every(r=>[200,400,401].includes(r.status))).toBe(true);
  expect((await request(app).get('/api/users/me').auth(token,{type:'bearer'})).status).toBe(401);
  expect((await request(app).post('/api/auth/login').set(headers).send({email:'reader@example.com',password})).status).toBe(401);
  const fresh=await request(app).post('/api/auth/login').set(headers).send({email:'reader@example.com',password:changed});expect(fresh.status).toBe(200);changedToken=fresh.body.data.accessToken;
  expect((await request(app).patch('/api/users/change-password').set(headers).auth(changedToken,{type:'bearer'}).send({challengeId,code})).status).toBe(400);
 });
 it('requires OTP for password recovery, rejects expired codes and replaces them on resend',async()=>{
  expect((await request(app).post('/api/auth/reset-password').set(headers).send({token:'a'.repeat(64),password:recovered})).status).toBe(400);
  const started=await request(app).post('/api/auth/forgot-password').set(headers).send({email:'reader@example.com'});expect(started.status).toBe(202);const oldId=started.body.data.challengeId,oldCode=otpFor('reader@example.com');
  expect((await request(app).post('/api/auth/password-otp/resend').set(headers).send({challengeId:oldId})).status).toBe(429);
  await models.PasswordChallenge.updateOne({user:userId,purpose:'reset'},{$set:{expiresAt:new Date(Date.now()-1000)}});
  expect((await request(app).post('/api/auth/reset-password').set(headers).send({challengeId:oldId,code:oldCode,password:recovered})).status).toBe(400);
  await models.PasswordChallenge.updateOne({user:userId,purpose:'reset'},{$set:{expiresAt:new Date(Date.now()+600000),sentAt:new Date(Date.now()-61000)}});
  const resent=await request(app).post('/api/auth/password-otp/resend').set(headers).send({challengeId:oldId});expect(resent.status).toBe(200);const freshId=resent.body.data.challengeId;
  expect((await request(app).post('/api/auth/reset-password').set(headers).send({challengeId:oldId,code:oldCode,password:recovered})).status).toBe(400);
  expect((await request(app).post('/api/auth/reset-password').set(headers).send({challengeId:freshId,code:otpFor('reader@example.com'),password:recovered})).status).toBe(200);
  expect((await request(app).get('/api/users/me').auth(changedToken,{type:'bearer'})).status).toBe(401);
  expect((await request(app).post('/api/auth/login').set(headers).send({email:'reader@example.com',password:recovered})).status).toBe(200);
 });
 it('locks password OTP after five wrong guesses without changing the password',async()=>{
  const start=await request(app).post('/api/auth/forgot-password').set(headers).send({email:'reader@example.com'});expect(start.status).toBe(202);const challengeId=start.body.data.challengeId,code=otpFor('reader@example.com'),wrong=code==='000000'?'111111':'000000';
  for(let i=0;i<5;i++)expect((await request(app).post('/api/auth/reset-password').set(headers).send({challengeId,code:wrong,password:changed})).status).toBe(400);
  expect((await request(app).post('/api/auth/reset-password').set(headers).send({challengeId,code,password:changed})).status).toBe(400);
 });
});
