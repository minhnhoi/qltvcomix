import {writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
// Test-only preload: capture the provider boundary without sending real email.
if(process.env.NODE_ENV!=='test')throw new Error('E2E mail capture requires NODE_ENV=test');
const folder=fileURLToPath(new URL('../.data/',import.meta.url));mkdirSync(folder,{recursive:true});
const original=globalThis.fetch;
globalThis.fetch=async(input,options)=>{
 if(String(input)==='https://api.resend.com/emails'){
  const message=JSON.parse(options.body);writeFileSync(path.join(folder,'e2e-mail.json'),JSON.stringify(message),{mode:0o600});
  return new Response(JSON.stringify({id:'e2e-captured-email'}),{status:200,headers:{'Content-Type':'application/json'}});
 }
 return original(input,options);
};
