// Read-only: a cached size estimate must never authorize a deletion or recovery.
import { parentPort, workerData } from 'node:worker_threads';
import { listBackups } from './update-backups.js';

parentPort.postMessage(listBackups(workerData));
