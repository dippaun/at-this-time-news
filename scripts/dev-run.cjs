// dev runner: node scripts/dev-run.cjs script.tsx [args]  (TypeScript transpile, automatic JSX, "@/" alias; no build needed)
const ts = require('typescript'); const Module = require('module'); const path = require('path'); const fs = require('fs');
const root = path.resolve(__dirname, '..');
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, ...a) { if (req.startsWith('@/')) req = path.join(root, req.slice(2)); return orig.call(this, req, ...a); };
const hook = (m, file) => {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } });
  m._compile(out.outputText, file);
};
require.extensions['.tsx'] = hook; require.extensions['.ts'] = hook;
require(path.resolve(process.argv[2]));
