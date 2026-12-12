import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createLibraryCover} from './library-covers.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const cache=path.join(root,'.data/catalog-cache');mkdirSync(cache,{recursive:true});
const frontend=path.resolve(root,'../frontend/public/assets');mkdirSync(path.join(frontend,'library'),{recursive:true});
async function download(url,timeout=45000){const response=await fetch(url,{signal:AbortSignal.timeout(timeout),headers:{'User-Agent':'COMIX-Library-Importer/1.0'}});if(!response.ok)throw new Error(`HTTP ${response.status}`);return response;}
async function dataset(name){const target=path.join(cache,`${name}.json`);if(existsSync(target))return JSON.parse(readFileSync(target,'utf8'));const response=await download(`https://ropensci.r-universe.dev/gutenbergr/data/${name}/json`,120000);const data=await response.json();writeFileSync(target,JSON.stringify(data));return data;}
const metadata=await dataset('gutenberg_metadata'),authors=await dataset('gutenberg_authors');
const authorById=new Map(authors.map(author=>[author.gutenberg_author_id,author]));
const groups=[
 ['Văn học kinh điển',/Category: Novels|Best Books Ever|Literature/i],
 ['Lãng mạn',/Romance|Love stories/i],
 ['Trinh thám',/Detective|Mystery|Crime|Criminology/i],
 ['Phiêu lưu',/Adventure|Western|Sea Stories|Pirates/i],
 ['Kỳ ảo',/(?:^|\/)Fantasy(?:\/|$)|Fairy Tales|Mythology|Folklore/i],
 ['Khoa học viễn tưởng',/(?:^|\/)Science Fiction(?:\/|$)/i],
 ['Thiếu nhi',/Children|School Stories|Juvenile/i],
 ['Lịch sử',/History|Historical/i],
 ['Triết học',/Philosophy|Ethics/i],
 ['Khoa học',/Category: Science -|Biology|Physics|Natural History|Astronomy|Mathematics|Chemistry|Botany|Geology|Zoology/i],
 ['Thơ ca',/Poetry/i],
 ['Kịch',/Plays|Drama|Theater|Theatre/i],
 ['Tiểu sử',/Biography|Autobiography|Biographies/i],
 ['Du ký',/Travel|Exploration|Geography/i],
 ['Tiểu luận',/Essays|Letters|Speeches|Social Sciences|Politics|Economics/i]
];
const preferred=[1342,11,84,1661,2701,98,2600,345,174,120,76,74,768,1260,158,161,105,1259,1400,46,1232,1184,219,35,36,5230,209,1080,55,514,6130,1727,1497,1998,5200,43,205,996,30254,244,730,16,32,41,45,215,1934,236,244,2852,2853,2870,244,244,289,2147,108,160,521,103,1155];
const rank=new Map(preferred.map((id,index)=>[id,index]));
const eligible=metadata.filter(book=>book.language==='en'&&book.has_text&&book.rights==='Public domain in the USA.'&&book.author&&book.author.length<160&&book.title?.length<190&&authorById.get(book.gutenberg_author_id)?.deathdate<=1955)
 .sort((a,b)=>(rank.get(a.gutenberg_id)??100000+a.gutenberg_id)-(rank.get(b.gutenberg_id)??100000+b.gutenberg_id));
const reportPath=path.join(root,'content/library-import-report.json');
const existingPath=path.join(root,'content/library.json');
const completed=existsSync(existingPath)?JSON.parse(readFileSync(existingPath,'utf8')):[];
const bySource=new Map(completed.map(book=>[book.sourceId,book]));
const usedTitles=new Set();
const result=[];const failures=[];const usedIds=new Set();
const reservedIds=new Set(completed.map(book=>book.sourceId));
function paginate(text){const paragraphs=text.replace(/\r/g,'').split(/\n\s*\n/).map(p=>p.trim().replace(/(?<!\n)\n(?!\n)/g,' ')).filter(Boolean);const pages=[];let current='';for(const paragraph of paragraphs){for(const block of paragraph.match(/.{1,1750}(?:\s|$)/gs)||[paragraph]){if(current.length+block.length>2200&&current){pages.push(current);current='';}current+=(current?'\n\n':'')+block;}}if(current)pages.push(current);return pages;}
async function importOne(book,genre,index){
 const sourceId=`gutenberg:${book.gutenberg_id}`,already=bySource.get(sourceId);if(already&&already.pages.every(file=>existsSync(path.join(root,'.data/content',file)))&&existsSync(path.join(frontend,'library',`pg-${book.gutenberg_id}.webp`)))return {...already,genres:[genre]};
 const slug=`pg-${book.gutenberg_id}`,dir=path.join(root,'.data/content',slug);mkdirSync(dir,{recursive:true});
 const id=String(book.gutenberg_id),directory=id.length===1?`0/${id}`:`${id.slice(0,-1).split('').join('/')}/${id}`;
 const source=`https://mirrors.xmission.com/gutenberg/${directory}/`;
 let raw='',contentUrl='';
 for(const file of [`${id}-0.txt`,`${id}.txt`,`${id}-8.txt`]){try{const response=await download(source+file,20000);raw=await response.text();contentUrl=source+file;if(raw.includes('*** START OF')||raw.includes('***START OF'))break;}catch{}}
 if(!raw){const listing=await(await download(source)).text();const file=[...listing.matchAll(/href="([^"/]+\.txt)"/g)].map(m=>m[1])[0];if(file){raw=await(await download(source+file)).text();contentUrl=source+file;}}
 const start=raw.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG[^\n]*\*\*\*/i);const end=raw.match(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG[^\n]*\*\*\*/i);
 if(!start||!end)throw new Error('Missing Gutenberg source markers');
 if(/posted (?:with|by) permission|copyright \(c\) (?:19[6-9]|20)/i.test(raw.slice(0,start.index)))throw new Error('Copyright notice requires individual review');
 const text=raw.slice(start.index+start[0].length,end.index).trim();const pages=paginate(text);if(pages.length<10)throw new Error('Too short for a 5-page sample and full reading');
 writeFileSync(path.join(dir,'original.txt'),raw);pages.forEach((page,i)=>writeFileSync(path.join(dir,`${i+1}.txt`),page));
 const author=book.author.split(',').reverse().map(part=>part.trim()).join(' ');
 const yearMatch=raw.slice(0,start.index).match(/(?:first published|originally published|publication date)\s*:?\s*(\d{4})/i);
 const evidence={id:book.gutenberg_id,title:book.title,author:book.author,authorDeath:authorById.get(book.gutenberg_author_id)?.deathdate,rights:book.rights,language:book.language,bookshelves:book.gutenberg_bookshelf,contentUrl,source:`https://www.gutenberg.org/ebooks/${id}`,sha256:createHash('sha256').update(raw).digest('hex'),importedAt:new Date().toISOString(),pagination:'2200 characters maximum per app page; reflowed text, not original printed pagination',cover:'Original COMIX typographic edition design; not an original publisher cover'};
 writeFileSync(path.join(dir,'source.json'),JSON.stringify(evidence,null,2));await createLibraryCover(book,index,frontend);
 return {title:book.title,originalTitle:book.title,slug,author,artist:'',publisher:'COMIX Classics · Văn bản công khai',genres:[genre],format:genre==='Thơ ca'?'Poetry':genre==='Tiểu luận'?'Essay':'Book',description:`${book.title} — tác phẩm của ${author}. Thuộc kệ ${genre.toLowerCase()}, bản tiếng Anh với ${pages.length} trang đọc trong ứng dụng. Đọc thử 5 trang đầu trước khi lựa chọn.`,introduction:`Văn bản gốc tiếng Anh, được chia trang để đọc trên màn hình. Thể loại dựa trên metadata của Project Gutenberg/rOpenSci. Bìa là thiết kế ấn bản COMIX, không phải bìa của nhà xuất bản gốc. Tác phẩm thuộc phạm vi công cộng tại Hoa Kỳ theo nguồn; xem liên kết gốc và điều kiện tại nơi sử dụng. Giá trên ứng dụng chỉ dùng để mô phỏng giao dịch, tác phẩm được đọc miễn phí tại nguồn.`,language:'en',previewPages:5,sourceId,pageCount:pages.length,...(yearMatch?{year:Number(yearMatch[1])}:{}),status:'completed',cover:`/assets/library/${slug}.webp`,banner:`/assets/library/${slug}.webp`,price:39000+index%4*10000,days:14,refundRate:.8,penaltyRate:.1,access:'rentable',license:{name:'Public domain (US)',url:'https://www.gutenberg.org/policy/license.html',source:`https://www.gutenberg.org/ebooks/${id}`,attribution:`${book.title} — ${author}. Văn bản từ Project Gutenberg qua mirror XMission. Bản gốc và giấy phép được lưu cùng nội dung. Phạm vi công cộng tại Hoa Kỳ; điều kiện địa phương có thể khác. Bìa thiết kế COMIX.`,verified:true},featured:preferred.includes(book.gutenberg_id),hidden:false,kind:'text',pages:pages.map((_,i)=>`${slug}/${i+1}.txt`)};
}
for(let index=0;index<groups.length;index++){
 const [genre,pattern]=groups[index];let count=0;
 const fits=book=>pattern.test(book.gutenberg_bookshelf||'')&&!(genre==='Kỳ ảo'&&/Book of Mormon|Bible|Koran/i.test(book.title));
 const cached=completed.filter(book=>book.genres[0]===genre&&fits(metadata.find(item=>`gutenberg:${item.gutenberg_id}`===book.sourceId)||{}));
 for(const book of cached){
  if(usedIds.has(book.sourceId)||usedTitles.has(book.originalTitle.toLowerCase().replace(/[^a-z0-9]/g,'')))continue;
  const entry=await importOne(metadata.find(item=>`gutenberg:${item.gutenberg_id}`===book.sourceId),genre,index);
  result.push(entry);usedIds.add(book.sourceId);usedTitles.add(book.originalTitle.toLowerCase().replace(/[^a-z0-9]/g,''));count++;
 }
 const candidates=eligible.filter(fits);
 for(const book of candidates){if(count>=20)break;const sourceId=`gutenberg:${book.gutenberg_id}`,titleKey=book.title.toLowerCase().replace(/[^a-z0-9]/g,'');if(usedIds.has(sourceId)||reservedIds.has(sourceId)||usedTitles.has(titleKey))continue;
  try{const entry=await importOne(book,genre,index);result.push(entry);usedIds.add(sourceId);usedTitles.add(titleKey);count++;writeFileSync(existingPath,JSON.stringify(result,null,2));console.log(`${genre}: ${count}/20 — ${entry.title} (${entry.pages.length} trang)`);}catch(error){failures.push({id:book.gutenberg_id,genre,error:error.message});console.log(`Bỏ qua ${book.gutenberg_id}: ${error.message}`);}
 }
 if(count!==20)throw new Error(`Chỉ có ${count}/20 sách phù hợp cho ${genre}. Cần bổ sung nguồn.`);
}
writeFileSync(existingPath,JSON.stringify(result,null,2));writeFileSync(reportPath,JSON.stringify({count:result.length,genres:groups.map(([name])=>({name,count:result.filter(book=>book.genres[0]===name).length})),failures},null,2));
console.log(`Hoàn tất ${result.length} sách thật / ${groups.length} thể loại. Nội dung gốc, nguồn và hash đã lưu.`);
