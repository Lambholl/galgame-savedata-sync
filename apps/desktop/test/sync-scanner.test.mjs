import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { GSSIGNORE_FILE_NAME, writeCandidateName } from '@savedata-sync/shared'
import { createDirectoryAdapter } from '../src/backend/directory-adapter.ts'
import { GssIgnoreStore } from '../src/backend/gssignore-store.ts'
import { DesktopSyncScanner } from '../src/backend/sync-scanner.ts'

test('扫描按全局 .gssignore 跳过默认 .nomedia 与排除规则，存档目录内 .gssignore 视作普通文件', async (t) => {
  const base = await mkdtemp(join(await realpath(tmpdir()), 'savedata-scanner-test-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'root')
  const dataDir = join(base, 'data')
  await mkdir(join(root, 'save'), { recursive: true })
  await mkdir(join(root, 'logs'), { recursive: true })
  await mkdir(dataDir, { recursive: true })
  await writeFile(join(root, '.nomedia'), '')
  await writeFile(join(root, 'save', '.nomedia'), '')
  await writeFile(join(root, 'save', 'a.sav'), 'a')
  await writeFile(join(root, 'save', GSSIGNORE_FILE_NAME), 'a.sav\n')
  await writeFile(join(root, 'logs', 'debug.log'), 'log')

  const gssIgnore = new GssIgnoreStore(join(dataDir, GSSIGNORE_FILE_NAME))
  await gssIgnore.ensureDefault()
  const current = await gssIgnore.read()
  await gssIgnore.save(`${current.content}logs/\n`)

  const adapter = await createDirectoryAdapter(join(base, 'control', 'directories.json'))
  const selected = await adapter.registerDirectory(root)
  assert.equal(selected.status, 'success')
  const scanner = new DesktopSyncScanner(adapter, { gssIgnore })
  t.after(() => scanner.stop())
  const state = await scanner.wait(scanner.start(selected.value.rootId).scanId)

  assert.equal(state.status, 'succeeded', JSON.stringify(state.error))
  assert.deepEqual(
    state.snapshot.entries.map((entry) => entry.path.join('/')),
    ['save', 'save/.gssignore', 'save/a.sav'],
  )
})

test('全局 .gssignore 变为目录或含非 UTF-8 字节时不阻断扫描', async (t) => {
  const base = await mkdtemp(join(await realpath(tmpdir()), 'savedata-scanner-test-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'root')
  const dataDir = join(base, 'data')
  await mkdir(root, { recursive: true })
  await mkdir(join(dataDir, GSSIGNORE_FILE_NAME), { recursive: true })
  await writeFile(join(root, 'a.sav'), 'a')

  const gssIgnore = new GssIgnoreStore(join(dataDir, GSSIGNORE_FILE_NAME))
  const readDirState = await gssIgnore.read()
  assert.equal(readDirState.warning, 'is-directory')

  const adapter = await createDirectoryAdapter(join(base, 'control', 'directories.json'))
  const selected = await adapter.registerDirectory(root)
  assert.equal(selected.status, 'success')
  const scanner = new DesktopSyncScanner(adapter, { gssIgnore })
  t.after(() => scanner.stop())
  const state = await scanner.wait(scanner.start(selected.value.rootId).scanId)
  assert.equal(state.status, 'succeeded', JSON.stringify(state.error))
  assert.deepEqual(
    state.snapshot.entries.map((entry) => entry.path.join('/')),
    ['a.sav'],
  )

  await rm(join(dataDir, GSSIGNORE_FILE_NAME), { recursive: true, force: true })
  await writeFile(
    join(dataDir, GSSIGNORE_FILE_NAME),
    Buffer.from([0xff, 0xfe, 0x0a, 0x61, 0x2e, 0x73, 0x61, 0x76, 0x0a]),
  )
  const badUtf8State = await scanner.wait(scanner.start(selected.value.rootId).scanId)
  assert.equal(badUtf8State.status, 'succeeded', JSON.stringify(badUtf8State.error))
  assert.deepEqual(badUtf8State.snapshot.entries, [])
})

test('扫描跳过写入中断留下的候选文件，其余文件照常列出', async (t) => {
  // Windows 的 TEMP 可能含 8.3 别名，夹具与适配器须使用一致的真实路径。
  const base = await mkdtemp(join(await realpath(tmpdir()), 'savedata-scanner-test-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'root')
  await mkdir(join(root, 'save'), { recursive: true })
  await writeFile(join(root, 'save', 'a.sav'), 'a')
  await writeFile(join(root, 'save', writeCandidateName('copy', randomUUID())), 'partial')
  await writeFile(join(root, writeCandidateName('new', randomUUID())), 'partial')

  const adapter = await createDirectoryAdapter(join(base, 'control', 'directories.json'))
  const selected = await adapter.registerDirectory(root)
  assert.equal(selected.status, 'success')
  const scanner = new DesktopSyncScanner(adapter)
  t.after(() => scanner.stop())
  const state = await scanner.wait(scanner.start(selected.value.rootId).scanId)

  assert.equal(state.status, 'succeeded', JSON.stringify(state.error))
  assert.deepEqual(
    state.snapshot.entries.map((entry) => entry.path.join('/')),
    ['save', 'save/a.sav'],
  )
})
