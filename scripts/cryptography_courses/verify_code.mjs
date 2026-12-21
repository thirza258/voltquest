#!/usr/bin/env node
/**
 * Authoring check for cryptography course code (docs/CRYPTOGRAPHY.md §4.2–4.3):
 *   - the exercise solution passes every visible and hidden test in the real playground harness;
 *   - the guided starter and the independent template each fail at least one visible test;
 *   - the Python companion runs with the backend virtual environment and prints `PASS <id>` last;
 *   - a C companion (three courses) compiles with -Wall -Wextra -Werror and prints `PASS <id>` last;
 *   - with --dump FILE (from `generate_cryptography_json.py --check --partial --dump FILE`), every
 *     lesson check is replayed on the engine's check functions when they exist.
 *
 *   node scripts/cryptography_courses/verify_code.mjs [course-id …] [--dump FILE]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const codeDir = path.join(here, 'code')
const { runTests } = await import(pathToFileURL(path.join(root, 'frontend/src/features/cryptography/playground/harness.js')))
const venvPython = path.join(root, 'backend/.venv/bin/python')
const python = fs.existsSync(venvPython) ? venvPython : 'python3'

const args = process.argv.slice(2)
const dumpIndex = args.indexOf('--dump')
const dumpFile = dumpIndex >= 0 ? args.splice(dumpIndex, 2)[1] : null
const ids = args.length ? args : fs.readdirSync(codeDir).filter(name => fs.statSync(path.join(codeDir, name)).isDirectory()).sort()

let failures = 0
const report = (ok, id, message) => {
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id}: ${message}`)
}

function lastLine(text) {
  return text.trim().split('\n').at(-1)?.trim() ?? ''
}

for (const id of ids) {
  const folder = path.join(codeDir, id)
  if (!fs.existsSync(folder)) { report(false, id, 'no code folder'); continue }
  try {
    const exercise = JSON.parse(fs.readFileSync(path.join(folder, 'exercise.json'), 'utf8'))
    const read = name => fs.readFileSync(path.join(folder, `${name}.js`), 'utf8')
    const all = [...exercise.tests, ...exercise.hiddenTests]
    const solution = await runTests({ source: read('solution'), entry: exercise.entry, tests: all })
    const failed = solution.results.filter(result => !result.passed)
    report(solution.compiled && !failed.length, id, solution.compiled
      ? `solution passes ${solution.passed}/${solution.total}${failed.length ? ` — failing: ${failed.map(result => `${result.name} (${result.error ?? `got ${JSON.stringify(result.actual)}`})`).join('; ')}` : ''}`
      : `solution does not compile: ${solution.error}`)
    for (const name of ['starter', 'template']) {
      const run = await runTests({ source: read(name), entry: exercise.entry, tests: exercise.tests })
      report(run.compiled ? run.passed < run.total : true, id, `${name} ${run.compiled ? `passes ${run.passed}/${run.total} (must fail at least one)` : `does not compile (${run.error})`}`)
    }
  } catch (error) {
    report(false, id, `exercise: ${error.message}`)
  }
  const companion = path.join(folder, `${id}.py`)
  if (fs.existsSync(companion)) {
    try {
      const started = Date.now()
      const output = execFileSync(python, ['-I', companion], { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] })
      const line = lastLine(output)
      report(line === `PASS ${id}`, id, `python companion ${line === `PASS ${id}` ? 'passes' : `last line is "${line}"`} (${Date.now() - started} ms)`)
    } catch (error) {
      report(false, id, `python companion failed: ${(error.stderr || error.stdout || error.message).toString().trim().split('\n').slice(-3).join(' | ')}`)
    }
  } else report(false, id, `missing ${id}.py`)
  const cFile = path.join(folder, `${id}.c`)
  if (fs.existsSync(cFile)) {
    const binary = path.join(os.tmpdir(), `vq-${id}-${process.pid}`)
    try {
      execFileSync('cc', ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-o', binary, cFile], { stdio: ['ignore', 'pipe', 'pipe'] })
      const line = lastLine(execFileSync(binary, [], { encoding: 'utf8', timeout: 20000 }))
      report(line === `PASS ${id}`, id, `C companion ${line === `PASS ${id}` ? 'passes' : `last line is "${line}"`}`)
    } catch (error) {
      report(false, id, `C companion failed: ${(error.stderr || error.stdout || error.message).toString().trim().split('\n').slice(-3).join(' | ')}`)
    } finally {
      fs.rmSync(binary, { force: true })
    }
  }
}

if (dumpFile) {
  const checksFile = path.join(root, 'frontend/src/engine/cryptography/checks.js')
  if (!fs.existsSync(checksFile)) console.log('skip lesson checks: engine/cryptography/checks.js does not exist yet')
  else {
    const { runCheck } = await import(pathToFileURL(checksFile))
    const { courses } = JSON.parse(fs.readFileSync(dumpFile, 'utf8'))
    for (const course of courses) {
      for (const lesson of course.lessons) {
        for (const check of lesson.checks ?? []) {
          try {
            const actual = await runCheck(check.fn, check.args)
            report(actual === check.expect, lesson.id, `${check.fn}(${check.args.map(value => JSON.stringify(value)).join(', ')}) = ${JSON.stringify(actual)}${actual === check.expect ? '' : `, expected ${JSON.stringify(check.expect)}`}`)
          } catch (error) {
            report(false, lesson.id, `${check.fn}: ${error.message}`)
          }
        }
      }
    }
  }
}

console.log(failures ? `\n${failures} problem(s).` : '\nAll checks passed.')
process.exit(failures ? 1 : 0)
