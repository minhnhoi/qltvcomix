import { useEffect,type ReactNode,type ButtonHTMLAttributes } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Link } from 'react-router-dom';
import { motion,useReducedMotion } from 'motion/react';
import { ArrowUpRight,BookOpen,LoaderCircle,RefreshCw,Star,X,XCircle } from 'lucide-react';
import { money,errorMessage } from './api';
import type { Book } from './types';
import {BookLink} from './book-flight';
export { Toast } from './lucian-toast';
export function Button({busy,children,className='',...props}:ButtonHTMLAttributes<HTMLButtonElement>&{busy?:boolean}){return <button {...props} disabled={props.disabled||busy} className={`button ${className}`}>{busy&&<LoaderCircle size={18} className="spin" aria-hidden/>}{children}</button>}
export function Modal({title,description,children,onClose}:{title:string;description?:string;children:ReactNode;onClose:()=>void}){useEffect(()=>{const previous=document.activeElement as HTMLElement|null;return()=>{queueMicrotask(()=>previous?.focus());};},[]);return <Dialog.Root open onOpenChange={open=>{if(!open)onClose();}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="dialog-content"><Dialog.Title>{title}</Dialog.Title><Dialog.Description className={description?'muted':'sr-only'}>{description||title}</Dialog.Description><Dialog.Close className="icon-button dialog-close" aria-label="Đóng"><X size={20}/></Dialog.Close>{children}</Dialog.Content></Dialog.Portal></Dialog.Root>}
export function Field({label,children,hint}:{label:string;children:ReactNode;hint?:string}){return <div className="field"><label className="field-label"><span>{label}</span><span className="field-control">{children}</span></label>{hint&&<small>{hint}</small>}</div>}
export function ErrorState({error,retry}:{error:unknown;retry?:()=>void}){return <div className="empty" role="alert"><XCircle size={32}/><h3>Chưa thể tải nội dung</h3><p>{errorMessage(error)}</p>{retry&&<Button className="secondary" onClick={retry}><RefreshCw size={17}/>Thử lại</Button>}</div>}
export function Empty({title='Chưa có nội dung',text='Những câu chuyện tiếp theo đang chờ bạn.',children}:{title?:string;text?:string;children?:ReactNode}){return <div className="empty"><BookOpen size={34} strokeWidth={1.2}/><h3>{title}</h3><p>{text}</p>{children}</div>}
export function Skeleton({count=4}:{count?:number}){return <div className="book-grid" aria-label="Đang tải truyện">{Array.from({length:count},(_,index)=><div key={index}><div className="skeleton skeleton-cover"/><div className="skeleton skeleton-line"/><div className="skeleton skeleton-line short"/></div>)}</div>}
export function Reveal({children,className=''}:{children:ReactNode;className?:string}){const reduced=useReducedMotion();return <motion.div className={className} initial={reduced?false:{opacity:0,y:16}} whileInView={{opacity:1,y:0}} viewport={{once:true,margin:'0px 0px 80px 0px'}} transition={{duration:reduced?0:.38,ease:[.22,1,.36,1]}}>{children}</motion.div>}
export function SectionTitle({label,title,to}:{label:string;title:string;to?:string}){return <div className="section-title"><div><p className="eyebrow">{label}</p><h2>{title}</h2></div>{to&&<Link className="text-link" to={to}>Khám phá tất cả<ArrowUpRight size={18}/></Link>}</div>}
export function BookCard({book,index=0}:{book:Book;index?:number}){
 const reduced=useReducedMotion();
 return <motion.article className="book-card" data-book-card={book._id} initial={reduced?false:{opacity:0,y:12}} whileInView={{opacity:1,y:0}} viewport={{once:true,margin:'0px 0px 60px 0px'}} transition={{duration:reduced?0:.32,delay:reduced?0:Math.min(index*.025,.1),ease:[.22,1,.36,1]}}>
  <BookLink book={book} className="cover-link" label={`Xem ${book.title}`}><motion.div className="cover-wrap" whileHover={reduced?undefined:{y:-5,rotateY:-3,rotateX:1}} whileTap={reduced?undefined:{scale:.98}} transition={{type:'spring',stiffness:320,damping:28}}><img src={book.cover} alt={`Bìa ${book.title} — ${book.author}`} loading="lazy" decoding="async" width="600" height="900"/><span className="cover-shine"/><span className={`tag cover-tag ${book.access==='free'?'green':''}`}>{book.access==='free'?'ĐỌC MIỄN PHÍ':book.genres[0]?.toUpperCase()||book.format.toUpperCase()}</span><span className="cover-cta">Đọc thử & khám phá<ArrowUpRight size={18}/></span></motion.div></BookLink>
  <div className="book-kicker"><span>{book.genres.slice(0,2).join(' / ')}</span>{book.reviews>0&&<span><Star size={13}/>{book.rating.toFixed(1)}</span>}</div>
  <BookLink book={book} className="book-title">{book.title}</BookLink><p className="book-author">{book.author}</p><p className="book-list-description">{book.description}</p><span className={`book-language ${book.language==='vi'?'is-vietnamese':''}`}>{book.language==='vi'?'Tiếng Việt':book.language==='en'||!book.language?'Tiếng Anh':book.language}</span>
  <div className="book-price"><span>{book.access==='free'?'Đọc tự do':book.access==='external'?'Đọc tại nguồn':money(book.price)}</span><small>{book.access==='rentable'?`/ ${book.days} ngày`:book.access==='free'?'Miễn phí':book.license.name}</small></div>
 </motion.article>;
}
