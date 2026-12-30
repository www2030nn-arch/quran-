import {build} from 'esbuild';
import {copyFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
await mkdir(dist, {recursive: true});

await build({
    entryPoints: [path.join(root, 'src/main.tsx')],
    outfile: path.join(dist, 'app.js'),
    bundle: true,
    minify: true,
    target: 'es2020',
    loader: {'.css': 'text'},
    define: {'process.env.NODE_ENV': '"production"'},
});

await copyFile(path.join(root, 'public/index.html'), path.join(dist, 'index.html'));
console.log('Built standalone web app -> dist/index.html & dist/app.js');
