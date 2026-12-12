import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { restoreVietnameseCover, vietnameseCoverSources } from './vietnamese-covers.mjs';
import dotenv from 'dotenv';

const root = fileURLToPath(new URL('../', import.meta.url));
dotenv.config({ path: path.join(root, '.env'), quiet: true });
const contentRoot = process.env.CONTENT_ROOT ? path.resolve(root, process.env.CONTENT_ROOT) : path.join(root, '.data/content');
const covers = path.resolve(root, '../frontend/public/assets/vietnamese');
mkdirSync(covers, { recursive: true });
const sources = JSON.parse(readFileSync(path.join(root, 'content/vietnamese-sources.json'), 'utf8'));
const coverSources = vietnameseCoverSources();
function paginate(text, poetry = false) {
  const paragraphs = text.trim().split(poetry ? /\n/ : /\n\s*\n/).map(value => value.trim()).filter(Boolean);
  const pages = []; let current = '';
  for (const paragraph of paragraphs) {
    const blocks = paragraph.match(/.{1,1700}(?:\s|$)/gs) || [paragraph];
    for (const block of blocks) {
      const separator = poetry ? '\n' : '\n\n';
      if (current.length + block.length + separator.length > 2200 && current) { pages.push(current); current = ''; }
      current += (current ? separator : '') + block.trim();
    }
  }
  if (current) pages.push(current);
  return pages;
}
const catalog = [];
for (const source of sources) {
  if (!coverSources[source.slug]?.sha256) throw Error(`No verified published cover for ${source.slug}; finish sourcing before importing.`);
}
for (const source of sources) {
  const original = readFileSync(path.join(root, 'content/vietnamese-texts', `${source.slug}.txt`), 'utf8');
  if (createHash('sha256').update(original).digest('hex') !== source.sha256) throw Error(`Text snapshot checksum mismatch: ${source.slug}`);
  const coverSource = await restoreVietnameseCover(source, covers, coverSources);
  const pages = paginate(original, source.format === 'Poetry');
  const directory = path.join(contentRoot, source.slug); mkdirSync(directory, { recursive: true });
  pages.forEach((text, page) => writeFileSync(path.join(directory, `${page + 1}.txt`), text));
  writeFileSync(path.join(directory, 'source.json'), JSON.stringify(source, null, 2) + '\n');
  const poetry = source.format === 'Poetry';
  catalog.push({
    title: source.title, originalTitle: source.title, slug: source.slug, author: source.author, artist: '',
    publisher: 'Wikisource tiếng Việt · Bản chép điện tử', genres: ['Văn học Việt Nam', ...(poetry ? ['Thơ ca'] : ['Truyện ngắn']), 'Văn học kinh điển'],
    format: source.format || 'Book', description: source.description,
    introduction: `Toàn văn tiếng Việt từ Wikisource; bản chép và số phiên bản nguồn được ghi trong hồ sơ nguồn của dự án. Tác giả ${source.author} mất năm ${source.death}. Giữ cách viết của bản chép nguồn, chỉ bỏ giao diện website, ký hiệu chú thích và chia trang điện tử; không viết lại nội dung. ${poetry ? 'Xuống dòng thơ được giữ trong văn bản.' : 'Tác phẩm này là truyện ngắn độc lập, không phải một tuyển tập.'} ${coverSource.relation}`,
    language: 'vi', previewPages: Math.min(5, pages.length), sourceId: `wikisource:${source.slug}`, pageCount: pages.length,
    ...(source.year ? { year: source.year } : {}), status: 'completed',
    cover: `/assets/vietnamese/${source.slug}.webp`, banner: `/assets/vietnamese/${source.slug}.webp`,
    price: 0, days: 14, refundRate: .8, penaltyRate: .1, access: 'free',
    license: { name: 'Public domain · Bản chép CC BY-SA 4.0', url: source.licenseUrl, source: source.sourceUrl,
      attribution: `${source.title} — ${source.author}. Tác phẩm thuộc phạm vi công cộng theo thông báo nguồn; bản chép của cộng đồng Wikisource tiếng Việt, CC BY-SA 4.0. Ghi công cộng tác viên qua lịch sử phiên bản: ${source.revisions.map(item => item.url).join(', ')}. Thay đổi: bỏ điều hướng, chú thích và phân trang điện tử. Giấy phép này áp dụng cho văn bản; quyền đối với thiết kế bìa thuộc các chủ sở hữu tương ứng và được ghi riêng trong hồ sơ nguồn ảnh bìa.`, verified: true },
    featured: true, hidden: false, kind: 'text', pages: pages.map((_, page) => `${source.slug}/${page + 1}.txt`)
  });
  console.log(`${source.title}: ${pages.length} trang, toàn văn tiếng Việt, miễn phí`);
}
writeFileSync(path.join(root, 'content/vietnamese.json'), JSON.stringify(catalog, null, 2) + '\n');
writeFileSync(path.join(root, 'content/vietnamese-import-report.json'), JSON.stringify({
  books: catalog.length, pages: catalog.reduce((sum, book) => sum + book.pageCount, 0),
  source: 'Wikisource tiếng Việt', snapshotChecksumsVerified: true, generatedProse: false,
  cover: 'Published edition artwork from public publisher, bookseller and archive pages; text and cover rights are separate.',
  coverSourcesManifest: 'vietnamese-cover-sources.json', coverChecksumsVerified: true,
  generatedCoverArt: false, uniqueCoverImages: new Set(catalog.map(book => coverSources[book.slug].sha256)).size,
  titles: catalog.map(({ title, slug, pageCount }) => ({ title, slug, pageCount,
    coverEdition: coverSources[slug].title, coverSource: coverSources[slug].edition,
    coverRelation: coverSources[slug].relation, coverSha256: coverSources[slug].sha256 }))
}, null, 2) + '\n');
console.log(`Imported ${catalog.length} Vietnamese works. Verified covers are preserved locally; missing or changed covers require their public source. No database access.`);
