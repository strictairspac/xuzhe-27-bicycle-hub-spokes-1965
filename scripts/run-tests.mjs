import { build } from 'esbuild'
import { rm, mkdir } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const exec = promisify(execFile)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, '.test-build')
await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })

const entry = path.join(root, 'tests/allocation.test.ts')
const bundle = path.join(outDir, 'allocation.test.mjs')
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: bundle, logLevel: 'warning' })

// 子进程拥有全新模块注册表，每个测试文件内再开的“标签页”互不串扰
try {
  const { stdout, stderr } = await exec(process.execPath, ['--test', bundle], { cwd: root })
  process.stdout.write(stdout)
  if (stderr) process.stderr.write(stderr)
} catch (error) {
  process.stdout.write(error.stdout)
  process.stderr.write(error.stderr)
  process.exitCode = 1
} finally {
  await rm(outDir, { recursive: true, force: true })
}
