// Gerçek uygulamayı sahte telefonla uçtan uca çalıştırır.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import electronPath from 'electron'
import { _electron } from 'playwright-core'

const dir = mkdtempSync(path.join(tmpdir(), 'telefonum-e2e-'))
const shots = process.env.SHOTS ?? path.join(dir, 'shots')
mkdirSync(shots, { recursive: true })
const user = path.join(dir, 'user'); mkdirSync(user)
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a])
const x264 = ['-c:v', 'libx264', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-g', '30', '-x264-params', 'slices=1:sliced-threads=0', '-f', 'h264']
ff('-f', 'lavfi', '-i', 'testsrc2=s=480x1040:r=30:d=3', ...x264, path.join(dir, 'portrait.h264'))
ff('-f', 'lavfi', '-i', 'testsrc2=s=1040x480:r=30:d=3', ...x264, path.join(dir, 'landscape.h264'))
ff('-f', 'lavfi', '-i', 'sine=440:d=3:r=48000', '-ac', '2', '-c:a', 'libopus', '-f', 'ogg', path.join(dir, 'tone.opus'))
ff('-f', 'lavfi', '-i', 'testsrc2=s=480x1040', '-frames:v', '1', path.join(dir, 'screen.png'))

const set = (n, v = '') => writeFileSync(path.join(dir, n), v)
const unset = (n) => rmSync(path.join(dir, n), { force: true })
const log = () => existsSync(path.join(dir, 'control.jsonl')) ? readFileSync(path.join(dir, 'control.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
const saved = (k) => { const d = path.join(user, k, 'Telefonum'); return existsSync(d) ? readdirSync(d).map((x) => path.join(d, x)) : [] }
const clearLog = () => set('control.jsonl')
async function until(what, fn, ms = 15000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) throw new Error(`Zaman aşımı: ${what}\n${JSON.stringify(log().slice(-10))}`)
    await new Promise((r) => setTimeout(r, 100))
  }
}
const step = (s) => console.log('✓', s)

const app = await _electron.launch({
  executablePath: electronPath, args: [process.env.APP ?? '.', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  env: { ...process.env, TELEFONUM_FAKE_ADB: path.resolve('test/fake-adb.mjs'), TELEFONUM_TEST_DIR: user, FAKE_DIR: dir },
})
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(String(e)))
  const shot = (n) => page.screenshot({ path: path.join(shots, n + '.png') })
  const visible = (sel) => page.locator(sel).isVisible()

  await page.getByText('Telefonunu bağla').waitFor(); await page.waitForTimeout(300)
  await shot('1-bos'); step('telefon yokken adımlar görünür')

  set('usb', 'unauthorized')
  await page.getByText('Telefondaki izin penceresini onayla').waitFor(); step('izin beklendiği söylenir')

  set('usb')
  await page.getByRole('button', { name: "Wi-Fi'yi kur" }).click()
  await page.getByText('Artık kabloyu çıkarabilirsin').waitFor()
  await shot('2-telefon'); step('Wi-Fi kurulur')
  unset('usb')
  await until('Wi-Fi satırı', async () => (await page.locator('.phone .muted').textContent().catch(() => '')) === 'Wi-Fi')
  if (await visible('#connect')) await page.getByRole('button', { name: 'Bağlan', exact: true }).click({ timeout: 3000 }).catch(() => {})

  await page.locator('#screen').waitFor()
  const stats = () => page.evaluate(() => window.__stats())
  await until('görüntü ve ses', async () => { const s = await stats(); return s.frames > 20 && s.audio > 10 })
  const colors = await page.evaluate(() => { const c = document.querySelector('canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const s = new Set(); for (let i = 0; i < d.length; i += 4000) s.add(d[i] >> 5 << 6 | d[i + 1] >> 5 << 3 | d[i + 2] >> 5); return s.size })
  assert.ok(colors > 8, 'görüntü boş'); await shot('3-bagli'); step('görüntü ve ses Wi-Fi üzerinden çözülür')

  clearLog()
  const box = await page.locator('#screen').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * .75)
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2, box.y + box.height * .25, { steps: 5 }); await page.mouse.up()
  const touches = await until('dokunma', () => { const t = log().filter((x) => x.t === 'touch'); return t.at(-1)?.a === 1 && t })
  assert.deepEqual([touches[0].a, touches[0].w, touches[0].h], [0, 480, 1040])
  assert.ok(Math.abs(touches[0].x - 240) <= 2 && Math.abs(touches[0].y - 780) <= 3 && Math.abs(touches.at(-1).y - 260) <= 3, JSON.stringify(touches))
  step('kaydırma doğru noktalara gider')

  clearLog()
  await page.mouse.wheel(0, 100); await page.mouse.click(box.x + 20, box.y + 50, { button: 'right' })
  await until('tekerlek ve geri', () => log().some((x) => x.t === 'scroll' && x.v < 0) && log().filter((x) => x.t === 'back').length === 2)
  step('tekerlek kaydırır, sağ tık geri gider')

  clearLog()
  await page.keyboard.type('Merhaba ışığım çok güzel', { delay: 15 }); await page.keyboard.press('Enter')
  await until('yazı', () => log().some((x) => x.t === 'key' && x.k === 66 && x.a === 1))
  assert.equal(log().filter((x) => x.t === 'text' || x.t === 'paste').map((x) => x.s).join(''), 'Merhaba ışığım çok güzel')
  assert.equal(log().findIndex((x) => x.t === 'key'), log().length - 2, 'Enter yazının önüne geçti')
  step('Türkçe yazı eksiksiz ve sırayla gider')

  await app.evaluate(({ clipboard }) => clipboard.writeText('pano ğüş'))
  clearLog(); await page.keyboard.press('Control+v'); await until('yapıştır', () => log().some((x) => x.t === 'paste' && x.s === 'pano ğüş'))
  await page.keyboard.press('Control+c')
  await until('kopyala', async () => (await app.evaluate(({ clipboard }) => clipboard.readText())) === 'telefondan şey')
  step('pano iki yönde çalışır')

  clearLog()
  for (const n of ['Geri', 'Ana ekran', 'Son uygulamalar', 'Telefonun kendi ekranını kapat']) await page.getByRole('button', { name: n, exact: true }).click()
  await until('tuşlar', () => log().some((x) => x.k === 3) && log().some((x) => x.k === 187) && log().some((x) => x.t === 'display' && x.on === 1))
  await page.getByRole('button', { name: 'Ekran görüntüsü al' }).click()
  await until('ekran görüntüsü', () => saved('pictures').length === 1)
  step('yan tuşlar ve ekran görüntüsü')

  await page.keyboard.press('Control+Space')
  await page.getByRole('option', { name: 'WhatsApp' }).waitFor(); await page.waitForTimeout(150); await shot('6-uygulamalar')
  clearLog(); await page.keyboard.type('what'); await page.keyboard.press('Enter')
  await until('uygulama', () => log().some((x) => x.t === 'app' && x.s === 'com.whatsapp')); step('uygulama arayıp açılır')

  await page.getByRole('button', { name: 'Telefondan dosya al' }).click()
  await page.getByRole('button', { name: 'IMG_1.jpg' }).click(); await page.waitForTimeout(150); await shot('7-dosyalar')
  await page.getByRole('button', { name: '1 dosyayı al' }).click()
  await until('dosya', () => saved('downloads').length === 1); step('telefondan dosya alınır')

  await page.getByRole('button', { name: 'Ekranı kaydet' }).click(); await page.getByText('Kaydediliyor').waitFor()
  await page.waitForTimeout(2500); await page.getByRole('button', { name: 'Ekranı kaydet' }).click()
  await page.getByText('Kayıt Videolar').waitFor()
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', saved('videos')[0]]))
  assert.deepEqual(probe.streams.map((x) => x.codec_type).sort(), ['audio', 'video'])
  assert.ok(Number(probe.streams.find((x) => x.codec_type === 'video').nb_read_frames) > 20, 'kayıtta kare yok'); step('ekran sesiyle kaydedilir')

  clearLog(); await page.getByRole('button', { name: 'Oyun modu' }).click()
  const b2 = await page.locator('#screen').boundingBox()
  await page.mouse.click(b2.x + b2.width * .8, b2.y + b2.height * .7); await page.keyboard.press('f')
  await page.getByRole('button', { name: 'WASD çubuğu' }).click(); await page.mouse.click(b2.x + b2.width * .25, b2.y + b2.height * .75)
  await page.waitForTimeout(100); await shot('8-oyun')
  await page.getByRole('button', { name: 'Bitti' }).click(); await page.locator('#typer').focus()
  await page.keyboard.down('w'); await page.keyboard.down('f'); await page.keyboard.up('f'); await page.keyboard.up('w')
  await until('oyun', () => log().filter((x) => x.t === 'touch' && x.p > 0 && x.a === 1).length === 2)
  const fire = log().find((x) => x.t === 'touch' && x.p === 1 && x.a === 0)
  assert.ok(Math.abs(fire.x - 384) < 5 && Math.abs(fire.y - 728) < 8, JSON.stringify(fire))
  assert.ok(!log().some((x) => x.t === 'text'), 'oyun tuşu yazı olarak da gitti')
  await page.getByRole('button', { name: 'Oyun modu' }).click(); step('oyun modunda tuşlar parmak olur')

  await page.getByRole('button', { name: 'Ayarlar', exact: true }).last().click(); await page.locator('#keyboard').selectOption('fiziksel')
  await page.getByRole('button', { name: 'Tamam' }).click(); clearLog(); await page.waitForTimeout(200)
  await page.keyboard.press('Shift+a'); await page.keyboard.press('Control+v')
  await until('gerçek klavye', () => log().some((x) => x.t === 'hid' && x.d[0] === 2 && x.d[2] === 4) && log().some((x) => x.t === 'paste') && log().at(-1).d?.every((v) => !v))
  assert.ok(!log().some((x) => x.t === 'text')); step('gerçek klavye tuşların yerini yollar')

  clearLog(); await page.getByRole('button', { name: 'Ayrı ekran' }).click()
  await until('ayrı ekran', () => readFileSync(path.join(dir, 'calls.log'), 'utf8').includes('new_display=') && log().some((x) => x.t === 'app' && x.s === 'com.whatsapp') && log().some((x) => x.t === 'uhid'))
  assert.ok(!log().some((x) => x.t === 'display'), 'ayrı ekranda telefonun ekranına dokunuldu')
  await page.getByRole('button', { name: 'Güç tuşu' }).waitFor({ state: 'hidden' })
  const had = saved('pictures').length
  await page.getByRole('button', { name: 'Ekran görüntüsü al' }).click(); await until('ayrı görüntü', () => saved('pictures').length === had + 1)
  await page.getByRole('button', { name: 'Ayrı ekran' }).click(); await page.getByRole('button', { name: 'Güç tuşu' }).waitFor(); step('ayrı ekran açılır, telefonun kendisi rahat kalır')

  const winState = () => app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return { top: w.isAlwaysOnTop(), ...w.getBounds() } })
  const big = await winState()
  await page.getByRole('button', { name: 'Hep üstte küçük pencere' }).click(); await page.getByRole('button', { name: 'Büyüt' }).waitFor(); await page.waitForTimeout(300)
  const small = await winState()
  assert.ok(small.top && small.height < 520 && small.width < 260, JSON.stringify(small))
  clearLog(); const sb = await page.locator('#screen').boundingBox(); assert.ok(sb.width > small.width - 30, 'küçük pencerede boşluk kaldı')
  await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2)
  await until('küçükken dokunma', () => log().some((x) => x.t === 'touch' && Math.abs(x.x - 240) < 5 && Math.abs(x.y - 520) < 5)); await shot('9-kucuk')
  set('rotate'); await until('küçükken dönme', async () => { const w = await winState(); return w.width > w.height && w.top }); await page.waitForTimeout(200); await shot('10-kucuk-yan')
  unset('rotate'); await until('küçükken geri dönme', async () => { const w = await winState(); return w.width < w.height })
  await page.getByRole('button', { name: 'Büyüt' }).click(); await page.getByRole('button', { name: 'Oyun modu' }).waitFor()
  await until('eski boy', async () => { const w = await winState(); return !w.top && Math.abs(w.height - big.height) < 4 && Math.abs(w.width - big.width) < 4 }); step('küçük pencere üstte durur, büyütünce eski haline döner')

  const push = net.createServer((c) => { c.on('error', () => {}); c.write(JSON.stringify({ anahtar: 'k', paket: 'com.whatsapp', uygulama: 'WhatsApp', baslik: 'Ayşe', yazi: 'selam' }) + '\n') }).listen(0, '127.0.0.1')
  await new Promise((r) => push.once('listening', r)); set('helperport', String(push.address().port))
  await until('bildirim', () => readFileSync(path.join(user, 'telefonum.log'), 'utf8').includes('bildirim WhatsApp: Ayşe')); push.close(); step('bildirim bilgisayara gelir')

  const hasTray = await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.close(); return !w.isDestroyed() && !w.isVisible() })
  assert.ok(hasTray, 'kapatınca arka plana geçmedi')
  await until('gizliyken oturum biter', () => page.evaluate(() => document.getElementById('phone').hidden))
  await app.evaluate(({ app }) => { app.emit('second-instance') })
  await page.locator('#phone').waitFor(); const f0 = (await stats()).frames; await until('geri gelme', async () => (await stats()).frames > f0 + 10); step('arka plana geçer, açılınca geri bağlanır')

  set('rotate')
  await until('döndürme', () => page.evaluate(() => { const c = document.querySelector('canvas'); return c.width === 1040 && c.getBoundingClientRect().width > c.getBoundingClientRect().height }))
  await page.waitForTimeout(300)
  assert.ok(await page.evaluate(() => { const r = document.getElementById('rail'); return r.scrollHeight <= r.clientHeight + 1 }), 'yan ekranda tuşlar sığmıyor')
  await shot('4-yan'); unset('rotate')
  await until('geri dönme', () => page.evaluate(() => document.querySelector('canvas').width === 480)); step('telefon dönünce pencere döner')

  await page.getByRole('button', { name: 'Ayarlar', exact: true }).last().click(); await page.waitForTimeout(200); await shot('5-ayarlar')
  await page.getByRole('button', { name: 'Tamam' }).click()

  set('drop'); await page.getByText('Yeniden bağlanıyor…').waitFor(); unset('drop')
  const before = (await stats()).frames
  await until('yeniden bağlanma', async () => !(await page.getByText('Yeniden bağlanıyor…').isVisible()) && (await stats()).frames > before + 10)
  step('bağlantı kopunca kendiliğinden döner')

  await page.getByRole('button', { name: 'Bağlantıyı kes' }).click()
  await page.getByText('Telefonların').waitFor(); await page.waitForTimeout(1200)
  assert.ok(await visible('#connect'), 'kestikten sonra kendi kendine bağlandı'); step('bağlantı kesilir ve kesik kalır')
  assert.deepEqual(errors, [])
  console.log('HEPSİ GEÇTİ')
} finally { await app.close(); if (!process.env.SHOTS) rmSync(dir, { recursive: true, force: true }) }
