// Bundles the two extension entry points into `dist/`.
//
// Content scripts and page-world scripts are classic scripts, so both are built
// as self-executing IIFEs. `dist/` is what gets side-loaded and what goes to the
// Chrome Web Store.

import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const watch = process.argv.includes('--watch');
const minify = process.argv.includes('--minify') || process.env.NODE_ENV === 'production';

const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));

async function banner() {
  const { version } = pkg;
  console.log(`\n  flight-grid-extender v${version} → dist/\n`);
}

async function copyStatic() {
  await mkdir(dist, { recursive: true });

  const stamped = { ...manifest, version: pkg.version };
  await writeFile(path.join(dist, 'manifest.json'), `${JSON.stringify(stamped, null, 2)}\n`);

  for (const file of ['LICENSE', 'PRIVACY.md', 'README.md']) {
    if (!existsSync(path.join(root, file))) continue;
    await cp(path.join(root, file), path.join(dist, file));
  }
  if (existsSync(path.join(root, 'icons'))) {
    await cp(path.join(root, 'icons'), path.join(dist, 'icons'), { recursive: true });
  }
}

async function run() {
  await rm(dist, { recursive: true, force: true });
  await copyStatic();
  await banner();

  const options = {
    entryPoints: {
      content: path.join(root, 'src/content/index.js'),
      injected: path.join(root, 'src/injected/index.js'),
    },
    outdir: dist,
    bundle: true,
    format: 'iife',
    target: ['chrome111', 'firefox109'],
    minify,
    sourcemap: watch ? 'inline' : false,
    legalComments: 'none',
    logLevel: 'warning',
  };

  if (watch) {
    const { context } = await import('esbuild');
    const ctx = await context(options);
    await ctx.watch();
    console.log('  watching src/ … (Ctrl-C to stop)\n');
    return;
  }

  await build(options);

  // The visual harness is bundled separately and never ships in the extension.
  await build({
    entryPoints: [path.join(root, 'demo/main.js')],
    outfile: path.join(root, 'demo/dist/preview.js'),
    bundle: true,
    format: 'iife',
    target: ['chrome111'],
    sourcemap: false,
    logLevel: 'warning',
  });

  for (const file of ['content.js', 'injected.js']) {
    const stats = await readFile(path.join(dist, file), 'utf8');
    console.log(`  ${file.padEnd(13)} ${(stats.length / 1024).toFixed(1)} KB`);
  }
  console.log('');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
