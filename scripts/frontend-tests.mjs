import fs from 'node:fs/promises';
import net from 'node:net';
import { withDevelopmentWorkspace, runDevelopmentCommand, isFocusedSourceTest } from './native-qa-storage.mjs';
import { checkSourceEntrypoints } from './check-source-entrypoints.mjs';
const kind = process.argv[2] ?? 'unit';
if (!['unit', 'browser', 'offline', 'focused', 'types', 'single'].includes(kind)) throw Error('Choose unit, types, single, focused, browser or offline tests');
const files=process.argv.slice(3);
const focused=kind==='focused'||kind==='single';
if(kind==='single'&&files.length!==1)throw Error('Single requires one source test file. Run focused for type checking.');
if(focused && (!files.length || files.some(file=>!isFocusedSourceTest(file))))
  throw Error('Choose specific source tests, for example node scripts/frontend-tests.mjs focused src/components/TagFields.test.tsx');
try {
  if(focused)for(const file of files){
    const entry=await fs.lstat(file).catch(()=>null);
    if(!entry?.isFile())throw Error('Missing source test: '+file);
  }
  await checkSourceEntrypoints();
  await withDevelopmentWorkspace(`frontend-${kind}`, async (context) => {
    if (kind === 'browser' && !context.env.SPARK_UI_TEST_PORT) {
      // Own this run's page server. A developer's existing Vite process can
      // disappear or serve different source; it is never test evidence.
      const server = net.createServer();
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      context.env.SPARK_UI_TEST_PORT = String(server.address().port);
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
    if (focused || kind === 'types') {
      if (focused) await runDevelopmentCommand(process.execPath,['node_modules/vitest/vitest.mjs','run',...files,'--maxWorkers=1'],context);
      if(kind==='single'){
        console.log('Single source test only. Type checking is still required.');
        return;
      }
      await runDevelopmentCommand(process.execPath,['--single-threaded','node_modules/typescript/bin/tsc','--noEmit','--incremental','false'],context);
    } else if (kind === 'offline') {
      const pkg = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
      for (const command of pkg.scripts['test:offline:commands'].split(' && ')) {
        const [node, ...args] = command.split(' ');
        if (node !== 'node') throw Error('Offline command must use the existing Node runner');
        await runDevelopmentCommand(process.execPath, args, context);
      }
    } else
      await runDevelopmentCommand(
        process.execPath,
        kind === 'unit'
          ? ['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(3)]
          : ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(3)],
        context,
      );
  });
} catch (error) {
  console.error(String(error));
  process.exitCode = 1;
}
