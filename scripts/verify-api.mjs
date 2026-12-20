#!/usr/bin/env node
/**
 * Verifies that every Vercel Function in api/ loads at runtime the way Vercel
 * deploys it.
 *
 * Vercel's Node builder does not bundle api/ files. It transpiles each
 * TypeScript file on its own (no import rewriting, no extension added), traces
 * the files each endpoint imports, and runs the result from /var/task with
 * Node, using the module format declared by the nearest package.json "type".
 * Two production failures came from exactly that model:
 *   - ESM output with extensionless relative imports -> ERR_MODULE_NOT_FOUND
 *   - ESM syntax loaded as CommonJS (no "type": "module") -> SyntaxError
 *
 * This script reproduces that model locally, without a bundler:
 *   1. Starting from each api/**\/*.ts endpoint, it transpiles every reachable
 *      relative .ts file individually with Node's built-in type stripper
 *      (module.stripTypeScriptTypes): types and `import type` are removed,
 *      import specifiers are left exactly as written.
 *   2. It writes the output under node_modules/.cache/matchyo-verify-api/ with
 *      the same relative layout as /var/task, plus a package.json carrying the
 *      project's real "type" field.
 *   3. It loads each emitted endpoint with Node, checks it exports POST, and
 *      invokes it with an unauthenticated request (which must answer 401/500
 *      before any network call), proving the handler actually runs.
 *
 * Any extensionless relative import, missing file, or module-format mismatch
 * fails here exactly as it would in production. Exit code 1 on failure.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import * as nodeModule from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

// module.stripTypeScriptTypes exists from Node 22.13 / 23.2. Without it the
// check cannot run, and a skipped check must never let a broken deploy
// through, so an unsupported Node fails the verification (and the build).
// package.json "engines" pins the same minimum for Vercel's build image.
const { stripTypeScriptTypes } = nodeModule
if (typeof stripTypeScriptTypes !== 'function') {
  console.error(
    `API verification FAILED: Node ${process.versions.node} does not provide module.stripTypeScriptTypes.\n` +
      'Node >= 22.13 is required (see "engines" in package.json). ' +
      'Upgrade Node or set the Vercel project Node.js version to 22.x or later.',
  )
  process.exit(1)
}

const root = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const outRoot = join(root, 'node_modules', '.cache', 'matchyo-verify-api')

const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const moduleType = packageJson.type === 'module' ? 'module' : 'commonjs'

function listEndpoints(dir) {
  const found = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) found.push(...listEndpoints(full))
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) found.push(full)
  }
  return found
}

const SPECIFIERS = [
  /(?:^|[\s;])import\s[^'"`]*?\sfrom\s*['"]([^'"]+)['"]/g,
  /(?:^|[\s;])export\s[^'"`]*?\sfrom\s*['"]([^'"]+)['"]/g,
  /(?:^|[\s;])import\s*['"]([^'"]+)['"]/g,
  /import\(\s*['"]([^'"]+)['"]\s*\)/g,
]

function runtimeSpecifiers(js) {
  const found = new Set()
  for (const pattern of SPECIFIERS) {
    for (const match of js.matchAll(pattern)) found.add(match[1])
  }
  return [...found]
}

/** The .ts source a relative specifier points at, mirroring what Vercel's tracer would include. */
function sourceFor(fromFile, specifier) {
  const base = resolve(dirname(fromFile), specifier)
  const candidates = specifier.endsWith('.js')
    ? [base.slice(0, -3) + '.ts', base]
    : [base + '.ts', join(base, 'index.ts'), base]
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile()) ?? null
}

rmSync(outRoot, { recursive: true, force: true })
mkdirSync(outRoot, { recursive: true })
writeFileSync(join(outRoot, 'package.json'), JSON.stringify(moduleType === 'module' ? { type: 'module' } : {}, null, 2))

const endpoints = listEndpoints(join(root, 'api'))
const queue = [...endpoints]
const emitted = new Set()
const problems = []

while (queue.length > 0) {
  const file = queue.shift()
  if (emitted.has(file)) continue
  emitted.add(file)

  // Per-file type stripping: types and `import type` are removed, every
  // import specifier is kept exactly as written, nothing is bundled.
  const source = readFileSync(file, 'utf8')
  const outputText = stripTypeScriptTypes(source, { mode: 'strip' })

  const rel = relative(root, file)
  const outFile = join(outRoot, rel.replace(/\.ts$/, '.js'))
  mkdirSync(dirname(outFile), { recursive: true })
  writeFileSync(outFile, outputText)

  const specifiers = runtimeSpecifiers(outputText)

  // Vercel loads a .js function as CommonJS unless package.json says
  // "type": "module" — and the per-file transpile keeps ESM syntax, so that
  // combination fails with "Cannot use import statement outside a module".
  // (Local Node 22+ would silently auto-detect ESM here; Vercel does not.)
  if (moduleType === 'commonjs' && /(^|\n)\s*(import|export)\s/.test(outputText)) {
    problems.push(`${rel}: emitted with ESM syntax but package.json makes Node load it as CommonJS`)
  }

  for (const specifier of specifiers) {
    if (!specifier.startsWith('.')) continue
    // ESM resolution requires explicit extensions (no index or .ts lookup).
    if (moduleType === 'module' && !specifier.endsWith('.js')) {
      problems.push(`${rel}: relative import '${specifier}' has no .js extension (ESM requires it)`)
    }
    const target = sourceFor(file, specifier)
    if (target === null) {
      problems.push(`${rel}: relative import '${specifier}' does not resolve to a file`)
    } else if (target.endsWith('.ts')) {
      queue.push(target)
    }
  }
}

console.log(`Module format (package.json "type"): ${moduleType}`)
console.log(`Emitted ${emitted.size} files (${endpoints.length} endpoints) to ${relative(root, outRoot)}`)
if (problems.length > 0) {
  console.log('\nStatic problems:')
  for (const problem of problems) console.log(`  - ${problem}`)
}

let failed = problems.length > 0
console.log('\nRuntime load check:')
if (moduleType === 'commonjs' && failed) {
  // Node 22+ would auto-detect ESM in these files and load them anyway,
  // which Vercel's runtime does not do — report the static failure instead
  // of a misleading local pass.
  console.log('  SKIPPED: the static check already proves Vercel cannot load these files.')
}
for (const endpoint of moduleType === 'commonjs' && failed ? [] : endpoints) {
  const rel = relative(root, endpoint)
  const outFile = join(outRoot, rel.replace(/\.ts$/, '.js'))
  try {
    const loaded = await import(pathToFileURL(outFile).href)
    const handler = loaded.POST ?? loaded.default?.POST
    if (typeof handler !== 'function') throw new Error('does not export a POST handler')

    // Smoke-invoke the emitted handler with an unauthenticated request. It
    // must run and answer before any network call: 401 (no session) when the
    // Supabase env is present, 500 (server not configured) when it is not.
    const response = await handler(
      new Request('https://verify.local/api', { method: 'POST', body: '{}' }),
    )
    if (!(response instanceof Response)) throw new Error('POST did not return a Response')
    if (response.status !== 401 && response.status !== 500) {
      throw new Error(`unauthenticated request returned ${response.status}, expected 401 or 500`)
    }
    console.log(`  PASS  ${rel.split(sep).join('/')}  (loads; unauthenticated request -> ${response.status})`)
  } catch (error) {
    failed = true
    const message = error instanceof Error ? `${error.name}: ${error.message.split('\n')[0]}` : String(error)
    console.log(`  FAIL  ${rel.split(sep).join('/')}  ->  ${message}`)
  }
}

if (failed) {
  console.log('\nAPI verification FAILED: the deployed functions would not load.')
  process.exit(1)
}
console.log('\nAPI verification passed: all endpoints load in the deployed module format.')
