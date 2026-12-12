import {existsSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {backendRoot} from './paths.js';
const sources:Record<string,{sha256?:string;edition?:string;work?:string;source?:string;relation?:string}>={};
for(const name of ['cover-sources.json','vietnamese-cover-sources.json']){
 const filename=path.join(backendRoot,'content',name);
 if(existsSync(filename))Object.assign(sources,JSON.parse(readFileSync(filename,'utf8')));
}
export function coverMetadata(slug:string){const item=sources[slug];return item?.sha256?{coverSource:item.edition||item.work||item.source,coverNote:item.relation||'Bìa của một ấn bản cùng tác phẩm. Bản văn và phân trang đọc theo nguồn được ghi bên dưới.'}:{};}
