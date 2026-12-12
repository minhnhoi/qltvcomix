import { fileURLToPath } from 'node:url';
import path from 'node:path';

// src and dist are both one level below the backend package.
export const backendRoot = fileURLToPath(new URL('../', import.meta.url));
export const contentRoot = path.join(backendRoot, '.data/content');
export const frontendDist = path.resolve(backendRoot, '../frontend/dist');
