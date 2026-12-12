import process from 'node:process'
import console from 'node:console'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const args = process.argv.slice(2)
if (
  args.some((arg) => /^(?:--(?:trace|reporter|add-reporter|output|config)(?:=|$)|-[co])/.test(arg))
) {
  console.error('E2E credential policy forbids overriding capture, output, reporter or config')
  process.exit(1)
}

// Always generate: never reuse a developer's real credentials or database.
const password = randomBytes(32).toString('hex')
const storage = mkdtempSync(join(tmpdir(), 'park-e2e-'))
if (process.env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${password}`)
const child = spawn('corepack', ['pnpm', 'exec', 'playwright', 'test', ...args], {
  env: { ...process.env, PARK_E2E_PASSWORD: password, PARK_E2E_STORAGE: storage },
  stdio: ['inherit', 'pipe', 'pipe'],
})
// Line buffering prevents a password split across stdout/stderr chunks escaping redaction.
for (const [stream, output] of [
  [child.stdout, process.stdout],
  [child.stderr, process.stderr],
]) {
  createInterface({ input: stream }).on('line', (line) =>
    output.write(`${line.replaceAll(password, '[REDACTED]')}\n`)
  )
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('error', () => {
  rmSync(storage, { recursive: true, force: true })
  console.error('Unable to start E2E runner')
  process.exitCode = 1
})
child.on('close', (code) => {
  rmSync(storage, { recursive: true, force: true })
  process.exitCode = code ?? 1
})
