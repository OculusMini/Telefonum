import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { Adb } from '../src/main/adb.ts'
import { HelperLink, installHelper, type PhoneNotification } from '../src/main/helper.ts'
import { parseApps, parseFiles, quote, safePhonePath, windowsName } from '../src/main/phone-data.ts'
import { serverArgs } from '../src/main/session.ts'
import { searchApps } from '../src/renderer/panels.ts'
import { GameEngine } from '../src/shared/game.ts'
import { HidKeyboard, gamepadReport } from '../src/shared/hid.ts'
import type { ControlMessage } from '../src/shared/protocol.ts'
import { DEFAULT_SETTINGS } from '../src/shared/types.ts'

const data = (m: ControlMessage | null) => (m?.type === 'uhidInput' ? [...m.data] : null)

test('ayrı ekran telefonun kendi ekranına dokunmaz, eski Android aynaya döner', () => {
  const s = { ...DEFAULT_SETTINGS, mode: 'ayri', screenOff: true } as const
  const a = serverArgs('1', s, 34)
  assert.ok(a.includes('new_display=') && a.includes('keep_active=true'))
  assert.ok(!a.some((x) => /power_off_on_close|stay_awake/.test(x)))
  assert.ok(!serverArgs('1', s, 28).includes('new_display='))
})

test('gerçek klavye: kısayol, AltGr ve çok tuş', () => {
  const k = new HidKeyboard()
  assert.deepEqual(data(k.key('ShiftLeft', true)), [2, 0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(data(k.key('KeyA', true)), [2, 0, 4, 0, 0, 0, 0, 0])
  assert.deepEqual(data(k.releaseAll()), [0, 0, 0, 0, 0, 0, 0, 0])
  k.key('ControlLeft', true) // Windows'un AltGr ile yolladığı sahte Ctrl
  assert.deepEqual(data(k.key('AltRight', true)), [64, 0, 0, 0, 0, 0, 0, 0])
  k.releaseAll()
  const many = ['KeyA', 'KeyB', 'KeyC', 'KeyD', 'KeyE', 'KeyF', 'KeyG'].map((c) => k.key(c, true)).at(-1)!
  assert.deepEqual(data(many), [0, 0, 1, 1, 1, 1, 1, 1])
  assert.equal(k.key('MediaPlayPause', true), null)
})

test('oyun kolu raporu: orta, tetik, düğme ve yön', () => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
  const idle = gamepadReport({ axes: [0, 0, 0, 0], buttons })
  assert.deepEqual([...idle], [0, 128, 0, 128, 0, 128, 0, 128, 0, 0, 0, 0, 0, 0, 0])
  buttons[0] = buttons[12] = buttons[15] = { pressed: true, value: 1 }
  buttons[7] = { pressed: true, value: 1 }
  const r = gamepadReport({ axes: [1, -1, 0, 0], buttons })
  assert.deepEqual([...r], [255, 255, 0, 0, 0, 128, 0, 128, 0, 0, 255, 127, 1, 0, 2])
})

test('oyun modu: aynı anda yürüme ve ateş, bırakınca parmaklar kalkar', () => {
  const sent: Extract<ControlMessage, { type: 'touch' }>[] = []
  const g = new GameEngine([{ kind: 'stick', x: 0.2, y: 0.8 }, { kind: 'tap', code: 'Space', label: 'Boşluk', x: 0.9, y: 0.9 }], { width: 1000, height: 500 }, (m) => { if (m.type === 'touch') sent.push(m) })
  assert.ok(g.key('KeyW', true))
  assert.ok(g.key('Space', true))
  assert.ok(g.key('Space', true))
  assert.ok(!g.key('KeyQ', true))
  assert.deepEqual(sent.map((m) => [m.pointer, m.action, m.point.x, m.point.y]), [[1, 'down', 200, 400], [1, 'move', 200, 335], [2, 'down', 900, 450]])
  g.key('KeyD', true)
  assert.ok(sent.at(-1)!.point.x > 200 && sent.at(-1)!.point.y < 400)
  g.releaseAll()
  assert.deepEqual(sent.slice(-2).map((m) => m.action), ['up', 'up'])
})

const APPS = '[server] INFO: List of apps:\n * Ayarlar                        com.android.settings\n - WhatsApp                       com.whatsapp\n - Işık                           com.ornek.isik\n - Çok Uzun Adlı Bir Uygulama Örneği\n                                  com.ornek.uzun\n'
test('uygulama listesi ve arama', () => {
  const apps = parseApps(APPS)
  assert.deepEqual(apps.map((a) => a.id).sort(), ['com.android.settings', 'com.ornek.isik', 'com.ornek.uzun', 'com.whatsapp'])
  assert.equal(apps.at(-1)!.name, 'Ayarlar')
  assert.equal(searchApps(apps, 'what')[0]!.name, 'WhatsApp')
  assert.equal(searchApps(apps, 'isik')[0]!.name, 'Işık')
  assert.equal(searchApps(apps, 'cok uzun')[0]!.id, 'com.ornek.uzun')
})

test('dosya listesi, yollar ve adlar güvenli', () => {
  const files = parseFiles('regular file|5|100|eski.jpg\r\nregular file|5|200|a|b.txt\nregular empty file|0|50|bos\ndirectory|1|1|DCIM\nsocket|0|1|x')
  assert.deepEqual(files.map((f) => f.name), ['DCIM', 'a|b.txt', 'eski.jpg', 'bos'])
  assert.throws(() => safePhonePath('/sdcard/../data'))
  assert.throws(() => safePhonePath('/sdcardx'))
  assert.equal(quote("a'; rm -rf /"), `'a'\\''; rm -rf /'`)
  assert.equal(windowsName('a|b?.txt'), 'a_b_.txt')
  assert.equal(windowsName('CON.txt'), '_CON.txt')
})

test('yardımcı: eski imzalı sürüm değiştirilir, bildirim gelir, bağlantı kopunca yenilenir', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'telefonum-h-'))
  process.env.FAKE_DIR = dir
  const adb = new Adb('node', ['test/fake-adb.mjs'])
  writeFileSync(path.join(dir, 'eskiyardimci'), '')
  const r = await installHelper(adb, 'FAKE123', 'yardimci.apk')
  assert.deepEqual(r, { wifi: true, notifications: true, xiaomi: false })
  const calls = readFileSync(path.join(dir, 'calls.log'), 'utf8')
  assert.match(calls, /uninstall com\.telefonum\.yardimci[\s\S]*install -r[\s\S]*pm grant[\s\S]*allow_listener/)

  let n = 0
  const server = net.createServer((s) => {
    s.on('error', () => {})
    n++
    const line = Buffer.from(JSON.stringify({ anahtar: 'k', paket: 'com.whatsapp', uygulama: 'WhatsApp', baslik: 'Ayşe', yazi: `mesaj ${n}` }) + '\n')
    s.write('{"merhaba":1}\n\nbozuk\n')
    // Türkçe harfin ortasından bölünen paket.
    const cut = line.indexOf(Buffer.from('ş')) + 1
    s.write(line.subarray(0, cut))
    setTimeout(() => s.end(line.subarray(cut)), 50)
  }).listen(0, '127.0.0.1')
  await new Promise((done) => server.once('listening', done))
  writeFileSync(path.join(dir, 'helperport'), String((server.address() as net.AddressInfo).port))
  const link = new HelperLink(adb, async () => 'FAKE123', 50)
  t.after(async () => { link.stop(); server.close(); await new Promise((d) => setTimeout(d, 200)); rmSync(dir, { recursive: true, force: true }) })
  const got: PhoneNotification[] = []
  await new Promise<void>((done) => { link.on('notification', (x) => { got.push(x); if (got.length === 2) done() }); link.start() })
  assert.deepEqual(got.map((x) => [x.baslik, x.yazi]), [['Ayşe', 'mesaj 1'], ['Ayşe', 'mesaj 2']])
})
