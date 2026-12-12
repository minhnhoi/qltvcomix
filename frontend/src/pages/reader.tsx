import {useEffect,useRef,useState} from 'react';
import {Link,useNavigate,useParams,useLocation} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {useReducedMotion} from 'motion/react';
import {ArrowLeft,ChevronLeft,ChevronRight,Maximize,Minimize,Rows3,Columns2,Sun,ZoomIn,ZoomOut,BookOpen} from 'lucide-react';
import {api,get,errorMessage} from '../api';
import {useAuth,useToast} from '../state';
import type {Reader as ReaderData} from '../types';
import TextReader from './text-reader';
import BookReader from './book-reader';
import {ReaderImage} from '../reader-api';
import {ErrorState,Empty,Toast} from '../ui';
import {RentalCountdown} from '../rental-countdown';
import {useServerNow} from '../server-clock';

export default function Reader(){
 const preview=useLocation().pathname.startsWith('/preview/'),{bookId,chapterId}=useParams();
 const user=useAuth(state=>state.user),ready=useAuth(state=>state.ready);
 const query=useQuery({queryKey:['reader',bookId,chapterId,!!user,preview],queryFn:()=>get<ReaderData>(preview?`/preview/${bookId}`:`/reader/${bookId}/${chapterId}`),enabled:preview||ready,refetchInterval:preview?false:300000,refetchOnWindowFocus:!preview});
 if(query.isError)return <div className="reader"><Link className="back-link container" to="/discover"><ArrowLeft size={18}/>Trở lại thư viện</Link><ErrorState error={query.error} retry={()=>query.refetch()}/></div>;
 if(!query.data)return <div className="reader"><Empty title="Đang mở những trang sách..."/></div>;
 if(!query.data.pages.length)return <Empty title="Chưa có trang đọc" text="Vui lòng trở lại trang sách để xem thông tin nội dung."/>;
 const key=`${query.data.chapter._id}-${preview}`;
 return <ReadingSession key={key} data={query.data} onRefresh={()=>{void query.refetch();}}/>;
}

function ReadingSession({data,onRefresh}:{data:ReaderData;onRefresh:()=>void}){
 const now=useServerNow(!!data.rental);
 const expired=!!data.rental&&Date.parse(data.rental.expiresAt)<=now;
 const session=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const root=session.current;if(!root||!data.rental)return;
  let toolbar:HTMLElement|null=null;
  const measure=()=>root.style.setProperty('--reader-toolbar-height',`${toolbar?.getBoundingClientRect().height||0}px`);
  const resize=new ResizeObserver(measure);
  const observe=()=>{resize.disconnect();toolbar=root.querySelector<HTMLElement>('.reader-toolbar');if(toolbar)resize.observe(toolbar);measure();};
  const changes=new MutationObserver(observe);changes.observe(root,{childList:true});observe();
  return()=>{changes.disconnect();resize.disconnect();};
 },[data.rental?._id,expired]);
 return <div ref={session} className={data.rental?'rental-reading-session':undefined}>{data.rental&&<aside className="reader-rental-banner"><RentalCountdown rental={data.rental} compact/><Link className="text-link" to="/account/library">Quản lý đơn thuê<ChevronRight size={16}/></Link></aside>}{expired?<div className="reader-rental-expired"><Empty title="Thời hạn thuê đã kết thúc" text="Quyền đọc theo đơn thuê này đã kết thúc. Bạn có thể trả quyền truy cập để hoàn tất đơn, hoặc kiểm tra lại nếu vừa mua sách."><Link className="button" to="/account/library">Trả quyền truy cập<ArrowLeft size={16}/></Link><Link className="button secondary" to={`/books/${data.book.slug}`}>Về trang sách</Link><button className="text-link" onClick={onRefresh}>Kiểm tra lại quyền đọc</button></Empty></div>:<ReaderModes data={data}/>}</div>;
}

function ReaderModes({data}:{data:ReaderData}){
 const [linear,setLinear]=useState(false),[startPage,setStartPage]=useState<number>();
 const change=(value:boolean,page:number)=>{setStartPage(page);setLinear(value);};
 if(!linear)return <BookReader data={data} startPage={startPage} onLinear={page=>change(true,page)}/>;
 return data.chapter.kind==='text'?<TextReader data={data} startPage={startPage} onBook={page=>change(false,page)}/>:<ComicReader data={data} startPage={startPage} onBook={page=>change(false,page)}/>;
}
function ComicReader({data,startPage,onBook}:{data:ReaderData;startPage?:number;onBook:(page:number)=>void}){
 const navigate=useNavigate(),user=useAuth(state=>state.user),notify=useToast(state=>state.notify),reduced=useReducedMotion();
 const progress=!data.preview&&data.progress?.chapter===data.chapter._id?data.progress:undefined;
 const initialPage=Math.max(1,Math.min(startPage||progress?.page||1,data.pages.length));
 const [mode,setMode]=useState<'vertical'|'paged'>(startPage?'vertical':progress?.mode||'vertical'),[page,setPage]=useState(initialPage),[zoom,setZoom]=useState(1),[brightness,setBrightness]=useState(1),[fullscreen,setFullscreen]=useState(false);
 const pageRefs=useRef(new Map<number,HTMLDivElement>()),latestMode=useRef(mode),toolbar=useRef<HTMLElement>(null);
 latestMode.current=mode;
 const currentIndex=data.chapters.findIndex(chapter=>chapter._id===data.chapter._id);
 useEffect(()=>{if(initialPage>1&&(startPage||progress?.mode!=='paged'))pageRefs.current.get(initialPage)?.scrollIntoView({behavior:'instant'});},[]);
 useEffect(()=>{
  if(mode!=='vertical')return;
  const update=()=>{
   if(latestMode.current!=='vertical')return;
   const anchor=(toolbar.current?.getBoundingClientRect().bottom||76)+12;
   // Read the current geometry of all pages, rather than only the observer's
   // changed entries. Image loading must not advance the selected page.
   const visible=[...pageRefs.current.entries()].map(([number,node])=>({number,rect:node.getBoundingClientRect()})).filter(item=>item.rect.bottom>anchor&&item.rect.top<innerHeight).sort((a,b)=>a.number-b.number);
   const current=visible.find(item=>item.rect.top<=anchor)||visible[0];
   if(current)setPage(current.number);
  };
  const observer=new IntersectionObserver(update,{rootMargin:'-80px 0px -35% 0px',threshold:[0,.1,.5,1]});
  for(const node of pageRefs.current.values())observer.observe(node);
  let frame=0;const scroll=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(update);};
  window.addEventListener('scroll',scroll,{passive:true});
  return()=>{observer.disconnect();window.removeEventListener('scroll',scroll);cancelAnimationFrame(frame);};
 },[mode,data.chapter._id]);
 useEffect(()=>{if(!user||data.preview)return;const timer=setTimeout(()=>{void api.put('/reader/progress',{book:data.book._id,chapter:data.chapter._id,page,mode}).catch(error=>notify(errorMessage(error),'error'));},700);return()=>clearTimeout(timer);},[page,mode,user,data.preview,data.book._id,data.chapter._id,notify]);
 useEffect(()=>{const handler=(event:KeyboardEvent)=>{if(mode!=='paged'||['INPUT','SELECT','TEXTAREA','BUTTON'].includes((event.target as HTMLElement).tagName))return;if(['ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();setPage(value=>Math.max(1,Math.min(data.pages.length,value+(event.key==='ArrowRight'?1:-1))));}};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);},[mode,data.pages.length]);
 useEffect(()=>{const changed=()=>setFullscreen(!!document.fullscreenElement);document.addEventListener('fullscreenchange',changed);return()=>document.removeEventListener('fullscreenchange',changed);},[]);
 async function toggleFullscreen(){try{document.fullscreenElement?await document.exitFullscreen():await document.documentElement.requestFullscreen();}catch{notify('Trình duyệt chưa hỗ trợ toàn màn hình.','error');}}
 function goToPage(value:number){const next=Math.max(1,Math.min(data.pages.length,value));setPage(next);if(mode==='vertical')pageRefs.current.get(next)?.scrollIntoView({behavior:reduced?'instant':'smooth'});}
 function changeMode(value:'vertical'|'paged'){latestMode.current=value;setMode(value);if(value==='paged')window.scrollTo({top:0,behavior:'instant'});else requestAnimationFrame(()=>pageRefs.current.get(page)?.scrollIntoView({behavior:'instant'}));}
 return <div className="reader"><header ref={toolbar} className="reader-toolbar"><Link to={`/books/${data.book.slug}`} className="reader-back"><ArrowLeft size={19}/><span>{data.book.title}</span></Link><select aria-label="Chọn chương" value={data.chapter._id} disabled={!!data.preview} onChange={event=>navigate(`/read/${data.book._id}/${event.target.value}`)}>{data.chapters.map(chapter=><option value={chapter._id} key={chapter._id}>{chapter.number}. {chapter.title}</option>)}</select><div className="reader-tools"><button className="linear-book-return" onClick={()=>onBook(page)} aria-label="Xem sách lật"><BookOpen size={17}/><span>Xem sách lật</span></button><button className="icon-button" aria-label="Đọc dọc" aria-pressed={mode==='vertical'} onClick={()=>changeMode('vertical')}><Rows3 size={19}/></button><button className="icon-button" aria-label="Đọc từng trang" aria-pressed={mode==='paged'} onClick={()=>changeMode('paged')}><Columns2 size={19}/></button><button className="icon-button" aria-label="Thu nhỏ" disabled={zoom<=.6} onClick={()=>setZoom(value=>Math.max(.6,value-.1))}><ZoomOut size={19}/></button><span>{Math.round(zoom*100)}%</span><button className="icon-button" aria-label="Phóng to" disabled={zoom>=1.8} onClick={()=>setZoom(value=>Math.min(1.8,value+.1))}><ZoomIn size={19}/></button><label className="brightness"><Sun size={18}/><input type="range" min="0.35" max="1" step=".05" aria-label="Độ sáng trang truyện" value={brightness} onChange={event=>setBrightness(Number(event.target.value))}/></label><button className="icon-button" aria-label={fullscreen?'Thoát toàn màn hình':'Toàn màn hình'} onClick={toggleFullscreen}>{fullscreen?<Minimize size={19}/>:<Maximize size={19}/>}</button></div></header>
 {data.preview&&<div className="preview-strip"><BookOpen size={15}/><span>Đang đọc thử {data.pages.length} trang đầu</span><Link to={`/books/${data.book.slug}`}>Xem lựa chọn mở quyền đọc<ChevronRight size={14}/></Link></div>}
 <main className={`reader-content ${mode}`} style={{filter:`brightness(${brightness})`}}><div className="reader-pages" style={{width:`${850*zoom}px`,maxWidth:'100%'}}>{mode==='vertical'?data.pages.map(item=><ReaderImage key={item.page} data={data} page={item.page} onVisible={node=>{if(node)pageRefs.current.set(item.page,node);else pageRefs.current.delete(item.page);}}/>):<ReaderImage key={`${data.chapter._id}-${page}`} data={data} page={page}/>}</div></main>
 {data.preview&&page===data.pages.length&&<section className="preview-finish"><h2>Câu chuyện còn ở phía trước.</h2><p>Bạn đã đọc hết phần xem thử. Trở lại trang sách để tiếp tục.</p><Link className="button" to={`/books/${data.book.slug}`}>Xem trang sách<ChevronRight size={17}/></Link></section>}
 <div className="reader-credit"><p>{data.book.license.attribution}</p><a href={data.book.license.source} target="_blank" rel="noreferrer">{data.book.author} · {data.book.license.name} · Nguồn gốc</a>{!user&&<Link to="/login">Đăng nhập để đồng bộ dấu trang</Link>}</div>
 <nav className="reader-bottom" aria-label="Điều hướng trang"><button className="icon-button" aria-label="Chương trước" disabled={!!data.preview||currentIndex<=0} onClick={()=>navigate(`/read/${data.book._id}/${data.chapters[currentIndex-1]._id}`)}><ChevronLeft size={19}/></button><span>Chương {data.chapter.number}</span><div className="reader-page-controls"><button className="icon-button" aria-label="Trang trước" disabled={page<=1} onClick={()=>goToPage(page-1)}><ChevronLeft size={20}/></button><select aria-label="Chọn trang" value={page} onChange={event=>goToPage(Number(event.target.value))}>{data.pages.map(item=><option key={item.page} value={item.page}>Trang {item.page} / {data.pages.length}</option>)}</select><button className="icon-button" aria-label="Trang sau" disabled={page>=data.pages.length} onClick={()=>goToPage(page+1)}><ChevronRight size={20}/></button></div><span>{data.preview?'Đọc thử':user?'Đồng bộ dấu trang':'Đọc tự do'}</span><button className="icon-button" aria-label="Chương tiếp" disabled={!!data.preview||currentIndex<0||currentIndex>=data.chapters.length-1} onClick={()=>navigate(`/read/${data.book._id}/${data.chapters[currentIndex+1]._id}`)}><ChevronRight size={19}/></button></nav><Toast/></div>;
}
