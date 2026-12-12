import mongoose, { Schema } from 'mongoose';
const ref = (name: string) => ({ type: Schema.Types.ObjectId, ref: name, required: true, index: true });
const opts = { timestamps: true, strict: 'throw', versionKey: false } as const;
const amount = { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, required: true, validate: Number.isSafeInteger };
export const Registration = model('Registration','pendingRegistrations',new Schema({
 email:{type:String,unique:true,required:true},name:{type:String,required:true},
 passwordHash:{type:String,required:true,select:false},challengeHash:{type:String,required:true,unique:true},
 otpHash:{type:String,required:true,select:false},attempts:{type:Number,default:0},sentAt:Date,
 expiresAt:{type:Date,required:true,index:{expireAfterSeconds:0}}
},opts));
function model(name: string, collection: string, schema: Schema) { return mongoose.model<any>(name, schema, collection); }
export const PasswordChallenge = model('PasswordChallenge','passwordChallenges',new Schema({
 user:{type:Schema.Types.ObjectId,ref:'User',index:true},purpose:{type:String,enum:['change','reset'],required:true},
 challengeHash:{type:String,unique:true,required:true},otpHash:{type:String,required:true,select:false},
 credentialHash:{type:String,select:false},passwordHash:{type:String,select:false},
 attempts:{type:Number,default:0},sentAt:{type:Date,required:true},
 expiresAt:{type:Date,required:true,index:{expireAfterSeconds:0}}
},opts).index({user:1,purpose:1},{unique:true,partialFilterExpression:{user:{$type:'objectId'}}}));
export const User = model('User','users',new Schema({ name: { type: String, required: true }, email: { type: String, unique: true, required: true }, passwordHash: { type: String, required: true, select: false }, oauthProvider: { type: String, enum: ['google','facebook'] }, oauthSubject: String, role: { type: String, enum: ['user','admin'], default: 'user' }, verified: { type: Boolean, default: false }, locked: { type: Boolean, default: false }, failedLogins: { type: Number, default: 0 }, lockedUntil: Date, verifyHash: { type: String, select: false }, verifyExpires: Date, resetHash: { type: String, select: false }, resetExpires: Date, lastActive: Date },opts).index({oauthProvider:1,oauthSubject:1},{unique:true,partialFilterExpression:{oauthSubject:{$type:'string'}}}));
export const Wallet = model('Wallet','wallets',new Schema({ user: { ...ref('User'), unique: true }, balance: { ...amount, default: 0 } },opts));
export const Purchase=model('Purchase','purchases',new Schema({user:ref('User'),book:ref('Book'),price:amount,key:{type:String,unique:true,required:true},demo:{type:Boolean,default:true}},opts).index({user:1,book:1},{unique:true}));
const ledgerSchema = new Schema({ user: ref('User'), type: { type: String, enum: ['topup','rental','refund','purchase'], required: true }, amount: { type: Number, required: true, validate: Number.isSafeInteger }, balanceAfter: amount, key: { type: String, required: true, unique: true }, description: { type: String, required: true }, reference: String, demo: { type: Boolean, default: true } },{ ...opts,timestamps: { createdAt: true, updatedAt: false } });
ledgerSchema.index({ user: 1, createdAt: -1 });
for (const hook of ['updateOne','updateMany','findOneAndUpdate','deleteOne','deleteMany','findOneAndDelete','replaceOne'] as const) ledgerSchema.pre(hook,function () { throw new Error('Ledger is append-only'); });
ledgerSchema.pre('save',function () { if (!this.isNew) throw new Error('Ledger is append-only'); });
export const Transaction = model('Transaction','transactions',ledgerSchema);
export const Book = model('Book','books',new Schema({ title: { type: String, required: true }, originalTitle: String, slug: { type: String, required: true, unique: true }, cover: { type: String, required: true }, banner: { type: String, required: true }, author: { type: String, required: true }, artist: String, publisher: String, genres: { type: [String], required: true }, format: { type: String, enum: ['Comic','Manga','Manhwa','Manhua','Book','Poetry','Essay'], default: 'Comic' }, description: { type: String, required: true }, introduction: String, language: {type:String,default:'en'}, previewPages: {type:Number,default:5,min:0,max:5}, sourceId: String, pageCount: Number, year: Number, status: { type: String, enum: ['completed','ongoing','hiatus'], default: 'completed' }, chapters: { type: Number, default: 0 }, rating: { type: Number, default: 0 }, reviews: { type: Number, default: 0 }, rentals: { type: Number, default: 0 }, price: { ...amount, default: 30000 }, days: { type: Number, min: 1, max: 365, default: 7 }, refundRate: { type: Number, min: 0, max: 1, default: .8 }, penaltyRate: { type: Number, min: 0, max: 1, default: .1 }, access: { type: String, enum: ['free','rentable','external'], default: 'external' }, license: { name: String, url: String, source: String, attribution: String, verified: { type: Boolean, default: false } }, featured: { type: Boolean, default: false }, hidden: { type: Boolean, default: true }, deletedAt: Date },opts).index({ hidden: 1, deletedAt: 1, createdAt: -1 }).index({ genres: 1, hidden: 1 }).index({ language: 1, hidden: 1 }));
export const Chapter = model('Chapter','chapters',new Schema({ book: ref('Book'), number: { type: Number, required: true }, title: { type: String, required: true }, kind: {type:String,enum:['image','text'],default:'image'}, pages: { type: [String], required: true, select: false }, pageCount: { type: Number, required: true } },opts).index({ book: 1, number: 1 },{ unique: true }));
export const Genre = model('Genre','genres',new Schema({ name: { type: String, required: true, unique: true }, slug: { type: String, required: true, unique: true } },opts));
export const Rental = model('Rental','rentals',new Schema({ user: ref('User'), book: ref('Book'), status: { type: String, enum: ['active','returned'], default: 'active' }, kind: { type: String, enum: ['digital'], default: 'digital' }, price: amount, refundBase: amount, refundRate: { type: Number, required: true }, penaltyRate: { type: Number, required: true }, startedAt: { type: Date, immutable: true }, expiresAt: { type: Date, required: true }, returnedAt: Date, refund: Number, key: { type: String, unique: true, required: true } },opts).index({ user: 1, book: 1 },{ unique: true, partialFilterExpression: { status: 'active' } }).index({ user: 1, createdAt: -1 }));
export const Progress = model('Progress','readingProgress',new Schema({ user: ref('User'), book: ref('Book'), chapter: ref('Chapter'), page: { type: Number, min: 1, required: true }, mode: { type: String, enum: ['vertical','paged'], default: 'vertical' } },opts).index({ user: 1, book: 1 },{ unique: true }));
export const Review = model('Review','reviews',new Schema({ user: ref('User'), book: ref('Book'), rating: { type: Number, min: 1, max: 5, required: true }, comment: { type: String, maxlength: 2000, required: true } },opts).index({ user: 1, book: 1 },{ unique: true }));
export const Favorite = model('Favorite','favorites',new Schema({ user: ref('User'), book: ref('Book') },opts).index({ user: 1, book: 1 },{ unique: true }));
export const Notification = model('Notification','notifications',new Schema({ user: ref('User'), title: String, message: String, read: { type: Boolean, default: false } },opts).index({ user: 1, createdAt: -1 }));
export const PaymentOrder = model('PaymentOrder','paymentOrders',new Schema({
 user: ref('User'), amount, key: { type: String, required: true, unique: true },
 provider: { type: String, enum: ['demo','payos'], default: 'demo' },
 status: { type: String, enum: ['pending','completed','cancelled','expired'], default: 'completed' },
 orderCode: { type: Number, validate: Number.isSafeInteger }, paymentLinkId: String,
 checkoutUrl: String, qrCode: String, accountNumber: String, accountName: String,
 bankBin: String, description: String, expiresAt: Date, paidAt: Date, lastCheckedAt: Date,
 demo: { type: Boolean, default: true }
},opts).index({orderCode:1},{unique:true,partialFilterExpression:{orderCode:{$type:'number'}}})
 .index({paymentLinkId:1},{unique:true,partialFilterExpression:{paymentLinkId:{$type:'string'}}})
 .index({user:1,createdAt:-1}));
export const Refund = model('Refund','refundRecords',new Schema({ user: ref('User'), rental: { ...ref('Rental'), unique: true }, base: amount, penalty: amount, amount, lateDays: { type: Number, required: true }, damageFee: { type: Number, enum: [0], default: 0 }, demo: { type: Boolean, default: true } },opts));
export const Dispute = model('Dispute','damageReports',new Schema({ user: ref('User'), rental: ref('Rental'), kind: { type: String, enum: ['digital-access-dispute'], default: 'digital-access-dispute' }, reason: { type: String, required: true }, evidence: [String], status: { type: String, enum: ['open','reviewing','resolved','rejected'], default: 'open' }, resolution: String, history: [{ actor: String, note: String, at: Date }] },opts));
export const Audit = model('Audit','auditLogs',new Schema({ actor: { type: Schema.Types.ObjectId, ref: 'User' }, action: { type: String, required: true }, target: String, detail: String },{ ...opts, timestamps: { createdAt: true, updatedAt: false } }).index({ createdAt: -1 }));
export const Session = model('Session','sessions',new Schema({ user: ref('User'), hash: { type: String, required: true, unique: true }, family: { type: String, required: true, index: true }, used: Date, revoked: Date, expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } } },opts));
export const Setting = model('Setting','systemSettings',new Schema({ key: { type: String, unique: true, required: true }, value: { type: Schema.Types.Mixed, required: true }, updatedBy: { type: Schema.Types.ObjectId, ref: 'User' } },opts));
export const OAuthGrant = model('OAuthGrant','oauthGrants',new Schema({ tokenHash:{type:String,unique:true,required:true},browserHash:{type:String,required:true,select:false},verifierHash:{type:String,select:false},user:ref('User'),provider:{type:String,enum:['google','facebook'],required:true},expiresAt:{type:Date,required:true,index:{expireAfterSeconds:0}} },{...opts,timestamps:{createdAt:true,updatedAt:false}}));
export const models = [Registration,PasswordChallenge,User,Wallet,Purchase,Transaction,Book,Chapter,Genre,Rental,Progress,Review,Favorite,Notification,PaymentOrder,Refund,Dispute,Audit,Session,Setting,OAuthGrant];

// Catalog search uses bounded character classes, so this legacy MongoDB text
// index is unused. Its default language override treats Book.language='vi'
// as a stemmer setting and prevents Vietnamese books from being inserted.
export async function prepareBookIndexes(){
 const collection=mongoose.connection.db!.collection('books');
 const indexes=await collection.indexes().catch((error:any)=>{if(error.code===26)return [];throw error;});
 for(const index of indexes){
  const weights=index.weights as Record<string,number>|undefined;
  if(index.name&&weights&&Object.keys(weights).length===2&&weights.title===1&&weights.author===1&&(index.language_override||'language')==='language'){
   try{await collection.dropIndex(index.name);}catch(error:any){if(error.code!==27)throw error;}
  }
 }
}
