import {Fragment,type ReactNode} from 'react';
import type {Book} from './types';

function inline(text:string):ReactNode[]{return text.split(/(_[^_\n]+_|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g).map((part,index)=>part.startsWith('**')&&part.endsWith('**')?<strong key={index}>{part.slice(2,-2)}</strong>:((part.startsWith('_')&&part.endsWith('_'))||(part.startsWith('*')&&part.endsWith('*')))?<em key={index}>{part.slice(1,-1)}</em>:<Fragment key={index}>{part}</Fragment>);}
export function BookProse({text,book}:{text:string;book:Book}){
 let afterHeading=false;
 return <div className={`book-prose ${book.format==='Poetry'?'is-verse':''}`} lang={book.language||'en'}>{text.replace(/\r/g,'').split(/\n\s*\n/).filter(part=>part.trim()).map((raw,index)=>{
  const paragraph=raw.trim();
  const heading=paragraph.length<120&&(/^(?:chapter|book|part|volume|act|scene|canto)\s+[\divxlcdm]+\b/i.test(paragraph)||/^[IVXLCDM]+\.?$/.test(paragraph)||(/^[A-Z\s\d.,:;!?“”'’—–\-]+$/.test(paragraph)&&/[A-Z]{3}/.test(paragraph)));
  if(heading){afterHeading=true;return <h3 className="print-chapter" key={index}>{inline(paragraph)}</h3>;}
  if(/^\[Illustration\b/i.test(paragraph))return <p className="print-caption" key={index}>{inline(paragraph)}</p>;
  const drop=afterHeading&&paragraph.length>120&&/^[A-Z]/.test(paragraph)&&book.format!=='Poetry';afterHeading=false;
  return <p key={index} className={drop?'print-dropcap':undefined}>{inline(paragraph)}</p>;
 })}</div>;
}
