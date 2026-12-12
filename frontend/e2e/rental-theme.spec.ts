import {test, expect, type Page} from '@playwright/test';
import {mkdirSync, readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';

const mutationHeaders = {'X-Requested-With':'COMIX', Origin:'http://127.0.0.1:4010'};
const password = 'Timer-Reader!927364';

async function verifiedReader(page:Page) {
  const email = `timer${randomUUID().replaceAll('-', '')}@e2e.invalid`;
  const started = await page.request.post('/api/auth/register', {
    headers:mutationHeaders, data:{name:'Người đọc đồng hồ', email, password}
  });
  expect(started.status()).toBe(202);
  const registration = (await started.json()).data;
  const mail = JSON.parse(readFileSync('backend/.data/e2e-mail.json', 'utf8'));
  expect(JSON.stringify(mail.to)).toContain(email);
  const code = mail.text.match(/COMIX: (\d{6})/)?.[1];
  expect(code).toMatch(/^\d{6}$/);
  const verified = await page.request.post('/api/auth/register/verify', {
    headers:mutationHeaders, data:{registrationId:registration.registrationId, code}
  });
  expect(verified.status()).toBe(201);
  const auth = (await verified.json()).data;
  expect(auth.user.verified).toBe(true);
  const headers = {...mutationHeaders, Authorization:`Bearer ${auth.accessToken}`};
  const topup = await page.request.post('/api/wallet/topup', {
    headers, data:{amount:100000, key:randomUUID()}
  });
  expect(topup.ok()).toBe(true);
  return {headers, email};
}

async function bookDetail(page:Page) {
  const response = await page.request.get('/api/books/pepper-carrot-03');
  expect(response.ok()).toBe(true);
  return (await response.json()).data;
}

async function actualRental(page:Page, headers:Record<string,string>, bookId:string) {
  const response = await page.request.post('/api/rentals', {
    headers, data:{book:bookId, key:randomUUID()}
  });
  expect(response.status()).toBe(201);
  return (await response.json()).data;
}

async function remaining(page:Page) {
  const value = Number(await page.getByTestId('rental-countdown').getAttribute('data-remaining-seconds'));
  expect(Number.isFinite(value)).toBe(true);
  expect(value).toBeGreaterThanOrEqual(0);
  return value;
}

async function screenshotReady(page:Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let top = 0; top < document.body.scrollHeight; top += 650) {
      window.scrollTo({top, behavior:'instant'});
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    await Promise.all(Array.from(document.images).map(image => image.decode().catch(() => {})));
    window.scrollTo({top:0, behavior:'instant'});
  });
}

test('a rental timer begins only after successful confirmation and return revokes access', async ({page}) => {
  mkdirSync('frontend/test-results/previews/previews', {recursive:true});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:1440, height:1000});
  const {headers} = await verifiedReader(page);
  const {book, chapters} = await bookDetail(page);
  let rentalRequests = 0;
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/rentals') rentalRequests++;
  });
  await page.goto('/books/pepper-carrot-03');
  await page.getByRole('button', {name:'Thuê truyện', exact:true}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByTestId('rental-countdown')).toHaveCount(0);
  expect(rentalRequests).toBe(0);
  await page.getByRole('dialog').getByRole('button', {name:'Đóng', exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const before = await page.request.get('/api/rentals', {headers});
  expect((await before.json()).data).toHaveLength(0);
  await expect(page.getByTestId('rental-countdown')).toHaveCount(0);

  await page.getByRole('button', {name:'Thuê truyện', exact:true}).click();
  const confirmed = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/rentals');
  await page.getByRole('dialog').getByRole('button', {name:/^Xác nhận trừ /}).click();
  const confirmation = await confirmed;
  expect(confirmation.status()).toBe(201);
  const rental = (await confirmation.json()).data;
  expect(rentalRequests).toBe(1);
  const duration = Date.parse(rental.expiresAt) - Date.parse(rental.createdAt);
  expect(Math.abs(duration - book.days * 86400000)).toBeLessThan(10000);
  const countdown = page.getByTestId('rental-countdown');
  await expect(countdown).toHaveAttribute('data-state', 'active');
  await expect(countdown).toHaveAttribute('data-rental-id', rental._id);
  await expect(countdown).toHaveAttribute('data-expires-at', rental.expiresAt);
  const initial = await remaining(page);
  expect(initial).toBeGreaterThan(book.days * 86400 - 60);
  expect(initial).toBeLessThanOrEqual(book.days * 86400);
  await expect(page.getByRole('link', {name:'Đọc ngay', exact:true})).toBeVisible();
  await page.reload();
  await expect(countdown).toHaveAttribute('data-expires-at', rental.expiresAt);
  expect(await remaining(page)).toBeLessThanOrEqual(initial);
  expect(await remaining(page)).toBeGreaterThan(initial - 60);
  await page.screenshot({path:'frontend/test-results/previews/previews/rental-countdown-desktop.png', fullPage:true});

  const allowed = await page.request.get(`/api/reader/${book._id}/${chapters[0]._id}`, {headers});
  expect(allowed.ok()).toBe(true);
  const reading = (await allowed.json()).data;
  expect(reading.rental._id).toBe(rental._id);
  expect(reading.rental.expiresAt).toBe(rental.expiresAt);
  const protectedPage = reading.pages[0].url;
  expect((await page.request.get(protectedPage)).ok()).toBe(true);
  await page.goto(`/read/${book._id}/${chapters[0]._id}`);
  await expect(countdown).toHaveAttribute('data-state', 'active');
  await expect(countdown).toHaveAttribute('data-rental-id', rental._id);
  await expect(countdown).toHaveAttribute('data-expires-at', rental.expiresAt);
  await expect(page.getByTestId('book-reader')).toHaveClass(/book-phase-open/);
  await page.setViewportSize({width:375, height:812});
  await expect(page.locator('.reader-rental-banner')).toBeVisible();
  await expect.poll(async () => {
    const toolbar = await page.locator('.reader-toolbar').boundingBox();
    const heading = await countdown.getByRole('status').boundingBox();
    return !!toolbar && !!heading && heading.y >= toolbar.y + toolbar.height;
  }).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:'frontend/test-results/previews/previews/rental-countdown-reader-mobile.png', fullPage:true});
  await page.setViewportSize({width:1440, height:1000});
  await page.goto('/account/library');
  await expect(countdown).toHaveAttribute('data-state', 'active');
  await expect(countdown).toHaveAttribute('data-expires-at', rental.expiresAt);
  await page.setViewportSize({width:375, height:812});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel('Giao diện hiển thị', {exact:true}).selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({path:'frontend/test-results/previews/previews/rental-countdown-library-dark-mobile.png', fullPage:true});
  await page.getByLabel('Giao diện hiển thị', {exact:true}).selectOption('light');
  await page.setViewportSize({width:1440, height:1000});
  await page.getByRole('button', {name:'Trả truyện', exact:true}).click();
  await page.getByRole('button', {name:'Xác nhận trả quyền truy cập', exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', {name:'Chưa có truyện đang thuê', exact:true})).toBeVisible();
  await expect(countdown).toHaveCount(0);
  expect((await page.request.get(`/api/reader/${book._id}/${chapters[0]._id}`, {headers})).status()).toBe(403);
  expect((await page.request.get(protectedPage)).status()).toBe(403);
  await page.goto('/account/returned');
  await expect(countdown).toHaveAttribute('data-state', 'returned');
  await expect(countdown).toHaveAttribute('data-remaining-seconds', '0');
  await page.screenshot({path:'frontend/test-results/previews/previews/rental-countdown-returned.png', fullPage:true});
});

test('rental UI uses the absolute server deadline after tab sleep, reload and expiry', async ({page}) => {
  mkdirSync('frontend/test-results/previews/previews', {recursive:true});
  await page.emulateMedia({reducedMotion:'reduce'});
  const {headers} = await verifiedReader(page);
  const {book, chapters} = await bookDetail(page);
  const rental = await actualRental(page, headers, book._id);
  // Only browser-facing clock/deadline responses are shortened. The real rental
  // and server expiry authorization are exercised separately in integration tests.
  let serverNow = Date.now();
  const expiresAt = new Date(serverNow + 3600000).toISOString();
  await page.clock.install({time:new Date(serverNow)});
  await page.route('**/api/**', async route => {
    const response = await route.fetch();
    const contentType = response.headers()['content-type'] || '';
    if (!contentType.includes('application/json')) { await route.fulfill({response, headers:{...response.headers(), 'x-server-time':String(serverNow)}}); return; }
    const json = await response.json();
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/api/time') json.data.serverNow = serverNow;
    if (pathname === '/api/books/pepper-carrot-03' && json.data?.readAccess?.rental) json.data.readAccess.rental.expiresAt = expiresAt;
    if (pathname === `/api/reader/${book._id}/${chapters[0]._id}` && json.data?.rental) json.data.rental.expiresAt = expiresAt;
    if (pathname === '/api/users/library' && json.data?.rentals) {
      for (const item of json.data.rentals) if (item._id === rental._id) item.expiresAt = expiresAt;
    }
    await route.fulfill({response, json, headers:{...response.headers(), 'x-server-time':String(serverNow)}});
  });
  await page.goto('/books/pepper-carrot-03');
  const countdown = page.getByTestId('rental-countdown');
  await expect(countdown).toHaveAttribute('data-state', 'active');
  await expect(countdown).toHaveAttribute('data-expires-at', expiresAt);
  const before = await remaining(page);
  expect(before).toBeGreaterThan(3590);
  expect(before).toBeLessThanOrEqual(3600);

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {configurable:true, get:() => 'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  serverNow += 1800000;
  // fastForward deliberately fires a repeated interval only once, like a
  // suspended browser tab, rather than simulating 1,800 individual ticks.
  await page.clock.fastForward(1800000);
  const afterSleep = await remaining(page);
  expect(Math.abs((before - afterSleep) - 1800)).toBeLessThanOrEqual(4);
  const synchronized = page.waitForResponse(response => new URL(response.url()).pathname === '/api/time');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {configurable:true, get:() => 'visible'});
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  expect((await synchronized).ok()).toBe(true);
  expect(await remaining(page)).toBeGreaterThan(1790);
  expect(await remaining(page)).toBeLessThanOrEqual(1800);
  await page.reload();
  await expect(countdown).toHaveAttribute('data-expires-at', expiresAt);
  expect(await remaining(page)).toBeGreaterThan(1790);
  expect(await remaining(page)).toBeLessThanOrEqual(1800);

  await page.getByRole('link', {name:'Đọc ngay', exact:true}).click();
  await expect(page).toHaveURL(new RegExp(`/read/${book._id}/${chapters[0]._id}$`));
  await expect(countdown).toHaveAttribute('data-expires-at', expiresAt);
  await expect(page.getByTestId('book-reader')).toHaveClass(/book-phase-open/);
  expect(await remaining(page)).toBeGreaterThan(1790);
  expect(await remaining(page)).toBeLessThanOrEqual(1800);
  serverNow += 1805000;
  await page.clock.fastForward(1805000);
  await expect(countdown).toHaveAttribute('data-state', 'expired');
  await expect(countdown).toHaveAttribute('data-remaining-seconds', '0');
  await expect(page.getByRole('heading', {name:'Thời hạn thuê đã kết thúc', exact:true})).toBeVisible();
  await expect(page.getByTestId('book-reader')).toHaveCount(0);
  await expect(page.getByLabel('Chọn trang', {exact:true})).toHaveCount(0);
  await page.screenshot({path:'frontend/test-results/previews/previews/rental-countdown-reader-expired.png', fullPage:true});
  await page.getByRole('link', {name:'Về trang sách', exact:true}).click();
  await expect(countdown).toHaveAttribute('data-state', 'expired');
  await expect(page.getByRole('link', {name:'Đọc ngay', exact:true})).toHaveCount(0);
  await expect(page.locator('.rental-box').getByRole('link', {name:'Trả quyền truy cập', exact:true})).toBeVisible();
  await page.screenshot({path:'frontend/test-results/previews/previews/rental-countdown-expired.png', fullPage:true});
  serverNow += 60000;
  await page.clock.fastForward(60000);
  await expect(countdown).toHaveAttribute('data-remaining-seconds', '0');
  await page.getByRole('button', {name:`Mở sách ${book.title}`, exact:true}).click();
  await expect(page).toHaveURL(new RegExp(`/preview/${book._id}$`));
  // Let intercepted reader requests finish before Playwright disposes its API context.
  await page.unrouteAll({behavior:'wait'});
});

test('light, dark and system themes persist and synchronize between tabs', async ({page, context}) => {
  mkdirSync('frontend/test-results/previews/previews', {recursive:true});
  await page.emulateMedia({reducedMotion:'reduce', colorScheme:'dark'});
  await page.setViewportSize({width:1440, height:1000});
  await page.goto('/');
  const root = page.locator('html');
  const selector = page.getByLabel('Giao diện hiển thị', {exact:true});
  await expect(root).toHaveAttribute('data-theme-preference', 'system');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({colorScheme:'light'});
  await expect(root).toHaveAttribute('data-theme', 'light');
  await selector.selectOption('dark');
  await expect(root).toHaveAttribute('data-theme-preference', 'dark');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#vietnamese-shelf [data-book-card]')).toHaveCount(6);
  await screenshotReady(page);
  await page.screenshot({path:'frontend/test-results/previews/previews/theme-dark-desktop.png', fullPage:true});
  await page.reload();
  await expect(selector).toHaveValue('dark');
  await expect(root).toHaveAttribute('data-theme', 'dark');

  const other = await context.newPage();
  try {
    await other.goto('/discover?language=vi');
    await expect(other.locator('html')).toHaveAttribute('data-theme', 'dark');
    await selector.selectOption('light');
    await expect(root).toHaveAttribute('data-theme', 'light');
    await expect(other.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(other.getByLabel('Giao diện hiển thị', {exact:true})).toHaveValue('light');
  } finally { await other.close(); }

  await page.emulateMedia({colorScheme:'dark'});
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(selector).toHaveValue('light');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('#vietnamese-shelf [data-book-card]')).toHaveCount(6);
  await screenshotReady(page);
  await page.screenshot({path:'frontend/test-results/previews/previews/theme-light-desktop.png', fullPage:true});
  await selector.selectOption('system');
  await expect(root).toHaveAttribute('data-theme-preference', 'system');
  await expect(root).toHaveAttribute('data-theme', 'dark');
});

test('mobile menu can change theme while preserving navigation and readable page width', async ({page}) => {
  mkdirSync('frontend/test-results/previews/previews', {recursive:true});
  await page.emulateMedia({reducedMotion:'reduce', colorScheme:'light'});
  await page.setViewportSize({width:375, height:812});
  await page.goto('/');
  await page.getByRole('button', {name:'Mở menu', exact:true}).click();
  const menu = page.getByRole('dialog', {name:'Không gian của bạn'});
  await menu.getByLabel('Giao diện trong menu', {exact:true}).selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await menu.getByRole('link', {name:'Sách Việt Nam', exact:true}).click();
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL(/language=vi/);
  await expect(page.locator('.catalog-grid [data-book-card]')).toHaveCount(12);
  await screenshotReady(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:'frontend/test-results/previews/previews/theme-dark-mobile.png', fullPage:true});
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByLabel('Giao diện hiển thị', {exact:true})).toHaveValue('dark');
});
