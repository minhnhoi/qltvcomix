import {test,expect} from '@playwright/test';

test('mobile reading action follows the visible access panel and opens the correct free book',async({page})=>{
 await page.setViewportSize({width:375,height:812});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/books/vi-truyen-kieu');
 const bar=page.getByRole('complementary',{name:'Đọc sách nhanh',exact:true});
 const open=bar.getByRole('link',{name:'Mở đọc',exact:true});
 await expect(open).toBeInViewport();
 await expect(bar).not.toHaveAttribute('inert','');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.locator('#book-access-actions').scrollIntoViewIfNeeded();
 await expect(page.locator('.mobile-book-action')).toHaveAttribute('inert','');
 await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
 await expect(open).toBeInViewport();
 await open.click();
 await expect(page).toHaveURL(/\/read\//);
 await expect(page.getByTestId('book-reader')).toHaveClass(/book-phase-open/);
 await expect(page.locator('.travelling-book')).toHaveCount(0);
});

test('a guest mobile rental action preserves the intended book through login',async({page})=>{
 await page.setViewportSize({width:375,height:812});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/books/pepper-carrot-03');
 await page.getByRole('complementary',{name:'Đọc sách nhanh',exact:true}).getByRole('button',{name:'Thuê sách',exact:true}).click();
 await expect(page).toHaveURL(/\/login\?next=%2Fbooks%2Fpepper-carrot-03/);
});

test('wallet labels distinguish real and demo transactions',async({page})=>{
 await page.route('**/api/auth/refresh',route=>route.fulfill({json:{data:{accessToken:'fixture',user:{_id:'0123456789abcdef01234567',name:'Người đọc',email:'reader@example.invalid',verified:true,role:'user',balance:100000}}}}));
 const entries=[{_id:'0123456789abcdef01234568',type:'topup',amount:50000,balanceAfter:50000,description:'Nạp PayOS thật',createdAt:new Date().toISOString(),demo:false},{_id:'0123456789abcdef01234569',type:'topup',amount:50000,balanceAfter:100000,description:'Nạp ví thử nghiệm',createdAt:new Date().toISOString(),demo:true}];
 await page.route('**/api/wallet',route=>route.fulfill({json:{data:{balance:100000,transactions:entries,orders:[],payment:{provider:'payos',available:true,minAmount:10000,maxAmount:5000000}}}}));
 await page.route('**/api/wallet/transactions?*',route=>route.fulfill({json:{data:entries}}));
 await page.goto('/account/wallet');
 const real=page.getByRole('row').filter({hasText:'Nạp PayOS thật'}),demo=page.getByRole('row').filter({hasText:'Nạp ví thử nghiệm'});
 await expect(real).toBeVisible();
 await expect(real).not.toContainText('DEMO');
 await expect(demo).toContainText('DEMO');
});

test('social sign-in binds the one-time exchange to its initiating tab',async({page})=>{
 await page.route('**/api/auth/providers',route=>route.fulfill({json:{data:{google:true,facebook:false}}}));
 let startUrl='';
 await page.route('**/api/auth/google/start?*',route=>{startUrl=route.request().url();return route.fulfill({contentType:'text/html',body:'<p>Provider fixture</p>'});});
 await page.goto('/login?next=%2Faccount%2Fwallet');
 await page.getByRole('button',{name:'Tiếp tục với Google',exact:true}).click();
 await expect.poll(()=>startUrl).not.toBe('');
 const start=new URL(startUrl),challenge=start.searchParams.get('challenge');
 expect(challenge).toMatch(/^[a-f0-9]{64}$/);
 expect(start.searchParams.get('next')).toBe('/account/wallet');
 const code='a'.repeat(64);
 let exchange:{code:string;verifier:string}|undefined;
 await page.route('**/api/auth/exchange',route=>{exchange=route.request().postDataJSON();return route.fulfill({json:{data:{accessToken:'fixture',user:{_id:'0123456789abcdef01234567',name:'OAuth reader',email:'oauth@example.invalid',role:'user',verified:true,balance:0}}}});});
 await page.goto(`/login?oauth_code=${code}&next=%2F`);
 await expect(page).toHaveURL('http://127.0.0.1:4010/');
 expect(exchange?.code).toBe(code);
 expect(exchange?.verifier).toMatch(/^[a-f0-9]{64}$/);
 const {createHash}=await import('node:crypto');
 expect(createHash('sha256').update(exchange!.verifier).digest('hex')).toBe(challenge);
 expect(await page.evaluate(()=>sessionStorage.getItem('comix-oauth-verifier:/api'))).toBeNull();
});

test('OAuth callback failures remain visible on the sign-in page',async({page})=>{
 for(const reason of ['state','cancelled','unavailable']){
  await page.goto('/login?oauth='+reason);
  const error=page.getByRole('alert');
  await expect(error).toBeVisible();
  await expect(error).toContainText(reason==='cancelled'?'Bạn đã hủy':reason==='unavailable'?'chưa được cấu hình':'không hợp lệ hoặc đã hết hạn');
 }
});
