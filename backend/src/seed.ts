import { readFileSync,existsSync,readdirSync } from 'node:fs';
import mongoose from 'mongoose';
import { connect } from './config.js';
import { models,Book,Chapter,Genre,Setting } from './models.js';
import { bookInput } from './admin-routes.js';
import path from 'node:path';
import { backendRoot,contentRoot } from './paths.js';
const catalog=['catalog','library','vietnamese'].flatMap(name=>{const file=path.join(backendRoot,`content/${name}.json`);return existsSync(file)?JSON.parse(readFileSync(file,'utf8')):[];});
// Do not publish catalog entries whose reading files were omitted from a cloud build.
// Read each directory once: checking 72,000 individual files at every cold start
// is especially expensive on Windows and network-backed deployment filesystems.
const contentFiles=new Map<string,Set<string>>();
for(const entry of catalog){
 if(entry.access==='external')continue;
 if(!Array.isArray(entry.pages)||!entry.pages.length)throw new Error(`Missing reading pages: ${entry.slug}`);
 for(const page of entry.pages){
  const target=path.resolve(contentRoot,page);
  if(!target.startsWith(contentRoot+path.sep))throw new Error(`Invalid reading file: ${page}`);
  const directory=path.dirname(target);
  let files=contentFiles.get(directory);
  if(!files){try{files=new Set(readdirSync(directory,{withFileTypes:true}).filter(file=>file.isFile()).map(file=>file.name));}catch{files=new Set();}contentFiles.set(directory,files);}
  if(!files.has(path.basename(target)))throw new Error(`Missing reading file: ${page}. Run npm run content:prepare --workspace backend before seeding.`);
 }
}
await connect();await Promise.all(models.map(model=>model.init()));
for(const entry of catalog){const {pages,kind='image',...metadata}=entry;const input=bookInput.parse(metadata);await mongoose.connection.transaction(async session=>{
 const initial:any={...input,chapters:1};const updates:any={};
 if(input.sourceId?.startsWith('gutenberg:'))for(const field of ['cover','banner','introduction','publisher'] as const){updates[field]=input[field];delete initial[field];}
 const book=await Book.findOneAndUpdate({slug:input.slug},{$setOnInsert:initial,...(Object.keys(updates).length?{$set:updates}:{})},{upsert:true,new:true,session});
 if(input.sourceId?.startsWith('gutenberg:'))await Book.updateOne({_id:book._id},{$set:{'license.attribution':input.license.attribution}},{session});
 if(input.sourceId?.startsWith('wikisource:'))await Book.updateOne({_id:book._id,introduction:{$regex:'Bìa chữ do COMIX tự thiết kế'}},{$set:{introduction:input.introduction,'license.attribution':input.license.attribution}},{session});
 await Chapter.updateOne({book:book._id,number:1},{$setOnInsert:{book:book._id,number:1,title:input.title,kind,pages,pageCount:pages.length}},{upsert:true,session});});}
for(const name of new Set<string>(catalog.flatMap(entry=>entry.genres)))await Genre.updateOne({name},{$setOnInsert:{name,slug:name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}},{upsert:true});
await Setting.updateOne({key:'workflow'},{$setOnInsert:{key:'workflow',value:{payments:'demo',refunds:'demo',content:`${catalog.length} titles`}}},{upsert:true});
console.log(`Seed hoàn tất: ${catalog.length} đầu sách/tập truyện; không tạo tài khoản hoặc giao dịch mẫu.`);await mongoose.disconnect();
