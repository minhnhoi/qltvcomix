import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import sharp from 'sharp';
const evidencePath=fileURLToPath(new URL('../content/cover-sources.json',import.meta.url));
const checksum=buffer=>createHash('sha256').update(buffer).digest('hex');
// Restore a verified edition cover. Never replace real artwork with a generated template.
export async function createLibraryCover(book,_index,frontend){
 const slug=`pg-${book.gutenberg_id}`,sources=JSON.parse(readFileSync(evidencePath,'utf8')),source=sources[slug];
 if(!source?.sha256||!source.imageUrl)throw Error(`No verified cover source for ${slug}. Resolve the edition before publishing.`);
 const folder=path.join(frontend,'library'),target=path.join(folder,slug+'.webp');mkdirSync(folder,{recursive:true});
 if(existsSync(target)&&checksum(readFileSync(target))===source.sha256)return;
 const response=await fetch(source.imageUrl,{signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error(`Cover HTTP ${response.status}: ${slug}`);
 const image=await sharp(Buffer.from(await response.arrayBuffer())).resize({width:600,height:1000,fit:'inside',withoutEnlargement:true}).webp({quality:88}).toBuffer();
 if(checksum(image)!==source.sha256)throw Error(`Source cover changed for ${slug}; review the source before updating its checksum.`);
 writeFileSync(target,image);
}
