import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {BookOpen,Expand,LoaderCircle} from 'lucide-react';
import {useBookFlight} from './book-flight';
import {useReading} from './book-reading-context';
import {readPage} from './reader-api';
import {BookProse} from './book-prose';
import {ErrorState} from './ui';

export function useBookPage(page:number){const {data}=useReading();const image=data.chapter.kind!=='text';return useQuery<Blob|{text:string;page:number}>({queryKey:[image?'reader-image':'book-text',data.chapter._id,page],queryFn:async({signal})=>image?await readPage<Blob>(data,page,true,signal):await readPage<{text:string;page:number}>(data,page,false,signal),staleTime:Infinity,gcTime:120000,retry:1});}
export function PagePayload({page,fit=false}:{page:number;fit?:boolean}){
 const {data}=useReading(),query=useBookPage(page),[src,setSrc]=useState(''),copy=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!(query.data instanceof Blob))return;const url=URL.createObjectURL(query.data);setSrc(url);return()=>URL.revokeObjectURL(url);},[query.data]);
 useLayoutEffect(()=>{
  if(!fit||!copy.current||!query.data||query.data instanceof Blob)return;
  const element=copy.current;let frame=0,alive=true;
  const size=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
   if(!alive||!element.parentElement||element.parentElement.clientHeight<40)return;
   const available=element.parentElement.clientHeight;let low=6,high=17;
   for(let i=0;i<7;i++){const mid=(low+high)/2;element.style.fontSize=`${mid}px`;if(element.scrollHeight>available-2)high=mid;else low=mid;}
   element.style.fontSize=`${low}px`;
  });};
  const observer=new ResizeObserver(size);observer.observe(element.parentElement!);void document.fonts.ready.then(size);size();
  return()=>{alive=false;cancelAnimationFrame(frame);observer.disconnect();};
 },[fit,query.data]);
 if(query.isError)return <ErrorState error={query.error} retry={()=>query.refetch()}/>;
 if(query.isPending)return <div className="book-page-loading"><LoaderCircle size={20} className="spin"/><span>Đang mở trang {page}…</span></div>;
 if(data.chapter.kind!=='text')return src?<div className="reader-pages book-image-page"><img src={src} alt={`${data.book.title} — trang ${page}`} draggable="false"/></div>:<div className="book-page-loading">Đang chuẩn bị trang ảnh…</div>;
 return <div ref={copy} className="text-page book-page-copy"><BookProse text={(query.data as {text:string}).text} book={data.book}/></div>;
}

export function BookLeaf({page}:{page:number}){
 const {data,currentPage,focusPage}=useReading(),leaf=useRef<HTMLElement>(null);
 return <article ref={leaf} className={`book-leaf-inner ${page%2?'is-recto':'is-verso'} ${currentPage===page?'is-current':''}`} data-source-page={page} aria-label={`Trang ${page}`}>
  <header className="book-running-head"><span>{data.book.title}</span><button type="button" className="leaf-focus-button" aria-label={`Phóng to trang ${page}`} onClick={event=>{event.stopPropagation();focusPage(page,leaf.current||undefined);}}><Expand size={14}/></button></header>
  <div className={`book-leaf-body ${data.chapter.kind==='text'?'is-text':'is-image'}`}><PagePayload page={page} fit/></div>
  <footer className="book-folio"><span>COMIX / {data.preview?'BẢN ĐỌC THỬ':'KHÔNG GIAN ĐỌC'}</span><b>{page}</b></footer><span className="book-paper-grain" aria-hidden="true"/>
 </article>;
}

export function BookFrontCover(){const {data,openBook,ready}=useReading(),{flyingBookId}=useBookFlight();return <button type="button" className="book-front-cover" onClick={openBook} aria-label={`Mở sách ${data.book.title}`}><img data-book-arrival={ready?data.book._id:undefined} className={flyingBookId===data.book._id?'cover-is-arriving':''} src={data.book.cover} alt={`Bìa ${data.book.title}`} draggable="false"/><span className="book-cover-sheen"/><span className="book-open-label"><BookOpen size={17}/>Chạm để mở sách</span></button>;}
export function BookInsideCover(){const {data}=useReading();return <div className="book-inside-cover"><BookOpen size={30} strokeWidth={1.3}/><span className="eyebrow">THE READING ROOM</span><h2>{data.book.title}</h2><p>{data.book.author}</p><span className="inside-rule"/><small>Bản đọc điện tử · {data.book.language==='vi'?'Tiếng Việt':'Tiếng Anh'}<br/>Dàn chữ và số trang trong ứng dụng.</small><span className="text-link">Kéo góc giấy để lật trang.</span></div>;}
export function BookBackCover(){const {data}=useReading();return <div className="book-back-cover"><BookOpen size={32}/><strong>{data.preview?'Một khởi đầu vừa đủ.':'Một câu chuyện ở lại.'}</strong><p>{data.preview?'Phần trích đọc kết thúc tại đây. Ghé trang sách để tìm hiểu câu chuyện.':data.book.title}</p><small>{data.book.author}<br/>{data.book.license.name}</small></div>;}
