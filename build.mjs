/* Traelyx landing — build script.
 *
 * Bundles the ES modules + three.js into one IIFE so the page also works when
 * opened straight from disk (file://), where ES module imports are blocked by
 * CORS. Run `npm run build` after editing anything in assets/js/ or
 * assets/vendor/three/.
 *
 * Uses esbuild's JS API rather than spawning npx: no PATH lookups, no shell,
 * and it behaves the same from a terminal, an IDE task or a Python subprocess.
 */

import { build } from 'esbuild';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const outfile = path.join(root, 'assets', 'js', 'app.bundle.js');

console.log('bundling assets/js/main.js -> assets/js/app.bundle.js');

await build({
  absWorkingDir: root,
  entryPoints: ['assets/js/main.js'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  // keep @license comments: three.js is MIT and its notice must survive
  legalComments: 'inline',
  outfile,
  alias: {
    three: './assets/vendor/three/build/three.module.js',
    'three/addons': './assets/vendor/three/examples/jsm',
  },
  logLevel: 'warning',
});

const kb = (statSync(outfile).size / 1024).toFixed(0);
console.log(`done — app.bundle.js ${kb} kB`);
