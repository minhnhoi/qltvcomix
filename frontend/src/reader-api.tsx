import {useState,useRef,useEffect} from 'react';
import {useQuery} from '@tanstack/react-query';
import {AxiosError} from 'axios';
import {api,get} from './api';
import type {Reader} from './types';
import {ErrorState} from './ui';

const renewals=new Map<string,Promise<Reader>>();
export async function readPage<T>(reader:Reader,page:number,image=false,signal?:AbortSignal):Promise<T>{
 async function load(url:string){try{return (await api.get(url.replace(/^\/api/,''),{responseType:image?'blob':'json',signal})).data;}catch(error){if(error instanceof AxiosError&&error.response?.data instanceof Blob){try{error.response.data=JSON.parse(await error.response.data.text());}catch{}}throw error;}}
 const original=reader.pages[page-1]?.url;
 if(!original)throw new Error('Trang sách không tồn tại.');
 let response;
 try{response=await load(original);}catch(error){
  if(!(error instanceof AxiosError)||!['TICKET_EXPIRED','SESSION_EXPIRED'].includes(error.response?.data?.error?.code)||reader.preview)throw error;
  let renewal=renewals.get(original);
  if(!renewal){renewal=get<Reader>(`/reader/${reader.book._id}/${reader.chapter._id}`);renewals.set(original,renewal);if(renewals.size>30)renewals.delete(renewals.keys().next().value!);renewal.catch(()=>renewals.delete(original));}
  const fresh=await renewal;response=await load(fresh.pages[page-1].url);
 }
 return (image?response:response.data) as T;
}
export function ReaderImage({data,page,onVisible}:{data:Reader;page:number;onVisible?:(node:HTMLDivElement|null)=>void}){
 const wrapper=useRef<HTMLDivElement>(null),[visible,setVisible]=useState(page<=2),[src,setSrc]=useState('');
 const query=useQuery({queryKey:['reader-image',data.chapter._id,page],queryFn:({signal})=>readPage<Blob>(data,page,true,signal),enabled:visible,staleTime:Infinity,gcTime:120000,retry:1});
 useEffect(()=>{const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'1000px'});if(wrapper.current)observer.observe(wrapper.current);return()=>observer.disconnect();},[]);
 useEffect(()=>{if(!query.data)return;const url=URL.createObjectURL(query.data);setSrc(url);return()=>URL.revokeObjectURL(url);},[query.data]);
 return <div className="reader-image-frame" data-page={page} ref={element=>{wrapper.current=element;onVisible?.(element);}}>{query.isError?<ErrorState error={query.error} retry={()=>query.refetch()}/>:src?<img src={src} alt={`${data.book.title} — trang ${page}`}/>:<div className="reader-image-loading" role="status">Đang mở trang {page}…</div>}</div>;
}
