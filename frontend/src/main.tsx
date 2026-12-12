import React,{Suspense,lazy,useEffect} from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter,HashRouter,Routes,Route,Navigate,useLocation } from 'react-router-dom';
import { MotionConfig,LayoutGroup } from 'motion/react';
import { refresh } from './api';
import { useAuth } from './state';
import Layout from './layout';
import Home from './pages/home';
import { Empty } from './ui';
import './identity.css';
import './atelier.css';
import './lucian.css';
import './refinement.css';
import './book-experience.css';
import './library-upgrade.css';
import './theme.css';
import './oauth.css';
import {ThemeProvider} from './theme';
import {BookFlightProvider} from './book-flight';
const Catalog=lazy(()=>import('./pages/catalog'));
const Detail=lazy(()=>import('./pages/detail'));
const Auth=lazy(()=>import('./pages/auth'));
const Account=lazy(()=>import('./pages/account'));
const Reader=lazy(()=>import('./pages/reader'));
const Admin=lazy(()=>import('./pages/admin'));
const Policies=lazy(()=>import('./pages/policies'));
export const queryClient=new QueryClient({defaultOptions:{queries:{retry:1,staleTime:20000,refetchOnWindowFocus:false}}});
function Guard({children,admin=false}:{children:React.ReactNode;admin?:boolean}){const {user,ready}=useAuth();const location=useLocation();if(!ready)return <Empty title="Đang khôi phục phiên..."/>;if(!user){
 const query=new URLSearchParams(location.search),oauthCode=query.get('oauth_code');
 if(oauthCode){
  query.delete('oauth_code');
  const next=location.pathname+(query.toString()?`?${query}`:'')+location.hash;
  return <Navigate to={`/login?${new URLSearchParams({oauth_code:oauthCode,next}).toString()}`} replace/>;
 }
 return <Navigate to={`/login?next=${encodeURIComponent(location.pathname+location.search)}`} replace/>;
}if(admin&&user.role!=='admin')return <Navigate to="/account" replace/>;return children;}
function App(){const location=useLocation();useEffect(()=>{if(!new URLSearchParams(location.search).has('oauth_code'))void refresh();},[]);useEffect(()=>{window.scrollTo({top:0,behavior:'instant'});},[location.pathname]);return <LayoutGroup><Suspense fallback={<Empty title="Đang mở trang..."/>}><Routes><Route element={<Layout/>}><Route index element={<Home/>}/><Route path="discover" element={<Catalog/>}/><Route path="genres" element={<Catalog genresOnly/>}/><Route path="store" element={<Catalog/>}/><Route path="books/:slug" element={<Detail/>}/>{['login','register','verify-email','forgot-password','reset-password'].map(path=><Route key={path} path={path} element={<Auth/>}/>)}<Route path="account/:section?" element={<Guard><Account/></Guard>}/><Route path="admin/:section?" element={<Guard admin><Admin/></Guard>}/><Route path="policies" element={<Policies/>}/><Route path="*" element={<Empty title="Trang không tồn tại" text="Dùng menu để trở lại thư viện truyện."/>}/></Route><Route path="read/:bookId/:chapterId" element={<Reader/>}/><Route path="preview/:bookId" element={<Reader/>}/></Routes></Suspense></LayoutGroup>}
const Router=import.meta.env.VITE_ROUTER_MODE==='hash'?HashRouter:BrowserRouter;
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><ThemeProvider><QueryClientProvider client={queryClient}><MotionConfig reducedMotion="user"><Router><BookFlightProvider><App/></BookFlightProvider></Router></MotionConfig></QueryClientProvider></ThemeProvider></React.StrictMode>);
