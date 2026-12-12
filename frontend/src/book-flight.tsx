import {createContext,useContext,useEffect,useRef,useState,type MouseEvent,type ReactNode} from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import {AnimatePresence,motion,useReducedMotion} from 'motion/react';
import type {Book} from './types';

type Bounds={left:number;top:number;width:number;height:number};
type Flight={id:number;book:Book;from:Bounds;to:Bounds|null;path:string;fromPath:string;reader:boolean};
type FlightContext={fly:(book:Book,path:string,element:HTMLElement)=>void;flyingBookId:string|null};
const Context=createContext<FlightContext>({fly:()=>{},flyingBookId:null});
export const useBookFlight=()=>useContext(Context);
const bounds=(element:Element):Bounds=>{const r=element.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height};};

export function BookFlightProvider({children}:{children:ReactNode}){
 const [flight,setFlight]=useState<Flight|null>(null),serial=useRef(0),navigate=useNavigate(),location=useLocation(),reduced=useReducedMotion();
 function fly(book:Book,path:string,element:HTMLElement){
  const source=element.querySelector('img')||element.closest('[data-book-card]')?.querySelector('img')||document.querySelector(`[data-book-arrival="${book._id}"]`)||element;
  const from=bounds(source),reader=!path.startsWith('/books/');
  setFlight(!reduced&&from.width>0?{id:++serial.current,book,from,to:null,path,fromPath:location.pathname,reader}:null);
  navigate(path,{state:{bookArrival:true}});
 }
 useEffect(()=>{
  if(!flight)return;
  if(location.pathname===flight.fromPath&&location.pathname!==flight.path)return;
  if(location.pathname!==flight.path){setFlight(null);return;}
  let frame=0,stopped=false,previous:Bounds|null=null;
  const started=performance.now();
  function findTarget(){
   if(stopped)return;
   const element=document.querySelector(`[data-book-arrival="${flight!.book._id}"]`);
   if(element){
    const to=bounds(element);
    // Wait for route entrance and responsive reader sizing to settle before landing.
    if(to.width>20&&to.height>20&&previous&&['left','top','width','height'].every(key=>Math.abs(to[key as keyof Bounds]-previous![key as keyof Bounds])<.5)){
     setFlight(current=>current?.id===flight!.id?{...current,to}:current);return;
    }
    previous=to;
   }
   if(performance.now()-started>2500){setFlight(null);return;}
   frame=requestAnimationFrame(findTarget);
  }
  frame=requestAnimationFrame(findTarget);
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setFlight(null);};
  window.addEventListener('keydown',escape);
  return()=>{stopped=true;cancelAnimationFrame(frame);window.removeEventListener('keydown',escape);};
 },[flight?.id,location.pathname]);
 useEffect(()=>{if(reduced)setFlight(null);},[reduced]);
 function finish(id:number){setFlight(current=>{
  if(current?.id!==id)return current;
  if(!current.reader)requestAnimationFrame(()=>{const target=document.querySelector(`[data-book-arrival="${current.book._id}"]`);(target?.closest('button,a') as HTMLElement|null)?.focus({preventScroll:true});});
  return null;
 });}
 const target=flight?.to,source=flight?.from;
 return <Context.Provider value={{fly,flyingBookId:flight?.book._id||null}}>{children}<AnimatePresence>{flight&&source&&<motion.div key={flight.id} className="book-flight-layer" aria-hidden="true" initial={{opacity:1}} exit={{opacity:0}} transition={{duration:.08}}><motion.img className="travelling-book" src={flight.book.cover} alt="" style={{left:source.left,top:source.top,width:source.width,height:source.height}} initial={{x:0,y:0,scaleX:1,scaleY:1,rotate:0,rotateY:0}} animate={target?{x:target.left-source.left,y:target.top-source.top,scaleX:target.width/source.width,scaleY:target.height/source.height,rotate:0,rotateY:0}:{y:-16,rotate:-2,rotateY:-5}} transition={target?{duration:flight.reader ? .58 : .48,ease:[.22,1,.36,1]}:{duration:.18,ease:'easeOut'}} onAnimationComplete={()=>{if(target)finish(flight.id);}}/></motion.div>}</AnimatePresence></Context.Provider>;
}

export function BookLink({book,to,children,className,label}:{book:Book;to?:string;children:ReactNode;className?:string;label?:string}){
 const {fly}=useBookFlight(),path=to||`/books/${book.slug}`;
 function click(event:MouseEvent<HTMLAnchorElement>){if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();fly(book,path,event.currentTarget);}
 return <Link to={path} className={className} aria-label={label} onClick={click}>{children}</Link>;
}
