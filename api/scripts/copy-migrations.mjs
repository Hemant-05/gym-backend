import { cp, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(apiRoot, 'src', 'db', 'migrations');
const destination = resolve(apiRoot, 'dist', 'db', 'migrations');

await mkdir(destination, { recursive: true });
await cp(source, destination, { recursive: true, force: true });
console.info('Copied database migrations into dist/db/migrations.');
