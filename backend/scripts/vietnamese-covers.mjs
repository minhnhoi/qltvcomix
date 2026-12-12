import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import sharp from 'sharp';

const filename = fileURLToPath(new URL('../content/vietnamese-cover-sources.json', import.meta.url));
const checksum = buffer => createHash('sha256').update(buffer).digest('hex');
export const vietnameseCoverSources = () => JSON.parse(readFileSync(filename, 'utf8'));

// Keep the complete publisher image and its aspect ratio; never draw replacement artwork.
export async function optimizeVietnameseCover(buffer) {
  return sharp(buffer).rotate()
    .resize({ width: 600, height: 600, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 88 }).toBuffer();
}

export async function restoreVietnameseCover(work, directory, sources = vietnameseCoverSources()) {
  const source = sources[work.slug];
  if (!source?.sha256 || !source.sourceSha256 || !source.imageUrl || !source.edition || !source.relation) {
    throw Error(`No verified published cover for ${work.slug}; review its edition before importing.`);
  }
  if (!source.authors?.includes(work.author)) throw Error(`Cover author mismatch: ${work.slug}`);
  const target = path.join(directory, `${work.slug}.webp`);
  let image = existsSync(target) ? readFileSync(target) : null;
  if (!image || checksum(image) !== source.sha256) {
    const response = await fetch(source.imageUrl, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Error(`Cover HTTP ${response.status}: ${work.slug}`);
    const original = Buffer.from(await response.arrayBuffer());
    if (checksum(original) !== source.sourceSha256) {
      throw Error(`Source cover changed for ${work.slug}; review the edition before updating its checksums.`);
    }
    image = await optimizeVietnameseCover(original);
    if (checksum(image) !== source.sha256) {
      throw Error(`Optimized cover checksum mismatch: ${work.slug}; review the image and sharp version.`);
    }
    mkdirSync(directory, { recursive: true });
    writeFileSync(target, image);
  }
  const metadata = await sharp(image).metadata();
  if (metadata.format !== 'webp' || !metadata.width || !metadata.height ||
      metadata.width > 600 || metadata.height > 600 ||
      metadata.width !== source.width || metadata.height !== source.height) {
    throw Error(`Cover dimensions or format mismatch: ${work.slug}`);
  }
  return source;
}
