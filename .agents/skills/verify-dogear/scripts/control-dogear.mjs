#!/usr/bin/env node
// Drives the built Dogear app for the verify-dogear skill. Usage is in ../SKILL.md.
//
// `launch` starts a detached daemon that holds one Electron app (through the E2E `launch()`
// helper) on a temporary data folder. Every other command sends one step to that daemon.
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import process from 'node:process'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const self = fileURLToPath(import.meta.url)
const root = resolve(dirname(self), '../../../..')
const home = join(root, '.verify-dogear')
const built = join(root, 'out/main/index.js')
const DATA_PREFIX = 'dogear-verify-'
const READY_HEADING = 'Your library'
const windows = process.platform === 'win32'

const statePath = (session) => join(home, 'sessions', `${session}.json`)

function readState(session) {
  try {
    return JSON.parse(readFileSync(statePath(session), 'utf8'))
  } catch {
    return null
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0)

    return true
  } catch {
    return false
  }
}

function commandOf(pid) {
  const [file, ...args] = windows
    ? [
        'powershell',
        '-NoProfile',
        '-Command',
        `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`,
      ]
    : ['ps', '-p', String(pid), '-o', 'command=']

  try {
    return execFileSync(file, args, { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

function git(...args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim()
  } catch {
    return ''
  }
}

function newestMtime(directory) {
  let newest = 0

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    const time = entry.isDirectory() ? newestMtime(path) : statSync(path).mtimeMs

    if (time > newest) newest = time
  }

  return newest
}

function log(evidence, entry) {
  appendFileSync(
    join(evidence, 'log.jsonl'),
    `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`,
  )
}

function removeData(data) {
  // Only ever delete a folder this script created.
  if (data && basename(data).startsWith(DATA_PREFIX) && data.startsWith(tmpdir()))
    // Windows holds the files of a killed process for a moment.
    rmSync(data, { recursive: true, force: true, maxRetries: 10 })
}

// Daemon

async function daemon(session, options) {
  const { expect } = await import('@playwright/test')
  const helpers = await import(pathToFileURL(join(root, 'tests/e2e/helpers.ts')).href)
  const token = randomUUID()
  const data = mkdtempSync(join(tmpdir(), DATA_PREFIX))
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const evidence = join(home, 'evidence', `${session}-${stamp}`)
  const errors = []
  let app = null
  let page = null
  let closing = false
  let counter = 0
  let record = null

  mkdirSync(evidence, { recursive: true })

  async function start(now) {
    app = await helpers.launch(data, now)
    const current = app

    current.on('close', () => {
      if (app === current) app = null
    })

    page = await app.firstWindow()
    page.setDefaultTimeout(10_000)
    page.on('pageerror', (error) => errors.push(error.message))

    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })

    // Ready means usable: the library has rendered, so the database and IPC answered.
    await expect(page.getByRole('heading', { name: READY_HEADING })).toBeVisible()
  }

  async function shutdown() {
    closing = true
    await app?.close().catch(() => undefined)
    if (!options.keepData) removeData(data)

    rmSync(statePath(session), { force: true })
  }

  const pattern = (value) => {
    const match = /^\/(.*)\/([a-z]*)$/.exec(value ?? '')

    return match ? new RegExp(match[1], match[2]) : value
  }

  function build(base, args) {
    const scope = args.in ? base.locator(args.in) : base
    let target

    if ([args.role, args.text, args.css].filter(Boolean).length > 1)
      throw new Error('Give one of --role, --text or --css. Use --in <css> to narrow the search.')

    if (args.role)
      target = scope.getByRole(args.role, { name: pattern(args.name), exact: args.exact })
    else if (args.text) target = scope.getByText(pattern(args.text), { exact: args.exact })
    else if (args.css) target = scope.locator(args.css)
    else throw new Error('Give a target: --role [--name], --text or --css.')

    return args.nth === undefined ? target : target.nth(Number(args.nth))
  }

  // Foliate renders each EPUB section in a blob: frame inside closed shadow roots and replaces
  // those frames while it paginates, so an EPUB target is polled across the live frames.
  async function locate(args) {
    if (args.frame !== 'epub') return build(page, args)

    const deadline = Date.now() + Number(args.timeout ?? 10_000)

    while (Date.now() < deadline) {
      for (const frame of page.frames()) {
        if (!frame.url().startsWith('blob:')) continue

        const target = build(frame, args)

        if (
          await target
            .first()
            .isVisible()
            .catch(() => false)
        )
          return target
      }

      await sleep(100)
    }

    throw new Error('No visible EPUB frame holds that target.')
  }

  const fractions = (value, flag) => {
    const [x, y] = String(value ?? '')
      .split(',')
      .map(Number)

    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`${flag} needs "x,y" in 0..1.`)

    return { x, y }
  }

  async function pointIn(args, value, flag) {
    const box = await (await locate(args)).boundingBox()

    if (!box) throw new Error('The target is not visible.')

    const at = fractions(value, flag)
    const point = { x: box.x + box.width * at.x, y: box.y + box.height * at.y }

    const view = await page.evaluate(() => ({
      width: globalThis.innerWidth,
      height: globalThis.innerHeight,
    }))

    // The mouse cannot reach what is scrolled out of the window, and the app would ignore it.
    if (point.x < 0 || point.y < 0 || point.x > view.width || point.y > view.height)
      throw new Error(
        `${flag} ${value} is outside the window (${Math.round(point.x)},${Math.round(point.y)} ` +
          `of ${view.width}x${view.height}). Scroll, zoom out, or pick a visible point.`,
      )

    return point
  }

  const artifact = (path, fallback) => {
    const name = path ?? `${String(++counter).padStart(3, '0')}-${fallback}`
    const full = isAbsolute(name) ? name : join(evidence, name)

    mkdirSync(dirname(full), { recursive: true })

    return full
  }

  const ops = {
    async status() {
      return {
        appPid: app?.process().pid ?? null,
        appAlive: Boolean(app),
        url: app ? page.url() : null,
        title: app ? await page.title() : null,
        rendererErrors: errors.length,
      }
    },
    async import(args) {
      if (!existsSync(args.file)) throw new Error(`No such file: ${args.file}`)

      // The native file dialog is the one stub, as in the E2E tests. Everything after it is real.
      await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, args.file)

      await page.getByRole('button', { name: args.name ?? 'Import', exact: true }).click()
    },
    async export(args) {
      // The native save dialog is stubbed like the open one. The reader's own dialog must be open.
      // With --cancel it answers as if the reader canceled the save dialog.
      await helpers.answerSaveDialog(app, args.cancel ? null : args.file)

      await page
        .getByRole('dialog', { name: 'Export book' })
        .getByRole('button', { name: 'Export…', exact: true })
        .click()
    },
    async drop(args) {
      if (!existsSync(args.file)) throw new Error(`No such file: ${args.file}`)

      // A real OS file drag, sent through Chromium's input pipeline so the file keeps its path.
      const cdp = await page.context().newCDPSession(page)

      const size = await page.evaluate(() => ({
        x: globalThis.innerWidth / 2,
        y: globalThis.innerHeight / 2,
      }))

      const drag = { ...size, data: { items: [], files: [args.file], dragOperationsMask: 1 } }

      for (const type of ['dragEnter', 'dragOver', 'drop'])
        await cdp.send('Input.dispatchDragEvent', { type, ...drag })

      await cdp.detach()
    },
    async click(args) {
      await (await locate(args)).click()
    },
    async hover(args) {
      await (await locate(args)).hover()
    },
    async fill(args) {
      await (await locate(args)).fill(args.value ?? '')
    },
    async press(args) {
      if (!args.key) throw new Error('press needs --key.')

      if (args.role || args.text || args.css) await (await locate(args)).press(args.key)
      else await page.keyboard.press(args.key)
    },
    async 'select-text'(args) {
      await helpers.selectWithMouse(page, await locate(args))
    },
    async 'click-text'(args) {
      await helpers.clickText(page, await locate(args))
    },
    async 'click-at'(args) {
      const point = await pointIn(args, args.at, '--at')

      await page.mouse.click(point.x, point.y)
    },
    async drag(args) {
      const from = await pointIn(args, args.from, '--from')
      const to = await pointIn(args, args.to, '--to')

      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y, { steps: 20 })
      await page.mouse.up()
    },
    async wait(args) {
      const target = await locate(args)
      const timeout = Number(args.timeout ?? 10_000)

      if (args.count !== undefined)
        await expect(target).toHaveCount(Number(args.count), { timeout })
      else if (args.attr)
        await expect(target).toHaveAttribute(args.attr, args.value ?? '', { timeout })
      else if (args.contains) await expect(target).toContainText(args.contains, { timeout })
      else if (args.value !== undefined) await expect(target).toHaveValue(args.value, { timeout })
      else await target.waitFor({ state: args.state ?? 'visible', timeout })
    },
    async get(args) {
      const target = await locate(args)
      const count = await target.count()

      if (!count) return { count }

      const first = target.first()
      // SVG marks (ink strokes) have no innerText, so read the text content instead.
      const text = await first.evaluate((element) => element.innerText ?? element.textContent ?? '')
      const result = { count, text: text.trim().slice(0, 2000) }
      const value = await first.inputValue({ timeout: 500 }).catch(() => undefined)

      if (value !== undefined) result.value = value
      if (args.attr) result[args.attr] = await first.getAttribute(args.attr)

      return result
    },
    async resize(args) {
      await app.evaluate(
        ({ BrowserWindow }, size) => {
          BrowserWindow.getAllWindows()[0].setSize(size.width, size.height)
        },
        { width: Number(args.width), height: Number(args.height) },
      )
    },
    async snapshot(args) {
      const path = artifact(args.path, 'snapshot.aria.yml')
      const text = await page.locator('body').ariaSnapshot()

      writeFileSync(path, `${text}\n`)

      return { path, snapshot: text }
    },
    async screenshot(args) {
      const path = artifact(args.path, 'screenshot.png')

      if (args.role || args.text || args.css) await (await locate(args)).screenshot({ path })
      else await page.screenshot({ path })

      return { path }
    },
    async errors() {
      return { rendererErrors: errors }
    },
    async relaunch(args) {
      // A normal quit, so main flushes progress and closes the database like a real exit.
      await app?.close()
      await start(args.now)
      record = { ...record, now: args.now ?? null, startedAt: new Date().toISOString() }
      writeFileSync(statePath(session), JSON.stringify(record, null, 2))

      return { appPid: app.process().pid, now: args.now ?? null }
    },
    async run(args) {
      const module = await import(
        `${pathToFileURL(resolve(root, args.file)).href}?at=${Date.now()}`
      )

      const result = await module.default({
        app,
        page,
        expect,
        helpers,
        data,
        evidence,
        args: args.rest ?? [],
        relaunch: async (now) => {
          await ops.relaunch({ now })

          return { app, page }
        },
      })

      return result ?? null
    },
  }

  const needsApp = (op) => op !== 'status' && op !== 'errors' && op !== 'relaunch'
  let queue = Promise.resolve()

  const server = createServer((incoming, response) => {
    let body = ''

    incoming.on('data', (chunk) => (body += chunk))

    incoming.on('end', () => {
      // One step at a time, in arrival order.
      queue = queue.then(async () => {
        let reply
        let op = '?'
        let args = {}

        try {
          const message = JSON.parse(body)

          if (message.token !== token) throw new Error('Wrong token: not this session.')

          op = message.op
          args = message.args ?? {}

          if (op === 'stop') {
            log(evidence, { op, ok: true })
            await shutdown()
            reply = { ok: true, result: { stopped: true, evidence } }
          } else if (!ops[op]) {
            throw new Error(`Unknown command: ${op}`)
          } else if (needsApp(op) && !app) {
            throw new Error('The app is not running. Use `relaunch`, or `stop` and `launch`.')
          } else {
            const result = (await ops[op](args)) ?? { done: op }

            log(evidence, { op, args, ok: true, result })
            reply = { ok: true, result }
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)

          if (existsSync(evidence)) log(evidence, { op, args, ok: false, error: message })

          reply = { ok: false, error: message }
        }

        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify(reply))
        if (closing) server.close(() => process.exit(0))
      })
    })
  })

  for (const signal of ['SIGTERM', 'SIGINT'])
    process.on(signal, () => void shutdown().finally(() => process.exit(0)))

  try {
    await start(options.now)
    await new Promise((done) => server.listen(0, '127.0.0.1', done))

    record = {
      session,
      token,
      port: server.address().port,
      daemonPid: process.pid,
      data,
      evidence,
      head: git('rev-parse', 'HEAD'),
      startedAt: new Date().toISOString(),
      now: options.now ?? null,
      visible: Boolean(options.visible),
    }

    writeFileSync(statePath(session), JSON.stringify(record, null, 2))
  } catch (error) {
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error)

    await app?.close().catch(() => undefined)
    removeData(data)
    writeFileSync(statePath(session), JSON.stringify({ session, error: message }))
    process.exit(1)
  }
}

// Client

function send(state, op, args) {
  return new Promise((done, fail) => {
    const outgoing = request(
      { host: '127.0.0.1', port: state.port, method: 'POST', timeout: 600_000 },
      (response) => {
        let body = ''

        response.on('data', (chunk) => (body += chunk))
        response.on('end', () => done(JSON.parse(body)))
      },
    )

    outgoing.on('error', fail)
    outgoing.end(JSON.stringify({ token: state.token, op, args }))
  })
}

function print(value) {
  console.log(JSON.stringify(value, null, 2))
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

function buildProblems() {
  if (!existsSync(built)) return ['The app is not built. Run `pnpm build`.']

  return newestMtime(join(root, 'src')) > statSync(built).mtimeMs
    ? ['`src/` is newer than `out/`. Run `pnpm build`, then `relaunch`.']
    : []
}

async function launchCommand(session, values) {
  const existing = readState(session)

  if (existing?.daemonPid && alive(existing.daemonPid))
    fail(
      `Session "${session}" is already running (daemon ${existing.daemonPid}). ` +
        'Drive it, `stop` it, or pick another --session.',
    )

  if (!existsSync(built)) fail('The app is not built. Run `pnpm build` first.')

  mkdirSync(join(home, 'sessions'), { recursive: true })
  rmSync(statePath(session), { force: true })

  const logPath = join(home, 'sessions', `${session}.log`)
  const output = openSync(logPath, 'w')
  const env = { ...process.env }

  if (values.visible) env.DOGEAR_E2E_VISIBLE = '1'
  else delete env.DOGEAR_E2E_VISIBLE

  const options = { now: values.now, visible: values.visible, keepData: values['keep-data'] }

  const child = spawn(process.execPath, [self, '__daemon', session, JSON.stringify(options)], {
    cwd: root,
    env,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', output, output],
  })

  child.unref()

  for (let attempt = 0; attempt < 600; attempt++) {
    const state = readState(session)

    if (state?.error) {
      rmSync(statePath(session), { force: true })
      fail(`Dogear did not start.\n${state.error}\nDaemon log: ${logPath}`)
    }

    if (state?.port) {
      return print({ ready: true, ...state, token: undefined, build: buildProblems() })
    }

    if (child.exitCode !== null) fail(`The daemon exited early. Daemon log: ${logPath}`)

    await sleep(100)
  }

  fail(`Dogear was not ready after 60 s. Daemon log: ${logPath}`)
}

// Read-only: answers "is this instance worth driving?".
async function doctorCommand(session) {
  const state = readState(session)
  const problems = buildProblems()
  const report = { session, running: false }

  if (!state?.port) {
    problems.push(`No session "${session}". Run \`launch\`.`)
  } else if (!alive(state.daemonPid)) {
    problems.push(`Daemon ${state.daemonPid} is gone. Run \`stop\` to clear it, then \`launch\`.`)
  } else {
    const reply = await send(state, 'status', {}).catch((error) => ({ ok: false, error }))

    if (!reply.ok) {
      problems.push(`The daemon did not answer with this session's token: ${reply.error}`)
    } else {
      Object.assign(report, reply.result, { running: reply.result.appAlive })
      if (!reply.result.appAlive) problems.push('The Electron app has exited. Run `relaunch`.')
      if (reply.result.rendererErrors)
        problems.push(`${reply.result.rendererErrors} renderer error(s). See \`errors\`.`)
    }

    const database = join(state.data, 'dogear.db')

    if (existsSync(database)) {
      const db = new DatabaseSync(database, { readOnly: true })

      report.schemaVersion = db.prepare('PRAGMA user_version').get().user_version
      report.books = db.prepare('SELECT count(*) AS n FROM books').get().n
      db.close()
    } else {
      problems.push(`No database in the data folder ${state.data}.`)
    }

    const head = git('rev-parse', 'HEAD')

    if (head !== state.head)
      problems.push(`Launched at commit ${state.head}, but HEAD is now ${head}.`)

    if (existsSync(built) && statSync(built).mtimeMs > Date.parse(state.startedAt))
      problems.push('`out/` was rebuilt after launch. Run `relaunch` to load the new build.')

    Object.assign(report, {
      daemonPid: state.daemonPid,
      data: state.data,
      evidence: state.evidence,
      now: state.now,
      visible: state.visible,
      head: state.head,
    })
  }

  print({ ok: problems.length === 0, ...report, problems })
  process.exit(problems.length ? 1 : 0)
}

async function stopCommand(session) {
  const state = readState(session)

  if (!state) return print({ stopped: false, reason: `No session "${session}".` })

  const reply = state.port ? await send(state, 'stop', {}).catch(() => null) : null

  if (reply?.ok) return print(reply.result)

  // The daemon did not answer. Stop only the recorded processes, and only if they are still ours.
  // Windows quotes a script path that has spaces.
  const command = state.daemonPid ? commandOf(state.daemonPid).replaceAll('"', '') : ''

  if (command.includes(`control-dogear.mjs __daemon ${session} `)) {
    // On Windows a signal ends the daemon before it can close the app, so end both.
    if (windows) execFileSync('taskkill', ['/pid', String(state.daemonPid), '/t', '/f'])
    else process.kill(state.daemonPid, 'SIGTERM')

    for (let attempt = 0; attempt < 50 && alive(state.daemonPid); attempt++) await sleep(100)
  }

  removeData(state.data)
  rmSync(statePath(session), { force: true })
  print({ stopped: true, forced: true, evidence: state.evidence ?? null })
}

function dbCommand(session, sql) {
  const state = readState(session)

  if (!state?.data) fail(`No session "${session}". Run \`launch\`.`)

  if (!sql) fail('db needs one SQL statement.')

  // Read-only, and safe while the app runs: SQLite WAL allows another reader.
  const db = new DatabaseSync(join(state.data, 'dogear.db'), { readOnly: true })

  try {
    const rows = db.prepare(sql).all()

    log(state.evidence, { op: 'db', args: { sql }, ok: true, result: rows })
    print(rows)
  } catch (error) {
    log(state.evidence, { op: 'db', args: { sql }, ok: false, error: error.message })
    console.error(error.message)
    process.exitCode = 1
  } finally {
    db.close()
  }
}

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    session: { type: 'string', default: 'default' },
    now: { type: 'string' },
    visible: { type: 'boolean' },
    'keep-data': { type: 'boolean' },
    cancel: { type: 'boolean' },
    role: { type: 'string' },
    name: { type: 'string' },
    exact: { type: 'boolean' },
    text: { type: 'string' },
    css: { type: 'string' },
    in: { type: 'string' },
    nth: { type: 'string' },
    frame: { type: 'string' },
    value: { type: 'string' },
    key: { type: 'string' },
    path: { type: 'string' },
    attr: { type: 'string' },
    state: { type: 'string' },
    count: { type: 'string' },
    contains: { type: 'string' },
    at: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    width: { type: 'string' },
    height: { type: 'string' },
    timeout: { type: 'string' },
  },
})

const [command, ...rest] = positionals
const { session, ...args } = values

if (command === '__daemon') {
  await daemon(rest[0], JSON.parse(rest[1] ?? '{}'))
} else if (command === 'launch') {
  await launchCommand(session, values)
} else if (command === 'doctor') {
  await doctorCommand(session)
} else if (command === 'stop') {
  await stopCommand(session)
} else if (command === 'db') {
  dbCommand(session, rest[0])
} else if (!command) {
  fail('Usage: control-dogear.mjs <command> [options]. Commands are listed in the skill.')
} else {
  const state = readState(session)

  if (!state?.port) fail(`No session "${session}". Run \`launch\`.`)

  if (['import', 'export', 'drop', 'run'].includes(command)) {
    const cancel = command === 'export' && args.cancel

    if (!rest[0] && !cancel) fail(`${command} needs a file path.`)

    args.file = rest[0] ? resolve(rest[0]) : null
    args.rest = rest.slice(1)
  }

  const reply = await send(state, command, args).catch((error) => ({
    ok: false,
    error: `The daemon is unreachable (${error.message}). Run \`doctor\`.`,
  }))

  if (!reply.ok) fail(reply.error)

  print(reply.result)
}
