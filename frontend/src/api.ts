import axios,{ AxiosError } from 'axios';
import { useAuth } from './state';
import type { User } from './types';
import {sampleServerClock,hasServerClock} from './server-clock';
export const apiBase=(import.meta.env.VITE_API_URL||'/api').replace(/\/$/,'');
const bodySession=import.meta.env.VITE_SESSION_TRANSPORT==='body';
const sessionKey=`comix-refresh:${apiBase}`;
let memoryRefresh='';
function savedRefresh(){try{return sessionStorage.getItem(sessionKey)||memoryRefresh;}catch{return memoryRefresh;}}
function saveRefresh(secret:string){memoryRefresh=secret;try{if(secret)sessionStorage.setItem(sessionKey,secret);else sessionStorage.removeItem(sessionKey);}catch{/* The active tab still works when storage is unavailable. */}}
useAuth.subscribe((state,previous)=>{if(state.ready&&!state.user&&previous.user)saveRefresh('');});
export const api=axios.create({baseURL:apiBase,withCredentials:!bodySession,timeout:45000,headers:{'Content-Type':'application/json','X-Requested-With':'COMIX'}});
// Public covers belong to the Pages frontend, while private reader URLs go through apiBase.
function publicAssets(value:any,toServer=false):any{if(Array.isArray(value))return value.map(item=>publicAssets(item,toServer));if(!value||typeof value!=='object'||Object.getPrototypeOf(value)!==Object.prototype)return value;for(const [key,item] of Object.entries(value)){if((key==='cover'||key==='banner')&&typeof item==='string'){if(toServer&&item.startsWith(`${import.meta.env.BASE_URL}assets/`))value[key]=`/${item.slice(import.meta.env.BASE_URL.length)}`;else if(!toServer&&item.startsWith('/assets/'))value[key]=`${import.meta.env.BASE_URL}${item.slice(1)}`;}else if(item&&typeof item==='object')value[key]=publicAssets(item,toServer);}return value;}
let pending:Promise<string|null>|null=null;
export function refresh(){if(!pending){const snapshot=useAuth.getState();const unchanged=()=>{const current=useAuth.getState();return current.token===snapshot.token&&current.user===snapshot.user;};const rotate=async()=>{if(bodySession&&!savedRefresh()){if(unchanged())useAuth.getState().clear();return null;}const {data}=await axios.post(`${apiBase}/auth/refresh`,bodySession?{refreshToken:savedRefresh()}:{},{withCredentials:!bodySession,timeout:45000,headers:{'X-Requested-With':'COMIX'}});if(bodySession&&data.data.refreshToken)saveRefresh(data.data.refreshToken);useAuth.getState().set(data.data.accessToken,data.data.user);return data.data.accessToken as string;};const serialized=async()=>navigator.locks?await navigator.locks.request(`comix-refresh:${apiBase}`,rotate):await rotate();pending=serialized().catch(error=>{if(error.response?.status===401){if(unchanged()){saveRefresh('');useAuth.getState().clear();}}else useAuth.setState({ready:true});return null;}).finally(()=>{pending=null;});}return pending;}
const requestTimes=new WeakMap<object,number>();
api.interceptors.request.use(config=>{requestTimes.set(config,performance.now());const token=useAuth.getState().token;if(token)config.headers.Authorization=`Bearer ${token}`;if(bodySession&&config.url==='/auth/logout')config.data={...(config.data||{}),refreshToken:savedRefresh()};if(config.data&&typeof config.data==='object')config.data=publicAssets(config.data,true);return config;});
function sampleResponse(response:any){if(response?.headers)sampleServerClock(response.headers['x-server-time'],performance.now()-(requestTimes.get(response.config)||performance.now()),response.config?.url==='/time');}
api.interceptors.response.use(response=>{sampleResponse(response);if(response.data&&typeof response.data==='object'&&!(response.data instanceof Blob)){publicAssets(response.data);if(bodySession&&response.data.data?.refreshToken)saveRefresh(response.data.data.refreshToken);}if(response.config.url==='/auth/logout')saveRefresh('');return response;},async error=>{sampleResponse(error.response);const config=error.config;if(error.response?.status===401&&error.response?.data?.error?.code!=='TICKET_EXPIRED'&&config&&!config.retried&&!config.url?.startsWith('/auth/')&&!config.url?.startsWith('/reader-page/')){config.retried=true;const token=await refresh();if(token){config.headers.Authorization=`Bearer ${token}`;return api(config);}}return Promise.reject(error);});
let clockRequest:Promise<void>|null=null,lastClockAttempt=-Infinity;
export function synchronizeClock(force=false):Promise<void>{
 if(clockRequest)return clockRequest;
 if(!force&&hasServerClock()&&performance.now()-lastClockAttempt<30000)return Promise.resolve();
 if(performance.now()-lastClockAttempt<1000)return Promise.resolve();
 lastClockAttempt=performance.now();
 clockRequest=api.get('/time',{timeout:10000}).then(response=>{if(!response.headers['x-server-time'])sampleServerClock(response.data?.data?.serverNow);}).catch(()=>{/* Retain the last valid server anchor while offline. */}).finally(()=>{clockRequest=null;});
 return clockRequest;
}
export async function get<T>(url:string,params?:Record<string,unknown>):Promise<T>{return (await api.get(url,{params})).data.data;}
export async function post<T>(url:string,body:unknown={}):Promise<T>{return (await api.post(url,body)).data.data;}
export async function patch<T>(url:string,body:unknown):Promise<T>{return (await api.patch(url,body)).data.data;}
export const money=(value:number)=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(value||0);
export const date=(value:string)=>new Date(value).toLocaleDateString('vi-VN');
export function errorMessage(error:unknown){if(error instanceof AxiosError)return error.response?.data?.error?.message||'Không thể kết nối máy chủ. Hãy thử lại.';return error instanceof Error?error.message:'Có lỗi xảy ra.';}
export type AuthResponse={user:User;accessToken:string;refreshToken?:string;devLink?:string};
export type OAuthProviders={google:boolean;facebook:boolean};
