import {glob, readFile} from 'node:fs/promises';
import {join, relative, sep} from 'node:path';
import {zipSync} from 'fflate';

const archiveName = 'hy-print-source.zip';
const projectFiles = [
 '.github/workflows/web.yml', '.gitignore', 'CLOUDFLARE.md', 'LICENSE', 'README.md',
 'index.html', 'package.json', 'package-lock.json', 'public/hy-printing-mark.svg',
 'vite.config.js', 'wrangler.jsonc',
];
const sourcePatterns = [
 'src/**/*.js', 'src/**/*.css', 'worker/**/*.js', 'migrations/*.sql',
 'scripts/**/*.js', 'scripts/**/*.mjs', 'web-tests/**/*.test.js', 'browser-tests/**/*.test.js',
];

async function createSourceArchive(root) {
 const names = [...projectFiles];
 for await (const entry of glob(sourcePatterns, {cwd: root, withFileTypes: true})) {
  if (entry.isFile()) {
   names.push(relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
  }
 }
 const files = await Promise.all(names.sort().map(async name => [name, await readFile(join(root, name))]));
 // ZIP stores local time. A fixed local date keeps identical sources byte-for-byte reproducible.
 return zipSync(Object.fromEntries(files), {mtime: new Date(1980, 0, 1)});
}

export function sourceArchivePlugin() {
 let root;
 return {
  name: 'source-download',
  configResolved(config) {
   root = config.root;
  },
  async generateBundle() {
   this.emitFile({type: 'asset', fileName: archiveName, source: await createSourceArchive(root)});
  },
  configureServer(server) {
   server.middlewares.use(async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/' + archiveName || !['GET', 'HEAD'].includes(req.method)) return next();
    try {
     const archive = await createSourceArchive(root);
     res.setHeader('Content-Type', 'application/zip');
     res.setHeader('Content-Length', archive.length);
     res.setHeader('Cache-Control', 'no-store');
     res.end(req.method === 'HEAD' ? undefined : archive);
    } catch (error) {
     next(error);
    }
   });
  },
 };
}
