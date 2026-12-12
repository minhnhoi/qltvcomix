import {useEffect,useRef} from 'react';
import {AlarmClock,Check,Clock3,ShieldCheck} from 'lucide-react';
import {synchronizeClock} from './api';
import {useServerNow} from './server-clock';
import type {RentalTiming} from './types';
import './rental-countdown.css';

export function RentalCountdown({rental,compact=false,onExpire}:{rental:RentalTiming;compact?:boolean;onExpire?:()=>void}){
 const now=useServerNow(rental.status!=='returned');
 const expires=Date.parse(rental.expiresAt),started=Date.parse(rental.startedAt||rental.createdAt||'');
 const valid=Number.isFinite(expires);
 const state=rental.status==='returned'?'returned':valid&&expires<=now?'expired':'active';
 const remaining=state==='active'&&valid?Math.max(0,Math.ceil((expires-now)/1000)):0;
 const warned=useRef('');
 useEffect(()=>{
  if(rental.status==='returned')return;
  const resync=()=>{if(document.visibilityState==='visible')void synchronizeClock(true);};
  void synchronizeClock();window.addEventListener('focus',resync);document.addEventListener('visibilitychange',resync);
  const timer=setInterval(()=>{if(document.visibilityState==='visible')void synchronizeClock();},60000);
  return()=>{clearInterval(timer);window.removeEventListener('focus',resync);document.removeEventListener('visibilitychange',resync);};
 },[rental._id,rental.status]);
 useEffect(()=>{if(state==='expired'&&warned.current!==rental._id){warned.current=rental._id;onExpire?.();}},[state,rental._id,onExpire]);
 const units=[{value:Math.floor(remaining/86400),label:'ngày'},{value:Math.floor(remaining%86400/3600),label:'giờ'},{value:Math.floor(remaining%3600/60),label:'phút'},{value:remaining%60,label:'giây'}];
 const ratio=valid&&Number.isFinite(started)&&expires>started?Math.max(0,Math.min(1,(expires-now)/(expires-started))):0;
 const urgent=state==='active'&&remaining<=86400;
 const formatted=(value:string)=>new Date(value).toLocaleString('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 const summary=state==='returned'?'Đã trả quyền truy cập. Đồng hồ đã dừng.':state==='expired'?'Thời gian thuê đã kết thúc. Trả quyền truy cập để hoàn tất đơn.':urgent?'Sắp hết thời gian thuê':'Thời gian thuê còn lại';
 return <section className={`rental-countdown ${compact?'is-compact':''} ${urgent?'is-urgent':''} is-${state}`} data-testid="rental-countdown" data-rental-id={rental._id} data-expires-at={rental.expiresAt} data-state={state} data-remaining-seconds={remaining} aria-label="Thời hạn thuê truyện">
  <div className="rental-countdown-heading"><span className="rental-countdown-icon">{state==='returned'?<Check size={18}/>:state==='expired'?<AlarmClock size={18}/>:<Clock3 size={18}/>}</span><div><span className="rental-countdown-kicker">{state==='returned'?'ĐƠN THUÊ ĐÃ HOÀN TẤT':state==='expired'?'QUYỀN THUÊ ĐÃ HẾT HẠN':'KHOẢNG THỜI GIAN CỦA BẠN'}</span><strong role="status" aria-live="polite" aria-atomic="true">{summary}</strong></div>{state==='active'&&<span className="rental-live-indicator" aria-hidden="true"/>}</div>
  {valid&&state==='active'&&<><div className="rental-clock" role="timer" aria-live="off" aria-label={`Còn ${units.map(unit=>`${unit.value} ${unit.label}`).join(' ')}`}>{units.map(unit=><span key={unit.label}><b>{String(unit.value).padStart(2,'0')}</b><small>{unit.label}</small></span>)}</div><div className="rental-time-track" aria-hidden="true"><span style={{transform:`scaleX(${ratio})`}}/></div></>}
  <div className="rental-timestamps">{rental.status==='returned'?<span>Đã trả{rental.returnedAt?<> lúc <time dateTime={rental.returnedAt}>{formatted(rental.returnedAt)}</time></>:''}.</span>:valid?<><span>Kết thúc <time dateTime={rental.expiresAt}>{formatted(rental.expiresAt)}</time></span>{!compact&&Number.isFinite(started)&&<span>Bắt đầu <time dateTime={rental.startedAt||rental.createdAt}>{formatted(rental.startedAt||rental.createdAt!)}</time></span>}</>:<span>Chưa thể xác định hạn thuê. Tải lại trang để đồng bộ.</span>}</div>
  {!compact&&state==='active'&&<p className="rental-clock-note"><ShieldCheck size={13}/>Đã tính giờ từ khi thuê thành công. Tải lại trang không đặt lại thời gian.</p>}
  {state==='expired'&&<p className="rental-clock-note">Quyền đọc theo đơn thuê này đã kết thúc. Số dư không tự động bị trừ thêm.</p>}
 </section>;
}
