import {useState,useEffect} from 'react';
import {Link,useNavigate} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {motion,AnimatePresence,useReducedMotion} from 'motion/react';
import {ArrowLeft,ChevronLeft,ChevronRight,Type,BookOpen} from 'lucide-react';
import {get,api} from '../api';
import type {Reader} from '../types';
import {useAuth} from '../state';
import {ErrorState,Empty} from '../ui';
import {readPage} from '../reader-api';
import {BookProse} from '../book-prose';

export default function TextReader({data,startPage,onBook}:{data:Reader;startPage?:number;onBook:(page:number)=>void}){
 const navigate=useNavigate(),user=useAuth(state=>state.user),reduced=useReducedMotion();
 const [page,setPage]=useState(Math.max(1,Math.min(startPage||(data.preview?1:data.progress?.page)||1,data.pages.length))),[fontSize,setFontSize]=useState(20);
 const content=useQuery({queryKey:['text-page',data.chapter._id,page,data.pages[page-1]?.url],queryFn:({signal})=>readPage<{text:string;page:number}>(data,page,false,signal)});
 useEffect(()=>{window.scrollTo({top:0,behavior:'instant'});},[page]);
 useEffect(()=>{if(!user||data.preview)return;const timer=setTimeout(()=>{void api.put('/reader/progress',{book:data.book._id,chapter:data.chapter._id,page,mode:'paged'}).catch(()=>{});},600);return()=>clearTimeout(timer);},[page,user,data.preview,data.book._id,data.chapter._id]);
 useEffect(()=>{const handler=(event:KeyboardEvent)=>{if(['INPUT','SELECT','TEXTAREA'].includes((event.target as HTMLElement).tagName))return;if(event.key==='ArrowRight')setPage(current=>Math.min(data.pages.length,current+1));if(event.key==='ArrowLeft')setPage(current=>Math.max(1,current-1));};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);},[data.pages.length]);
 return <div className="reader text-reader"><header className="reader-toolbar"><Link className="reader-back" to={`/books/${data.book.slug}`}><ArrowLeft size={18}/><span>{data.book.title}</span></Link><span className="eyebrow">{data.preview?'ĐỌC THỬ':'KHÔNG GIAN ĐỌC'}</span><div className="reader-tools"><button className="linear-book-return" onClick={()=>onBook(page)} aria-label="Xem sách lật"><BookOpen size={17}/><span>Xem sách lật</span></button><button className="icon-button" aria-label="Giảm cỡ chữ" disabled={fontSize<=16} onClick={()=>setFontSize(size=>size-2)}><Type size={15}/></button><button className="icon-button" aria-label="Tăng cỡ chữ" disabled={fontSize>=30} onClick={()=>setFontSize(size=>size+2)}><Type size={22}/></button></div></header>{data.preview&&<div className="preview-strip"><BookOpen size={14}/><span>5 trang đầu miễn phí · {data.totalPages} trang trong ấn bản này</span><Link to={`/books/${data.book.slug}`}>Xem sách<ChevronRight size={11}/></Link></div>}
 <main className="reader-content"><AnimatePresence mode="wait"><motion.article key={page} className="text-page" style={{fontSize}} initial={reduced?false:{opacity:0,x:20,rotateY:3}} animate={{opacity:1,x:0,rotateY:0}} exit={reduced?{opacity:1}:{opacity:0,x:-15}} transition={{duration:.23}}><div className="text-page-head"><span>{data.book.title}</span><span>{page} / {data.pages.length}</span></div>{content.isPending?<Empty title="Đang mở trang..." text=""/>:content.isError?<ErrorState error={content.error} retry={()=>content.refetch()}/>:<BookProse text={content.data.text} book={data.book}/>}</motion.article></AnimatePresence></main>
 {data.preview&&page===data.pages.length&&<section className="preview-finish"><p className="eyebrow">A STORY WORTH CONTINUING?</p><h2>Những trang tiếp theo<br/><em>đang chờ bạn.</em></h2><p>Bạn đã đọc hết phần xem thử. Trở lại trang sách để xem lựa chọn mở quyền đọc.</p><Link className="button" to={`/books/${data.book.slug}`}>Tiếp tục câu chuyện<ChevronRight size={17}/></Link></section>}
 <nav className="reader-bottom" aria-label="Điều hướng trang"><Link to={`/books/${data.book.slug}`} className="icon-button" aria-label="Trở về trang sách"><ArrowLeft size={17}/></Link><span>{data.book.author}</span><div className="reader-page-controls"><button className="icon-button" aria-label="Trang trước" disabled={page<=1} onClick={()=>setPage(current=>current-1)}><ChevronLeft size={20}/></button><select aria-label="Chọn trang" value={page} onChange={event=>setPage(Number(event.target.value))}>{data.pages.map(item=><option key={item.page} value={item.page}>Trang {item.page} / {data.pages.length}</option>)}</select><button className="icon-button" aria-label="Trang sau" disabled={page>=data.pages.length} onClick={()=>setPage(current=>current+1)}><ChevronRight size={20}/></button></div><span>{data.preview?'Bản đọc thử':'Dấu trang được đồng bộ'}</span></nav></div>;
}

