import {useState} from 'react';
import {Eye,EyeOff,Check} from 'lucide-react';
import {Field} from './ui';

export function PasswordField({label='Mật khẩu',name='password',newPassword=false,onChange}:{label?:string;name?:string;newPassword?:boolean;onChange?:(value:string)=>void}){
 const [show,setShow]=useState(false),[value,setValue]=useState('');
 const rules=[['12 ký tự trở lên',value.length>=12],['Chữ hoa & chữ thường',/[A-Z]/.test(value)&&/[a-z]/.test(value)],['Số & ký tự đặc biệt',/\d/.test(value)&&/[^a-zA-Z\d]/.test(value)]] as const;
 return <><Field label={label}><span className="password-input"><input name={name} type={show?'text':'password'} required minLength={newPassword?12:1} maxLength={72} autoComplete={newPassword?'new-password':'current-password'} value={value} onChange={event=>{setValue(event.target.value);onChange?.(event.target.value);}} placeholder={newPassword?'Tạo mật khẩu an toàn':'Nhập mật khẩu của bạn'}/><button type="button" className="icon-button" onClick={()=>setShow(!show)} aria-label={`${show?'Ẩn':'Hiện'} ${label.toLowerCase()}`}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></span></Field>{newPassword&&name!=='confirmPassword'&&<div className="password-requirements" aria-label="Yêu cầu mật khẩu">{rules.map(([label,valid])=><span key={label} className={valid?'met':''}><Check size={13} aria-hidden="true"/>{label}</span>)}</div>}</>;
}
