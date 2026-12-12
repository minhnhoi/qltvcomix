import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const episodes = [
 ['01','Potion-of-Flight','Độc dược bay','Một buổi pha chế yên tĩnh bỗng biến thành cuộc thử nghiệm ngoài dự kiến khi chú mèo Carrot nhúng chân vào.',['Fantasy','Comedy'],2014],
 ['02','Rainbow-potions','Độc dược cầu vồng','Một chuyến đi mua nguyên liệu, một thí nghiệm rực rỡ và những điều kỳ diệu chẳng theo công thức nào.',['Fantasy','Adventure'],2014],
 ['03','The-secret-ingredients','Nguyên liệu bí mật','Pepper lên đường tìm nguyên liệu cho công thức mới. Thiên nhiên có những quy tắc riêng dành cho vị khách nhỏ.',['Fantasy','Adventure'],2014],
 ['04','Stroke-of-genius','Tia sáng thiên tài','Đôi khi một ý tưởng tuyệt vời chỉ cần thêm chút phép thuật. Và đôi khi nó còn cần một kế hoạch dự phòng.',['Fantasy','Comedy'],2014],
 ['05','Special-holiday-episode','Món quà mùa đông','Giữa tiết trời lạnh, một món quà bất ngờ làm sáng lên căn nhà nhỏ của Pepper và Carrot.',['Fantasy','Slice of Life'],2014],
 ['06','The-Potion-Contest','Cuộc thi độc dược','Những phù thủy trẻ tụ họp để thử tài. Pepper mang theo công thức của mình cùng một người bạn không chịu đứng yên.',['Fantasy','Action'],2015],
 ['07','The-Wish','Điều ước','Một điều ước tưởng chừng đơn giản mở ra những khả năng chẳng ai có thể đoán trước.',['Fantasy','Drama'],2015],
 ['08','Pepper-s-Birthday-Party','Sinh nhật của Pepper','Ngày sinh nhật đến cùng những người bạn và một bất ngờ mang đậm màu sắc xứ Hereva.',['Fantasy','Comedy'],2015]
];
const manifest=[];
for(const [number,codename,title,description,genres,year] of episodes){
 const slug=`pepper-carrot-${number}`,source=`https://www.peppercarrot.com/en/webcomic/ep${number}_${codename}.html`,rightsSource=source.replace('/webcomic/','/webcomic-sources/');
 const response=await fetch(source);if(!response.ok)throw new Error(`${response.status} ${source}`);const html=await response.text();
 const rights=await (await fetch(rightsSource)).text();if(!/creativecommons.org\/licenses\/by\/4.0/.test(rights))throw new Error(`License not verified for ${slug}`);
 const urls=[...new Set([...html.matchAll(/(?:src|href)=["']([^"']+\.jpg)["']/g)].map(match=>new URL(match[1],source).href).filter(url=>url.includes('/low-res/')&&new RegExp(`_E${number}P\\d+\\.jpg$`).test(url)))].sort();
 if(!urls.length)throw new Error(`No pages found for ${slug}`);
 const folder=path.resolve('.data/content',slug);mkdirSync(folder,{recursive:true});mkdirSync('../frontend/public/assets/covers',{recursive:true});mkdirSync('../frontend/public/assets/banners',{recursive:true});
 const pages=[];
 for(let index=0;index<urls.length;index++){const relative=`${slug}/${index+1}.webp`,target=path.resolve('.data/content',relative);if(!existsSync(target)){const image=await fetch(urls[index]);if(!image.ok)throw new Error(`Image failed: ${urls[index]}`);await sharp(Buffer.from(await image.arrayBuffer())).resize({width:1400,withoutEnlargement:true}).webp({quality:88}).toFile(target);}pages.push(relative);}
 const coverUrl=`https://www.peppercarrot.com/0_sources/ep${number}_${codename}/low-res/en_Pepper-and-Carrot_by-David-Revoy_E${number}.jpg`;
 const coverResponse=await fetch(coverUrl);if(!coverResponse.ok)throw new Error(`Cover failed ${coverUrl}`);
 const coverBytes=Buffer.from(await coverResponse.arrayBuffer());
 writeFileSync(path.join(folder,'cover-original.jpg'),coverBytes);
 const dimensions=await sharp(coverBytes).metadata();
 const artwork=await sharp(coverBytes).extract({left:0,top:0,width:dimensions.width,height:Math.floor(dimensions.height*.82)}).toBuffer();
 await sharp(artwork).resize(600,900,{fit:'cover',position:'attention'}).webp({quality:90}).toFile(`../frontend/public/assets/covers/${slug}.webp`);
 await sharp(artwork).resize(1600,850,{fit:'cover',position:'attention'}).webp({quality:85}).toFile(`../frontend/public/assets/banners/${slug}.webp`);
 writeFileSync(path.join(folder,'source.html'),rights);
 manifest.push({title,originalTitle:`Pepper&Carrot — Episode ${number}`,slug,author:'David Revoy',artist:'David Revoy',publisher:'Pepper&Carrot',genres,format:'Comic',description,introduction:`Tập ${Number(number)} trong loạt truyện Pepper&Carrot. Nội dung đọc bằng tiếng Anh; tên và phần giới thiệu tiếng Việt do COMIX biên tập. Tác phẩm được đọc miễn phí tại nguồn. Giá thuê chỉ phục vụ mô phỏng ví và hoàn tiền.`,year,status:'completed',cover:`/assets/covers/${slug}.webp`,banner:`/assets/banners/${slug}.webp`,price:30000+Number(number)*2000,days:7,refundRate:.8,penaltyRate:.1,access:Number(number)<=2?'free':'rentable',license:{name:'CC BY 4.0',url:'https://creativecommons.org/licenses/by/4.0/',source,attribution:'Art & scenario: David Revoy. English proofreading and Hereva contributors: see original source and credits retained on the final page. Covers/banner cropped and resized; story pages resized to WebP. No story or dialogue changes. Not endorsed by the author.',verified:true},featured:Number(number)<=4,hidden:false,pages});
 console.log(`${slug}: ${pages.length} pages, CC BY 4.0 verified`);
}
mkdirSync('content',{recursive:true});writeFileSync('content/catalog.json',JSON.stringify(manifest,null,2));console.log(`Imported ${manifest.length} episodes of ONE series. Not ${manifest.length} independent series.`);
