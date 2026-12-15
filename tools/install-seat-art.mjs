// Resume room-poster downloads from the generated catalogue; never alters game data.
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installSeatPortraits, seatPortraitJobs } from './build-seat-art.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = name => readFile(join(root, name), 'utf8').then(JSON.parse);
const catalogue = await read('data/seat-art.json');
const inventory = await read('docs/research/seat-art-portraits.json');
await installSeatPortraits(root, seatPortraitJobs(catalogue, inventory));
