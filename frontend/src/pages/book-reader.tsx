import {useCallback,useEffect,useMemo,useRef,useState,type CSSProperties,type PointerEvent} from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import HTMLFlipBook,{type BookSnapshot,type FlipBookHandle,type PageFlip} from '@gullabs/react-flipbook';
import '@gullabs/flipbook-core/style.css';
import {motion,useReducedMotion} from 'motion/react';
import {ArrowLeft,ArrowUpRight,BookOpen,BookmarkCheck,ChevronLeft,ChevronRight,Columns2,Expand,Hand,Maximize,Minimize,Rows3,ShieldCheck} from 'lucide-react';
import {api} from '../api';
import {useAuth} from '../state';
import {useBookFlight} from '../book-flight';
import {ReadingContext} from '../book-reading-context';
import {BookBackCover,BookFrontCover,BookInsideCover,BookLeaf} from '../book-leaf';
import {LiftedPage,type FocusedPage,type PageOrigin} from '../lifted-page';
import type {Reader} from '../types';

export default function BookReader({data,onLinear,startPage}:{data:Reader;onLinear:(page:number)=>void;startPage?:number}){
 const user=useAuth(state=>state.user),navigate=useNavigate(),location=useLocation(),reduced=useReducedMotion(),{flyingBookId}=useBookFlight();
 const restored=!data.preview&&data.progress?.chapter===data.chapter._id?data.progress.page:1;
 const initialSource=useRef(Math.max(1,Math.min(startPage||restored||1,data.pages.length))).current;
 const intro=useRef(initialSource===1||!!location.state?.bookArrival).current;
 const [page,setPage]=useState(initialSource),[phase,setPhase]=useState<'closed'|'opening'|'open'>(intro?'closed':'open'),[busy,setBusy]=useState(false),[ready,setReady]=useState(0),[orientation,setOrientation]=useState<'portrait'|'landscape'>('landscape'),[closedShift,setClosedShift]=useState(0),[focused,setFocused]=useState<FocusedPage|null>(null),[fullscreen,setFullscreen]=useState(false),[saving,setSaving]=useState<'saved'|'saving'|'error'>('saved');
 const engine=useRef<FlipBookHandle|null>(null),stage=useRef<HTMLElement>(null),turning=useRef(false),pageRef=useRef(page),wanted=useRef(page),openedEngine=useRef<PageFlip|null>(null),phaseRef=useRef(phase),visible=useRef<number[]>([]),initialLeaf=useRef(intro?0:initialSource+1).current;
 const gesture=useRef<{id:number;page:number;node:HTMLElement;x:number;y:number;moved:boolean}|null>(null);
 const touchGesture=useRef<{id:number;page:number;x:number;y:number;width:number;left:number;right:number;started:number}|null>(null);
 pageRef.current=page;phaseRef.current=phase;
 const currentChapter=data.chapters.findIndex(chapter=>chapter._id===data.chapter._id);
 const total=data.pages.length;
 function selectSource(next:number,animate=true){
  next=Math.max(1,Math.min(total,next));wanted.current=next;
  const handle=engine.current;if(!handle?.pageFlip())return;
  const leaf=next+1;
  if(visible.current.includes(leaf)){pageRef.current=next;setPage(next);if(phaseRef.current==='closed')setPhase('open');return;}
  if(turning.current)handle.cancelTurn();
  if(phaseRef.current==='closed'){setPhase('opening');phaseRef.current='opening';}
  const accepted=animate&&!reduced?handle.flipToPage(leaf):handle.turnToPage(leaf);
  if(!accepted)handle.turnToPage(leaf);
 }
 function openBook(){
  if(!engine.current?.pageFlip())return;
  openedEngine.current=engine.current.pageFlip();
  if(phaseRef.current==='closed')selectSource(initialSource,true);
 }
 const sync=useCallback((snapshot:BookSnapshot)=>{
  visible.current=snapshot.visiblePages;
  setOrientation(snapshot.orientation);
  const sourcePages=snapshot.visiblePages.map(index=>index-1).filter(index=>index>=1&&index<=total);
  if(sourcePages.length){const selected=sourcePages.includes(wanted.current)?wanted.current:sourcePages[0];wanted.current=selected;pageRef.current=selected;setPage(selected);if(!turning.current){phaseRef.current='open';setPhase('open');}}
  else if(snapshot.page===0){phaseRef.current='closed';setPhase('closed');}
  else if(snapshot.page>total){pageRef.current=total;setPage(total);}
 },[total]);
 const loaded=useCallback((snapshot:BookSnapshot)=>{
  sync(snapshot);
  requestAnimationFrame(()=>{
   const api=engine.current?.pageFlip();if(!api)return;
   setClosedShift(snapshot.orientation==='portrait'?0:api.getBoundsRect().pageWidth/2);
   setReady(value=>value+1);
  });
 },[sync]);
 useEffect(()=>{
  if(!ready||flyingBookId===data.book._id)return;
  const api=engine.current?.pageFlip();if(!api||openedEngine.current===api)return;
  const timer=setTimeout(()=>{if(engine.current?.pageFlip()!==api)return;openedEngine.current=api;if(intro&&phaseRef.current==='closed')openBook();},reduced?0:120);
  return()=>clearTimeout(timer);
 },[ready,flyingBookId,data.book._id,reduced,intro]);
 useEffect(()=>{
  if(!stage.current)return;
  let frame=0;const observer=new ResizeObserver(()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const api=engine.current?.pageFlip();if(api)setClosedShift(api.getOrientation()==='portrait'?0:api.getBoundsRect().pageWidth/2);});});observer.observe(stage.current);
  return()=>{observer.disconnect();cancelAnimationFrame(frame);};
 },[]);
 useEffect(()=>{
  if(!user||data.preview||phase!=='open')return;
  setSaving('saving');const controller=new AbortController();const timer=setTimeout(()=>{void api.put('/reader/progress',{book:data.book._id,chapter:data.chapter._id,page,mode:'paged'},{signal:controller.signal}).then(()=>setSaving('saved')).catch(error=>{if(error.code!=='ERR_CANCELED')setSaving('error');});},600);
  return()=>{clearTimeout(timer);controller.abort();};
 },[user,data.preview,data.book._id,data.chapter._id,page,phase]);
 useEffect(()=>{
  if(focused)return;
  const keyboard=(event:KeyboardEvent)=>{if(['INPUT','SELECT','TEXTAREA','BUTTON'].includes((event.target as HTMLElement).tagName)||event.ctrlKey||event.altKey||event.metaKey||turning.current)return;if(event.key==='ArrowRight'&&pageRef.current<total){event.preventDefault();selectSource(pageRef.current+1);}if(event.key==='ArrowLeft'&&pageRef.current>1){event.preventDefault();selectSource(pageRef.current-1);}if(event.key==='Home'){event.preventDefault();selectSource(1);}if(event.key==='End'){event.preventDefault();selectSource(total);}};
  window.addEventListener('keydown',keyboard);return()=>window.removeEventListener('keydown',keyboard);
 },[focused,total,reduced]);
 useEffect(()=>{const changed=()=>setFullscreen(!!document.fullscreenElement);document.addEventListener('fullscreenchange',changed);return()=>document.removeEventListener('fullscreenchange',changed);},[]);
 function getOrigin(source:number,element?:HTMLElement):PageOrigin{
  const node=element||stage.current?.querySelector<HTMLElement>(`.book-leaf-inner[data-source-page="${source}"]`);
  const r=node?.getBoundingClientRect();if(r&&r.width>10&&r.height>10)return {left:r.left,top:r.top,width:r.width,height:r.height};
  const width=Math.min(360,innerWidth-48);return {left:(innerWidth-width)/2,top:Math.max(80,(innerHeight-width*1.5)/2),width,height:width*1.5};
 }
 function focusPage(source:number,element?:HTMLElement){if(turning.current)return;selectSource(source,false);setFocused({page:source,origin:getOrigin(source,element)});}
 // The curl engine captures the pointer on its host. Capture on the figure
 // preserves the originally pressed leaf even when pointerup is retargeted.
 function paperDown(event:PointerEvent<HTMLElement>){
  gesture.current=null;touchGesture.current=null;if(event.button!==0||!event.isPrimary||turning.current)return;
  const target=event.target as HTMLElement;if(target.closest('button,a,input,select'))return;
  const node=target.closest<HTMLElement>('[data-source-page]');if(!node)return;
  const r=node.getBoundingClientRect(),x=event.clientX-r.left,y=event.clientY-r.top;
  if(event.pointerType==='touch'&&orientation==='portrait')touchGesture.current={id:event.pointerId,page:Number(node.dataset.sourcePage),x:event.clientX,y:event.clientY,width:r.width,left:r.left,right:r.right,started:performance.now()};
  if((x<38||x>r.width-38)&&(y<60||y>r.height-60))return;
  gesture.current={id:event.pointerId,page:Number(node.dataset.sourcePage),node,x:event.clientX,y:event.clientY,moved:false};
 }
 function paperMove(event:PointerEvent<HTMLElement>){const g=gesture.current;if(g?.id===event.pointerId&&Math.hypot(event.clientX-g.x,event.clientY-g.y)>7)g.moved=true;}
 function paperUp(event:PointerEvent<HTMLElement>){
  const g=gesture.current,touch=touchGesture.current;gesture.current=null;touchGesture.current=null;
  if(touch?.id===event.pointerId){
   const dx=event.clientX-touch.x,dy=event.clientY-touch.y;
   // A portrait page's spine is at the screen edge. Complete deliberate slow
   // swipes released inside the screen; native quick flicks and full folds
   // still settle themselves. Use supported navigation, never engine internals.
   if(performance.now()-touch.started>250&&Math.abs(dx)>Math.max(48,touch.width*.28)&&Math.abs(dx)>Math.abs(dy)*1.6&&event.clientX>touch.left&&event.clientX<touch.right){
    const target=Math.max(1,Math.min(total,touch.page+(dx<0?1:-1)));
    requestAnimationFrame(()=>{if(pageRef.current===touch.page&&target!==touch.page)selectSource(target,true);});return;
   }
  }
  if(!g||g.id!==event.pointerId||g.moved||Math.hypot(event.clientX-g.x,event.clientY-g.y)>7)return;requestAnimationFrame(()=>focusPage(g.page,g.node));
 }
 function focusedNavigate(source:number){selectSource(source,false);setFocused(current=>current?{page:source,origin:current.origin}:null);requestAnimationFrame(()=>{setFocused(current=>current&&current.page===source?{...current,origin:getOrigin(source)}:current);});}
 async function toggleFullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{/* The standard layout remains usable when fullscreen is unavailable. */}}
 // Element identity is intentionally stable during folds. The binding mounts
 // only a small radius of real content, even for books with thousands of pages.
 const leaves=useMemo(()=>[
  <div key="cover" className="book-leaf book-hard-cover" data-density="hard"><BookFrontCover/></div>,
  <div key="inside" className="book-leaf"><BookInsideCover/></div>,
  ...data.pages.map(item=><div key={item.page} className="book-leaf" data-page-number={item.page}><BookLeaf page={item.page}/></div>),
  ...(data.pages.length%2===0?[<div key="endpaper" className="book-leaf"><BookInsideCover/></div>]:[]),
  <div key="back" className="book-leaf book-hard-cover" data-density="hard"><BookBackCover/></div>
 ],[data.chapter._id,data.pages.length]);
 return <ReadingContext.Provider value={{data,currentPage:page,ready:ready>0,turning,focusPage,openBook}}><div className={`reader book-reader book-phase-${phase}`} data-testid="book-reader" data-reading-source={page} data-turn-state={busy?'turning':'read'}>
  <header className="reader-toolbar book-reader-toolbar"><Link className="reader-back" to={`/books/${data.book.slug}`}><ArrowLeft size={18}/><span>{data.book.title}</span></Link><div className="book-toolbar-center"><BookOpen size={17}/><span>{data.preview?'BẢN ĐỌC THỬ':'BÀN ĐỌC CỦA BẠN'}</span></div><div className="reader-tools"><button type="button" className="icon-button" aria-label="Đọc dọc" onClick={()=>onLinear(page)}><Rows3 size={18}/></button><button type="button" className="icon-button" aria-label="Đọc từng trang" aria-pressed="true" onClick={openBook}><Columns2 size={18}/></button><button type="button" className="icon-button" aria-label="Phóng to trang đang chọn" onClick={()=>focusPage(page)} disabled={phase!=='open'}><Expand size={18}/></button><button type="button" className="icon-button" aria-label={fullscreen?'Thoát toàn màn hình':'Toàn màn hình'} onClick={toggleFullscreen}>{fullscreen?<Minimize size={18}/>:<Maximize size={18}/>}</button></div></header>
  {data.preview&&<div className="preview-strip book-preview-strip"><ShieldCheck size={14}/><span>{total} trang đầu miễn phí · Không cần tài khoản</span><Link to={`/books/${data.book.slug}`}>Xem sách<ArrowUpRight size={13}/></Link></div>}
  <main className="book-desk"><div className="book-desk-heading"><div><span className="eyebrow">A STORY, ONE PAGE AT A TIME</span><h1>{data.book.title}</h1><p>{data.book.author}</p></div><div className="book-desk-instructions"><Hand size={18}/><span>Kéo góc trang để lật.<br/><b>Chạm vào trang để đưa lên đọc rõ.</b></span></div></div>
   <motion.figure ref={stage} className={`book-volume is-${phase}`} data-orientation={orientation} onPointerDownCapture={paperDown} onPointerMoveCapture={paperMove} onPointerUpCapture={paperUp} onPointerCancelCapture={()=>{gesture.current=null;touchGesture.current=null;}} initial={reduced||flyingBookId===data.book._id?false:{opacity:0,y:55,rotateX:6,scale:.94}} animate={{opacity:1,y:phase==='open'?-5:0,rotateX:0,scale:1}} transition={reduced?{duration:0}:{type:'spring',stiffness:110,damping:22}} style={{'--closed-book-shift':`${-closedShift}px`} as CSSProperties}>
    <div className="book-table-shadow" aria-hidden="true"/><div className="book-edge-stack" aria-hidden="true"/>
    <HTMLFlipBook ref={engine} width={440} height={660} sizing="responsive" minWidth={230} maxWidth={460} minHeight={300} maxHeight={690} autoSize={false} className="book-engine" style={{width:'100%',height:'100%'}} initialPage={initialLeaf} hardCovers lazyRadius={3} pageBackground="#fffdf7" flippingTime={reduced?0:680} maxShadowOpacity={.25} drawShadow usePortrait respectReducedMotion useKeyboard={false} controls="none" flipOnClick="corners" foldCornerOnHover={!reduced} allowTouchScroll={false} respectInteractiveContent swipeDistance={32} onLoaded={loaded} onPageChange={sync} onChangeOrientation={info=>setOrientation(info.orientation)} onChangeState={info=>{turning.current=info.state==='flipping'||info.state==='user_fold';setBusy(turning.current);if(info.state==='read'&&phaseRef.current==='opening'){phaseRef.current='open';setPhase('open');}}} liveRegionText={(_page,_count,info)=>`Trang ${info.pages.map(index=>index-1).filter(index=>index>=1&&index<=total).join(' và ')} trong ${total} trang.`} aria-label={`Sách lật: ${data.book.title}`} roleDescription="Sách có thể lật trang">
     {leaves}
    </HTMLFlipBook>
    <figcaption className="sr-only">Sách điện tử có bìa, trang giấy, gáy sách và hiệu ứng lật bằng chuột hoặc cảm ứng.</figcaption>
   </motion.figure>
   <div className="book-desk-caption"><span className="book-current-folio">{phase==='closed'?'Một câu chuyện đang chờ mở.':`Trang ${page} / ${total}`}</span><span>{data.chapter.kind==='text'?'Dàn chữ trong ứng dụng · Bấm trang để đọc ở cỡ chữ lớn':'Trang truyện gốc · Bấm trang để xem rõ'}</span><button type="button" className="text-link" onClick={()=>phase==='closed'?openBook():focusPage(page)}>{phase==='closed'?'Mở sách':'Đọc rõ trang này'}<Expand size={14}/></button></div>
   {data.preview&&page===total&&phase==='open'&&<section className="book-preview-end"><BookOpen size={22}/><div><strong>Bạn đã đọc hết phần xem thử.</strong><p>Trở lại trang sách để xem lựa chọn đọc tiếp.</p></div><Link className="button secondary compact" to={`/books/${data.book.slug}`}>Xem trang sách<ArrowUpRight size={15}/></Link></section>}
   <p className="book-source-credit">{data.book.language==='vi'?'Tiếng Việt':'Tiếng Anh'} · <a href={data.book.license.source} target="_blank" rel="noreferrer">{data.book.license.name} · {data.book.author}</a></p>
  </main>
  <nav className="reader-bottom book-reader-bottom" aria-label="Điều hướng trang"><button type="button" className="icon-button" aria-label="Chương trước" disabled={!!data.preview||currentChapter<=0} onClick={()=>navigate(`/read/${data.book._id}/${data.chapters[currentChapter-1]._id}`)}><ChevronLeft size={18}/></button><span className="book-save-status"><BookmarkCheck size={15}/>{data.preview?'Đọc thử tự do':!user?'Đọc tự do':saving==='saving'?'Đang lưu dấu trang…':saving==='error'?'Chưa lưu được dấu trang':'Đã lưu dấu trang'}</span><div className="reader-page-controls"><button type="button" className="icon-button" aria-label="Trang trước" disabled={page<=1} onClick={()=>selectSource(page-1)}><ChevronLeft size={20}/></button><select aria-label="Chọn trang" value={page} onChange={event=>selectSource(Number(event.target.value))}>{data.pages.map(item=><option key={item.page} value={item.page}>Trang {item.page} / {total}</option>)}</select><button type="button" className="icon-button" aria-label="Trang sau" disabled={page>=total} onClick={()=>selectSource(page+1)}><ChevronRight size={20}/></button></div><span className="book-keyboard-hint"><kbd>←</kbd><kbd>→</kbd> để lật trang</span><button type="button" className="icon-button" aria-label="Chương tiếp" disabled={!!data.preview||currentChapter<0||currentChapter>=data.chapters.length-1} onClick={()=>navigate(`/read/${data.book._id}/${data.chapters[currentChapter+1]._id}`)}><ChevronRight size={18}/></button></nav>
  <LiftedPage focused={focused} onClose={()=>setFocused(null)} onNavigate={focusedNavigate}/>
 </div></ReadingContext.Provider>;
}
