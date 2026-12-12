import{afterEach,describe,it,expect,vi}from'vitest';
process.env.NODE_ENV='test';process.env.MONGODB_URI='mongodb://127.0.0.1/test';process.env.JWT_SECRET='mail-contract-test-secret-'.repeat(4);
const {config}=await import('./config.js');const {mailTransport,sendOtp}=await import('./mail.js');
const original={key:config.RESEND_API_KEY,from:config.RESEND_FROM};
afterEach(()=>{vi.unstubAllGlobals();config.RESEND_API_KEY=original.key;config.RESEND_FROM=original.from;});
describe('Resend delivery contract',()=>{
 it('uses the server-side API key, verified sender and idempotency header',async()=>{
  const previous={key:config.RESEND_API_KEY,from:config.RESEND_FROM};config.RESEND_API_KEY='test-only-provider-key';config.RESEND_FROM='COMIX <test@example.invalid>';
  try{const provider=vi.fn().mockResolvedValue(new Response(JSON.stringify({id:'message-id'}),{status:200}));vi.stubGlobal('fetch',provider);expect(await sendOtp('reader@example.invalid','123456','register/test')).toBe('message-id');
   const [url,options]=provider.mock.calls[0];expect(url).toBe('https://api.resend.com/emails');expect(options.headers['Idempotency-Key']).toBe('register/test');expect(options.headers.Authorization).toBe('Bearer test-only-provider-key');const body=JSON.parse(options.body);expect(body.from).toBe(config.RESEND_FROM);expect(body.to).toEqual(['reader@example.invalid']);expect(body.text).toContain('123456');
  }finally{config.RESEND_API_KEY=previous.key;config.RESEND_FROM=previous.from;}
 });
 it('fails clearly when credentials are missing and hides provider errors',async()=>{
  const previous={key:config.RESEND_API_KEY,from:config.RESEND_FROM};config.RESEND_API_KEY='';config.RESEND_FROM='';
  try{await expect(mailTransport.send({to:'test@example.invalid',subject:'Test',text:'test',html:'test',key:'test'})).rejects.toMatchObject({code:'EMAIL_NOT_CONFIGURED',status:503});config.RESEND_API_KEY='test';config.RESEND_FROM='test@example.invalid';vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('sensitive-provider-details',{status:403})));await expect(sendOtp('test@example.invalid','123456','test')).rejects.toMatchObject({code:'EMAIL_REJECTED',status:502});}finally{config.RESEND_API_KEY=previous.key;config.RESEND_FROM=previous.from;}
 });

 it('identifies a sender outside the verified domain without disclosing provider details',async()=>{
  config.RESEND_API_KEY='server-only-secret';config.RESEND_FROM='COMIX <noreply@unverified.invalid>';
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({name:'validation_error',message:'The unverified.invalid domain is not verified. Private recipient: reader@example.invalid'}),{status:403})));
  const error=await sendOtp('reader@example.invalid','123456','register/test-domain').catch(error=>error);
  expect(error).toMatchObject({code:'EMAIL_SENDER_UNVERIFIED',status:503,delivery:{provider:'resend',status:403,reason:'sender_domain_unverified',senderDomain:'unverified.invalid'}});
  expect(error.message).not.toContain('reader@example.invalid');expect(JSON.stringify(error)).not.toContain('123456');expect(JSON.stringify(error)).not.toContain('server-only-secret');
 });

 it.each([
  [401,'validation_error','API key is invalid','EMAIL_AUTH_FAILED','invalid_credentials'],
  [403,'suspended_api_key','This API key is suspended','EMAIL_AUTH_FAILED','invalid_credentials'],
  [429,'daily_quota_exceeded','You have exceeded your daily quota.','EMAIL_QUOTA_EXCEEDED','quota_exceeded'],
  [429,'monthly_quota_exceeded','You have exceeded your monthly quota.','EMAIL_QUOTA_EXCEEDED','quota_exceeded'],
  [429,'rate_limit_exceeded','Too many requests.','EMAIL_RATE_LIMIT','rate_limited']
 ])('classifies provider error %s/%s',async(status,name,message,code,reason)=>{
  config.RESEND_API_KEY='test';config.RESEND_FROM='COMIX <test@example.invalid>';
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({name,message}),{status})));
  await expect(sendOtp('reader@example.invalid','123456','register/test-error')).rejects.toMatchObject({code,status:503,delivery:{status,reason}});
 });

 it('does not claim delivery on timeouts or malformed success responses',async()=>{
  config.RESEND_API_KEY='test';config.RESEND_FROM='COMIX <test@example.invalid>';
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new DOMException('Timed out','TimeoutError')));
  await expect(sendOtp('reader@example.invalid','123456','register/test-timeout')).rejects.toMatchObject({code:'EMAIL_UNAVAILABLE',status:502});
  for(const body of ['not-json','null','{}','{"id":123}']){
   vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(body,{status:200})));
   await expect(sendOtp('reader@example.invalid','123456','register/test-invalid')).rejects.toMatchObject({code:'EMAIL_UNAVAILABLE',status:502});
  }
 });

 it('logs only safe diagnostic fields and returns a public error',async()=>{
  config.RESEND_API_KEY='server-only-secret';config.RESEND_FROM='COMIX <test@example.invalid>';
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({name:'validation_error',message:'The example.invalid domain is not verified. Private OTP 123456 for reader@example.invalid'}),{status:403})));
  const error=await sendOtp('reader@example.invalid','123456','register/test-log').catch(error=>error);
  const {errors}=await import('./helpers.js');
  const warn=vi.fn(),json=vi.fn(),response={status:vi.fn().mockReturnThis(),json};
  errors(error,{log:{warn}} as any,response as any,vi.fn());
  expect(warn).toHaveBeenCalledWith({code:'EMAIL_SENDER_UNVERIFIED',delivery:{provider:'resend',status:403,reason:'sender_domain_unverified',senderDomain:'example.invalid'}},'Email delivery failed');
  expect(json).toHaveBeenCalledWith({error:{code:'EMAIL_SENDER_UNVERIFIED',message:expect.any(String)}});
  const output=JSON.stringify([warn.mock.calls,json.mock.calls]);
  for(const value of ['server-only-secret','123456','reader@example.invalid'])expect(output).not.toContain(value);
 });
});
