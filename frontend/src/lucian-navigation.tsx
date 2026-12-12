// Lucian UX/UI Prompt #373 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#373
import { Link,useLocation } from 'react-router-dom';
import {House,LibraryBig,Shapes,BookOpen} from 'lucide-react';

export function ReadingNavigation() {
  const location = useLocation(), free = new URLSearchParams(location.search).get('access') === 'free';
  const items=[{to:'/',label:'Trang chủ',Icon:House,active:location.pathname==='/'},{to:'/discover',label:'Thư viện sách',Icon:LibraryBig,active:['/discover','/store'].includes(location.pathname)&&!free},{to:'/genres',label:'Thể loại',Icon:Shapes,active:location.pathname==='/genres'},{to:'/discover?access=free',label:'Đọc miễn phí',Icon:BookOpen,active:location.pathname==='/discover'&&free}];
  return <>{items.map(({to,label,Icon,active})=><Link key={to} to={to} aria-current={active?'page':undefined} className={`reading-nav-item${active?' active':''}`}><Icon size={16} aria-hidden="true"/><span>{label}</span></Link>)}</>;
}
