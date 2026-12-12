import {test, expect, type Page} from '@playwright/test';
import {mkdirSync} from 'node:fs';

async function catalogReady(page:Page) {
  await expect(page.locator('#catalog-results')).toHaveAttribute('aria-busy', 'false');
}

async function noOverflow(page:Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function revealForScreenshot(page:Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    // A mobile layout hides the fourth decorative curation cover. It remains
    // lazy and never intersects; request all artwork before checking decode.
    for (const image of Array.from(document.images)) image.loading = 'eager';
    for (let top = 0; top < document.body.scrollHeight; top += 650) {
      window.scrollTo({top, behavior:'instant'});
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    await Promise.all(Array.from(document.images).map(image => image.decode().catch(() => {})));
    window.scrollTo({top:0, behavior:'instant'});
  });
}

test('Vietnamese language filter and unaccented search find real titles', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/discover');
  await page.getByRole('button', {name:'Sách tiếng Việt', exact:true}).click();
  await expect(page).toHaveURL(/language=vi/);
  await catalogReady(page);
  await expect(page.locator('.catalog-grid [data-book-card]')).toHaveCount(12);
  await expect(page.locator('.catalog-grid .book-language')).toHaveText(Array(12).fill('Tiếng Việt'));
  await expect(page.getByRole('button', {name:'Sách tiếng Việt', exact:true})).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('textbox', {name:'Tìm kiếm sách', exact:true}).fill('truyen kieu');
  await expect(page).toHaveURL(/search=truyen\+kieu/);
  await catalogReady(page);
  await expect(page.locator('.catalog-grid [data-book-card]')).toHaveCount(1);
  await expect(page.locator('.catalog-grid').getByRole('link', {name:'Truyện Kiều', exact:true})).toBeVisible();

  await page.getByRole('button', {name:'Xóa tìm kiếm', exact:true}).click();
  await expect(page).not.toHaveURL(/search=/);
  await catalogReady(page);
  await expect(page.locator('.catalog-grid [data-book-card]')).toHaveCount(12);
  await page.getByRole('button', {name:'Sách tiếng Anh', exact:true}).click();
  await expect(page).toHaveURL(/language=en/);
  await catalogReady(page);
  await expect(page.locator('.catalog-grid .book-language').first()).toHaveText('Tiếng Anh');
  await expect(page.locator('.catalog-grid .book-language.is-vietnamese')).toHaveCount(0);
});

test('catalog list and grid preferences survive reload without dropping filters', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/discover?language=vi');
  await catalogReady(page);
  const list = page.getByRole('button', {name:'Hiển thị dạng danh sách', exact:true});
  const grid = page.getByRole('button', {name:'Hiển thị dạng lưới', exact:true});
  await list.click();
  await expect(list).toHaveAttribute('aria-pressed', 'true');
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.catalog-grid')).toHaveClass(/catalog-list/);
  await page.reload();
  await catalogReady(page);
  await expect(list).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.catalog-grid [data-book-card]')).toHaveCount(12);
  await expect(page.getByRole('button', {name:'Sách tiếng Việt', exact:true})).toHaveAttribute('aria-pressed', 'true');
  await grid.click();
  await page.reload();
  await catalogReady(page);
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.catalog-grid')).not.toHaveClass(/catalog-list/);
});

test('a guest can read the real Vietnamese full text beyond the five-page sample', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  const response = await page.request.get('/api/books/vi-truyen-kieu');
  expect(response.ok()).toBe(true);
  const {book, chapters} = (await response.json()).data;
  expect(book.language).toBe('vi');
  expect(book.access).toBe('free');
  expect(chapters[0].pageCount).toBeGreaterThan(5);
  const deniedSample = await page.request.get(`/api/preview-page/${book._id}/6`);
  expect(deniedSample.status()).toBe(403);
  const fullResponse = await page.request.get(`/api/reader/${book._id}/${chapters[0]._id}`);
  expect(fullResponse.ok()).toBe(true);
  const reading = (await fullResponse.json()).data;
  expect(reading.pages.length).toBe(chapters[0].pageCount);
  expect(reading.pages[5].url).not.toContain('ticket=');
  const sixthResponse = await page.request.get(reading.pages[5].url);
  expect(sixthResponse.ok()).toBe(true);
  const sixthText = (await sixthResponse.json()).data.text;
  expect(sixthText.length).toBeGreaterThan(1000);

  await page.goto('/books/vi-truyen-kieu');
  await page.getByRole('link', {name:'Đọc ngay', exact:true}).click();
  await expect(page).toHaveURL(/\/read\//);
  const reader = page.getByTestId('book-reader');
  await expect(reader).toHaveClass(/book-phase-open/);
  await expect(reader).toHaveAttribute('data-turn-state', 'read');
  await expect(reader.locator('[data-source-page="1"] .book-prose')).toContainText('Trăm năm trong cõi người ta');
  await page.getByLabel('Chọn trang', {exact:true}).selectOption('6');
  await expect(reader).toHaveAttribute('data-reading-source', '6');
  await expect(reader.locator('[data-source-page="6"] .book-prose')).toContainText(sixthText.split('\n').find((line:string) => line.trim())!);
  await page.getByLabel('Chọn trang', {exact:true}).selectOption(String(chapters[0].pageCount));
  await expect(reader).toHaveAttribute('data-reading-source', String(chapters[0].pageCount));
  await expect(reader.locator(`[data-source-page="${chapters[0].pageCount}"] .book-prose`)).toContainText('Mua vui cũng được một vài trống canh.');
  await expect(page.getByRole('button', {name:'Trang sau', exact:true})).toBeDisabled();
  await page.getByRole('button', {name:'Đọc dọc', exact:true}).click();
  await expect(page.getByLabel('Chọn trang', {exact:true})).toHaveValue(String(chapters[0].pageCount));
  await expect(page.locator('.text-page .book-prose')).toContainText('Mua vui cũng được một vài trống canh.');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('keyboard quick search finds an unaccented Vietnamese title and opens its detail', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', {name:'Bạn đang tìm câu chuyện nào?'});
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', {name:'Tên sách hoặc tác giả', exact:true}).fill('truyen kieu');
  const result = dialog.getByRole('link', {name:/Truyện Kiều/});
  await expect(result).toBeVisible();
  await expect(result).toContainText('Nguyễn Du');
  await expect(result).toContainText('Tiếng Việt');
  await result.click();
  await expect(page).toHaveURL(/\/books\/vi-truyen-kieu$/);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', {name:'Truyện Kiều', exact:true, level:1})).toBeVisible();
  await page.getByRole('button', {name:'Tìm sách', exact:true}).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', {name:'Tìm sách', exact:true})).toBeFocused();
});

test('375px navigation, filters and empty-state recovery stay usable', async ({page}) => {
  await page.setViewportSize({width:375, height:812});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  await page.getByRole('button', {name:'Mở menu', exact:true}).click();
  const menu = page.getByRole('dialog', {name:'Không gian của bạn'});
  await expect(menu).toBeVisible();
  await menu.getByRole('link', {name:'Sách Việt Nam', exact:true}).click();
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL(/language=vi/);
  await catalogReady(page);
  await noOverflow(page);
  const filters = page.getByRole('button', {name:/^Bộ lọc/});
  await filters.click();
  await expect(filters).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#catalog-filters').getByRole('button', {name:/^Trinh thám/}).click();
  await catalogReady(page);
  await expect(page.getByRole('heading', {name:'Chưa tìm thấy cuốn sách bạn muốn', exact:true})).toBeVisible();
  await expect(page.locator('.catalog-grid [data-book-card]')).toHaveCount(0);
  await noOverflow(page);
  await page.getByRole('button', {name:'Khám phá tất cả sách', exact:true}).click();
  await catalogReady(page);
  await expect(page).not.toHaveURL(/language=|genre=/);
  await expect(page.locator('.catalog-grid [data-book-card]').first()).toBeVisible();
  await noOverflow(page);
});

test('upgraded library captures desktop and mobile previews with complete cover images', async ({page}) => {
  mkdirSync('frontend/test-results/previews/previews', {recursive:true});
  const errors:string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:1440, height:1000});
  await page.goto('/');
  await expect(page.locator('#vietnamese-shelf [data-book-card]')).toHaveCount(6);
  await expect(page.locator('.hero-book img')).toHaveCount(5);
  await revealForScreenshot(page);
  await noOverflow(page);
  expect(await page.locator('img').evaluateAll(images => images.every(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await page.screenshot({path:'frontend/test-results/previews/previews/library-home-desktop.png', fullPage:true});
  await page.goto('/discover?language=vi');
  await catalogReady(page);
  await expect(page.locator('.catalog-grid [data-book-card]')).toHaveCount(12);
  await revealForScreenshot(page);
  await page.screenshot({path:'frontend/test-results/previews/previews/library-vietnamese-desktop.png', fullPage:true});
  await page.setViewportSize({width:375, height:812});
  await page.goto('/');
  await expect(page.locator('#vietnamese-shelf [data-book-card]')).toHaveCount(6);
  await revealForScreenshot(page);
  await noOverflow(page);
  await page.screenshot({path:'frontend/test-results/previews/previews/library-home-mobile.png', fullPage:true});
  await page.goto('/discover?language=vi');
  await catalogReady(page);
  await expect(page.locator('.catalog-grid [data-book-card]')).toHaveCount(12);
  await revealForScreenshot(page);
  await noOverflow(page);
  await page.screenshot({path:'frontend/test-results/previews/previews/library-vietnamese-mobile.png', fullPage:true});
  expect(errors).toEqual([]);
});
