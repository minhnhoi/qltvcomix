// Lucian UX/UI Prompt #221 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#221
import {useEffect,useState,type ReactNode} from 'react';
import type {Book} from './types';
import {money} from './api';
import './mobile-book-action.css';

export function MobileBookAction({book,children}:{book:Book;children:ReactNode}){
 const [visible,setVisible]=useState(false);
 useEffect(()=>{
  const target=document.getElementById('book-access-actions');
  if(!target)return;
  const observer=new IntersectionObserver(([entry])=>setVisible(!entry.isIntersecting),{rootMargin:'-85px 0px 0px 0px'});
  observer.observe(target);
  return()=>observer.disconnect();
 },[book._id]);
 return <aside className={`ux u221 mobile-book-action${visible?' is-bar':''}`} aria-label="Đọc sách nhanh" inert={!visible}>
  <div className="u221-br"><div className="u221-rw"><img className="u221-th" src={book.cover} alt="" width="44" height="44"/><div><b>{book.title}</b><small>{book.access==='free'?'Đọc miễn phí':book.access==='external'?'Đọc tại nguồn':`${money(book.price)} / ${book.days} ngày`}</small></div>{children}</div></div>
 </aside>;
}
