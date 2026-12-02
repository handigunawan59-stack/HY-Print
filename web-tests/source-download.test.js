import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync} from 'fflate';
import {createServer} from 'vite';

test('source download contains the running code and can reproduce its own download', async t => {
 const server = await createServer({
  logLevel: 'silent',
  server: {host: '127.0.0.1', port: 0, hmr: false},
  optimizeDeps: {noDiscovery: true, include: []},
 });
 t.after(() => server.close());
 await server.listen();
 const {port} = server.httpServer.address();
 const response = await fetch(`http://127.0.0.1:${port}/hy-print-source.zip`);
 assert.equal(response.status, 200);
 const entries = unzipSync(new Uint8Array(await response.arrayBuffer()));

 for (const name of ['src/inspection.js', 'src/main.js', 'scripts/source-archive.js',
  'web-tests/source-download.test.js', 'public/hy-printing-mark.svg', 'package-lock.json', 'LICENSE']) {
  assert.ok(entries[name], `Missing source file: ${name}`);
  assert.ok(Buffer.from(entries[name]).equals(await readFile(new URL('../' + name, import.meta.url))), name);
 }
 assert.ok(!Object.keys(entries).some(name => /(^|\/)(?:\.env|\.dev\.vars|output\/|node_modules\/)|\.(?:pdf|zip)$/i.test(name)));
});
