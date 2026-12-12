import { create } from 'zustand';
import type { User } from './types';
export const useAuth=create<{user:User|null;token:string|null;ready:boolean;devLink:string;set:(token:string,user:User)=>void;update:(user:User)=>void;clear:()=>void;setLink:(link:string)=>void}>((set)=>({user:null,token:null,ready:false,devLink:'',set:(token,user)=>set({token,user,ready:true}),update:user=>set({user}),clear:()=>set({user:null,token:null,ready:true,devLink:''}),setLink:devLink=>set({devLink})}));
export const useToast=create<{message:string;kind:'success'|'error';notify:(message:string,kind?:'success'|'error')=>void;dismiss:()=>void}>((set)=>({message:'',kind:'success',notify:(message,kind='success')=>set({message,kind}),dismiss:()=>set({message:''})}));
