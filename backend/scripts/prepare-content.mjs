import {readFile,writeFile,mkdir,access,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gzip,gunzip} from 'node:zlib';
import {promisify} from 'node:util';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const contentRoot=path.join(root,'.data/content');
const archives=path.join(root,'content/archives');
const exists=async filename=>access(filename).then(()=>true,()=>false);
const compress=promisify(gzip),decompress=promisify(gunzip);
const digest=data=>createHash('sha256').update(data).digest('hex');
const manifests=[];
for(const name of ['catalog','library','vietnamese']){const file=path.join(root,`content/${name}.json`);if(await exists(file))manifests.push(...JSON.parse(await readFile(file,'utf8')));}
const safePath=relative=>{const target=path.resolve(contentRoot,relative);if(!target.startsWith(contentRoot+path.sep))throw new Error(`Unsafe content path: ${relative}`);return target;};
const directoryFiles=new Map();
async function hasPage(relative){const target=safePath(relative),folder=path.dirname(target);let files=directoryFiles.get(folder);if(!files){files=readdir(folder).then(names=>new Set(names),error=>{if(error.code==='ENOENT')return new Set();throw error;});directoryFiles.set(folder,files);}return (await files).has(path.basename(target));}
const indexFile=path.join(archives,'index.json');
await mkdir(archives,{recursive:true});

if(process.argv.includes('--pack')){
 const index={version:1,titles:[],note:'Original reading pages and source/license evidence. See each catalog entry for attribution. No account data.'};
 const previous=await exists(indexFile)?JSON.parse(await readFile(indexFile,'utf8')):{titles:[]};
 for(const book of manifests){
  if(!book.pages?.length)continue;
  const cached=previous.titles.find(item=>item.slug===book.slug&&item.pages===book.pages.length);
  if(process.argv.includes('--only-missing')&&cached&&await exists(path.join(archives,cached.file))&&digest(await readFile(path.join(archives,cached.file)))===cached.sha256){index.titles.push(cached);continue;}
  const files=await Promise.all(book.pages.map(async relative=>{const data=await readFile(safePath(relative));return book.kind==='text'?{path:relative,text:data.toString('utf8')}:{path:relative,base64:data.toString('base64')};}));
  const folder=path.posix.dirname(book.pages[0]);
  for(const name of ['source.json','source.html','license.txt','attribution.txt']){const relative=`${folder}/${name}`;if(await exists(safePath(relative)))files.push({path:relative,text:await readFile(safePath(relative),'utf8')});}
  const original=path.join(contentRoot,folder,'original.txt');
  if(await exists(original)){
   const raw=await readFile(original,'utf8'),start=raw.search(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG/i),end=raw.search(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG/i);
   if(start>=0&&end>start)files.push({path:`${folder}/source-license.txt`,text:`${raw.slice(0,start)}\n[Reading text stored in the numbered pages in this folder.]\n${raw.slice(end)}`});
  }
  const packed=await compress(Buffer.from(JSON.stringify({version:1,slug:book.slug,license:book.license,files})),{level:9});
  const filename=`${book.slug}.json.gz`;
  await writeFile(path.join(archives,filename),packed);
  index.titles.push({slug:book.slug,file:filename,sha256:digest(packed),pages:book.pages.length,bytes:packed.length});
  if(index.titles.length%25===0)console.log(`Packed ${index.titles.length} titles`);
 }
 await writeFile(indexFile,JSON.stringify(index,null,2));
 console.log(`Bundled ${index.titles.length} titles, ${(index.titles.reduce((sum,item)=>sum+item.bytes,0)/1e6).toFixed(1)} MB compressed.`);
}else{
 if(!await exists(indexFile))throw new Error('Missing content/archives/index.json. Restore the bundled source files before deploying.');
 const index=JSON.parse(await readFile(indexFile,'utf8'));let restored=0;
 for(const item of index.titles){
  const book=manifests.find(entry=>entry.slug===item.slug);
  if(!book?.pages?.length)continue;
  const present=await Promise.all(book.pages.map(hasPage));
  if(present.every(Boolean)&&!process.argv.includes('--verify'))continue;
  if(!/^[a-z0-9-]+\.json\.gz$/.test(item.file))throw new Error('Invalid archive filename');
  const packed=await readFile(path.join(archives,item.file));
  if(digest(packed)!==item.sha256)throw new Error(`Content checksum mismatch: ${item.slug}`);
  const bundle=JSON.parse((await decompress(packed)).toString('utf8'));
  const bundled=new Set(bundle.files.map(file=>file.path));
  if(book.pages.some(relative=>!bundled.has(relative)))throw new Error(`Incomplete reading archive: ${item.slug}`);
  if(process.argv.includes('--verify'))continue;
  for(const file of bundle.files){const target=safePath(file.path);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,file.base64?Buffer.from(file.base64,'base64'):file.text,'utf8');directoryFiles.delete(path.dirname(target));}
  restored++;if(restored%25===0)console.log(`Restored ${restored} titles`);
 }
 const missing=[];
 for(const book of manifests){if(!book.pages?.length)continue;for(const relative of book.pages)if(!await hasPage(relative))missing.push(relative);}
 if(missing.length)throw new Error(`${missing.length} reading pages missing, starting with ${missing.slice(0,3).join(', ')}. Run the corresponding content importer.`);
 console.log(`Content ready: ${manifests.filter(book=>book.pages?.length).length} titles, ${restored} restored from verified bundles.`);
}
