import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { Adb } from '../src/main/adb.ts'
import { Controller } from '../src/main/controller.ts'
import { DEFAULT_SETTINGS, type AppEvent } from '../src/shared/types.ts'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function setup(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'telefonum-c-'))
  const set = (n: string) => writeFileSync(path.join(dir, n), '')
  const unset = (n: string) => rmSync(path.join(dir, n), { force: true })
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=64x128:r=30:d=1', '-c:v', 'libx264', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-x264-params', 'slices=1:sliced-threads=0', '-f', 'h264', path.join(dir, 'portrait.h264')])
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1:r=48000', '-c:a', 'libopus', '-f', 'ogg', path.join(dir, 'tone.opus')])
  process.env.FAKE_DIR = dir
  set('usb')
  const events: AppEvent[] = []
  const log: string[] = []
  const c = new Controller({
    adb: new Adb('node', ['test/fake-adb.mjs']), jar: 'x', save() {}, readClipboard: async () => '', writeClipboard() {},
    store: { settings: { ...DEFAULT_SETTINGS }, known: {} }, retryDelays: [300, 300, 300, 300, 300], log: (l) => log.push(l),
  })
  c.on('event', (e) => events.push(e))
  t.after(async () => { c.dispose(); await sleep(300); rmSync(dir, { recursive: true, force: true }) })
  const phases = () => events.flatMap((e) => (e.type === 'status' ? [e.status.phase] : []))
  const until = async (fn: () => boolean) => { for (let i = 0; i < 100; i++) { if (fn()) return; await sleep(100) } throw new Error('zaman aşımı ' + phases() + '\n' + log.join('\n')) }
  const servers = () => existsSync(path.join(dir, 'calls.log')) ? readFileSync(path.join(dir, 'calls.log'), 'utf8').split('\n').filter((l) => l.includes('scrcpy.Server')) : []
  const control = () => existsSync(path.join(dir, 'control.jsonl')) ? readFileSync(path.join(dir, 'control.jsonl'), 'utf8') : ''
  await c.refresh()
  return { control, c, events, log, set, unset, phases, until, servers }
}

test('ses kaydı sunucuyu çökertirse sessiz devam edilir ve bağlantı bir daha kopmaz', async (t) => {
  const x = await setup(t)
  x.set('audiocrash')
  await x.c.connect('FAKE123')
  await x.until(() => x.phases().filter((p) => p === 'connected').length === 2)
  await sleep(1500)
  assert.equal(x.phases().at(-1), 'connected')
  assert.equal(x.servers().length, 2)
  assert.ok(x.servers()[1]!.includes('audio=false'))
  assert.ok(x.log.some((l) => l.includes('Audio encoding error')), 'neden kayda geçmedi')
})

test('kablo çıkarsa ses suçlanmaz; telefon dönünce aynı ayarlarla bağlanır', async (t) => {
  const x = await setup(t)
  await x.c.connect('FAKE123')
  x.unset('usb'); x.set('drop')
  await x.until(() => x.phases().at(-1) === 'connecting')
  await x.until(() => x.log.some((l) => l.includes('telefon adb listesinde yok')))
  x.unset('drop'); x.set('usb')
  await x.until(() => x.phases().at(-1) === 'connected')
  assert.ok(!x.servers().at(-1)!.includes('audio=false'))
})

test('telefonun ekranı her bağlanışta kapatılır, uyku engellenir, çıkışta ekran yanmaz', async (t) => {
  const x = await setup(t)
  await x.c.connect('FAKE123')
  await x.until(() => x.control().includes('"display","on":0'))
  assert.match(x.servers()[0]!, /keep_active=true.*power_off_on_close=true/)
  x.set('drop')
  await x.until(() => x.phases().at(-1) === 'connecting')
  x.unset('drop')
  await x.until(() => x.control().split('"display","on":0').length === 3)
})

test('uyuyup ağda görünmeyen telefon listede kalır ve son adresinden bağlanır', async (t) => {
  const x = await setup(t)
  await x.c.setupWifi('FAKE123')
  x.unset('usb'); x.unset('connected'); x.set('nomdns')
  await x.c.refresh()
  await x.until(() => x.phases().at(-1) === 'connected')
  assert.ok(x.events.some((e) => e.type === 'phones' && e.phones[0]?.state === 'hidden'))
})
