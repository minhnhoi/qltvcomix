import {createContext,useContext,useEffect,useLayoutEffect,useState,type ReactNode} from 'react';
import {Monitor,Moon,Sun,ChevronDown} from 'lucide-react';

export type ThemeMode='light'|'dark'|'system';
export const THEME_STORAGE_KEY='comix-theme';
const choices:{value:ThemeMode;label:string}[]=[{value:'light',label:'Sáng'},{value:'dark',label:'Tối'},{value:'system',label:'Theo thiết bị'}];
const validMode=(value:string|null):value is ThemeMode=>value==='light'||value==='dark'||value==='system';
function savedMode():ThemeMode{try{const value=localStorage.getItem(THEME_STORAGE_KEY);return validMode(value)?value:'system';}catch{return 'system';}}
const systemDark=()=>window.matchMedia('(prefers-color-scheme: dark)').matches;
const ThemeContext=createContext<{mode:ThemeMode;resolved:'light'|'dark';setMode:(mode:ThemeMode)=>void}|null>(null);

export function ThemeProvider({children}:{children:ReactNode}){
 const [mode,updateMode]=useState<ThemeMode>(savedMode),[deviceDark,setDeviceDark]=useState(systemDark);
 const resolved=mode==='system'?(deviceDark?'dark':'light'):mode;
 useLayoutEffect(()=>{
  const root=document.documentElement;
  root.dataset.theme=resolved;root.dataset.themePreference=mode;root.style.colorScheme=resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',resolved==='dark'?'#101c18':'#f5f2eb');
 },[mode,resolved]);
 useEffect(()=>{
  const media=window.matchMedia('(prefers-color-scheme: dark)'),changed=()=>setDeviceDark(media.matches);
  const stored=(event:StorageEvent)=>{if(event.key===THEME_STORAGE_KEY||event.key===null)updateMode(savedMode());};
  media.addEventListener('change',changed);window.addEventListener('storage',stored);changed();
  return()=>{media.removeEventListener('change',changed);window.removeEventListener('storage',stored);};
 },[]);
 function setMode(next:ThemeMode){updateMode(next);try{localStorage.setItem(THEME_STORAGE_KEY,next);}catch{/* Keep the selected mode for this visit when browser storage is blocked. */}}
 return <ThemeContext.Provider value={{mode,resolved,setMode}}>{children}</ThemeContext.Provider>;
}

export function useTheme(){const value=useContext(ThemeContext);if(!value)throw new Error('Theme controls require ThemeProvider.');return value;}

export function ThemeSelector({compact=false}:{compact?:boolean}){
 const {mode,setMode}=useTheme(),Icon=mode==='light'?Sun:mode==='dark'?Moon:Monitor;
 const name=choices.find(choice=>choice.value===mode)!.label;
 return <label className={`theme-selector${compact?' theme-selector-compact':''}`} title={`Giao diện: ${name}`}>
  <Icon size={18} strokeWidth={1.7} aria-hidden="true"/>
  {!compact&&<span className="theme-selector-label">Giao diện</span>}
  <select aria-label={compact?'Giao diện hiển thị':'Giao diện trong menu'} value={mode} onChange={event=>setMode(event.target.value as ThemeMode)}>
   {choices.map(choice=><option value={choice.value} key={choice.value}>{choice.label}</option>)}
  </select>
  {!compact&&<ChevronDown className="theme-selector-chevron" size={14} aria-hidden="true"/>}
 </label>;
}
