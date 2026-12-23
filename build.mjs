import {build} from 'vite';
import {writeFile} from 'node:fs/promises';
await build();
await build({configFile:false,build:{outDir:'dist',emptyOutDir:false,minify:true,sourcemap:false,target:'es2022',lib:{entry:'worker.ts',formats:['es'],fileName:()=>'_worker.js'}}});
await writeFile('dist/_routes.json',JSON.stringify({version:1,include:['/api/*','/mcp'],exclude:[]},null,2)+'\n');
await writeFile('dist/_headers','/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: SAMEORIGIN\n');
