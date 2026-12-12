// Keep this entry loadable during a partial manual update. Static imports would
// resolve the application and all of its tools before UPDATE.json is checked.
import { fileURLToPath } from 'node:url';
import { isProcessEntry, prepareServerUpdate } from './update.js';

const main = isProcessEntry(import.meta.url);
const ready = !main || await prepareServerUpdate(fileURLToPath(new URL('../', import.meta.url)));
if (!ready) process.exitCode = 1;

// Programmatic callers may also import admin or lobby in the same ESM graph. On
// Node 22.23.5 a second dynamic import of that graph can stall while its shared
// content registry is still evaluating. Join the registry's top-level awaits
// first. The process entry has no sibling imports and must stay behind preflight.
if (!main) await import('./sim/content/index.js');

// Tests and programmatic callers keep the public API without applying an update or starting a listener.
export const {
  ROOT, WS_MAX_PAYLOAD, DATA_SHIM_JS, MIME, COMPRESSIBLE, BUILD_INPUTS, computeBuildTag, buildTag, resetBuildTag,
  acceptsGzip, pickEncoding, parseRange, createStaticHandler, lanUrls, parseTrustProxy, startServer, roomCodeFromArgv,
} = ready ? await import('./start-server.js') : {};

if (main && ready) {
  const { runMain } = await import('./http/boot.js');
  await runMain((options = {}) => startServer({ ...options, roomCode: roomCodeFromArgv() }));
}
