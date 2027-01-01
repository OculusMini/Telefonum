// Telefon ve adb taklidi: scrcpy 5.2 protokolüyle gerçek H.264 ve Opus akıtır, gelen kontrolü kaydeder.
// Durum dizini: FAKE_DIR (usb, wifi dosyaları = görünür cihaz; control.bin = gelen baytlar; calls.log).
import { appendFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
const dir = process.env.FAKE_DIR
const f = (n) => path.join(dir, n)
const has = (n) => existsSync(f(n))
let args = process.argv.slice(2)
appendFileSync(f('calls.log'), args.join(' ') + '\n')
if (args[0] === '-s') args = args.slice(2)
const [cmd, ...rest] = args
const shell = rest.join(' ')
const TLS = '192.168.1.20:41234'

if (cmd === 'devices') {
  console.log('List of devices attached')
  if (has('usb')) console.log(`FAKE123  ${readFileSync(f('usb'), 'utf8').trim() || 'device'} usb:1-1 product:x model:Galaxy_A54 device:a54 transport_id:1`)
  if (has('connected')) console.log(`${TLS}  device product:x model:Galaxy_A54 device:a54 transport_id:2`)
} else if (cmd === 'mdns') {
  console.log('List of discovered mdns services')
  if (has('wifi') && !has('nomdns')) console.log(`adb-FAKE123-aB3dEf\t_adb-tls-connect._tcp\t${TLS}`)
} else if (cmd === 'connect') {
  if (has('wifi')) { writeFileSync(f('connected'), ''); console.log(`connected to ${rest[0]}`) }
  else console.log(`failed to connect to '${rest[0]}': Connection refused`)
} else if (cmd === 'install' && has('eskiyardimci')) { unlinkSync(f('eskiyardimci')); console.error('INSTALL_FAILED_UPDATE_INCOMPATIBLE'); process.exit(1) }
else if (cmd === 'pull') { writeFileSync(rest[2], 'foto'); console.log('1 file pulled') }
else if (cmd === 'forward' && rest[1] === 'localabstract:telefonum_yardimci') { if (has('helperport')) console.log(readFileSync(f('helperport'), 'utf8')); else process.exit(1) }
else if (cmd === 'uninstall' || cmd === 'push' || cmd === 'install' || cmd === 'kill-server') console.log('ok')
else if (cmd === 'exec-out') process.stdout.write(readFileSync(f('screen.png')))
else if (cmd === 'forward' && rest[0] === 'tcp:0') {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address()
    writeFileSync(f('port'), String(port))
    s.close(() => console.log(port))
  })
} else if (cmd === 'shell') {
  if (shell.includes('list_apps=true')) console.log('[server] INFO: Device: [samsung]\n[server] INFO: List of apps:\n * Ayarlar                        com.android.settings\n - WhatsApp                       com.whatsapp\n - Çok Uzun Adlı Bir Uygulama Örneği\n                                  com.ornek.uzun')
  else if (shell.includes('stat -L')) console.log(shell.includes("'/sdcard/DCIM/Camera'") ? 'regular file|2500000|1767000000|IMG_1.jpg\nregular file|900|1767100000|a|b.txt' : 'directory|4096|1767000000|DCIM\nregular file|10|1767000000|not.txt')
  else if (shell.startsWith('pm grant') || shell.startsWith('cmd notification') || shell.startsWith('dumpsys') || shell.startsWith('am start')) console.log('')
  else if (shell.startsWith('getprop ro.product.manufacturer')) console.log('samsung')
  else if (shell.startsWith('getprop ro.serialno')) console.log('FAKE123\n34\nsamsung\nSM-A546B')
  else if (shell.startsWith('ip ')) console.log('30: wlan0    inet 192.168.1.20/24 brd 192.168.1.255 scope global wlan0')
  else if (shell.startsWith('settings put')) writeFileSync(f('wifi'), '')
  else if (shell.startsWith('getprop service.adb.tls.port')) console.log(has('wifi') ? '41234' : '0')
  else if (shell.includes('com.genymobile.scrcpy.Server')) server(!shell.includes('audio=false'))
}

function server(hasAudio) {
  const roles = hasAudio ? ['video', 'audio', 'control'] : ['video', 'control']
  // Gerçek sunucu gibi biraz geç hazır olur; istemcinin yeniden denemesi sınanır.
  setTimeout(() => {
    net.createServer((s) => {
      const role = roles.shift()
      s.on('error', () => {})
      s.on('close', () => process.exit(0))
      if (role === 'video') {
        const name = Buffer.alloc(64); name.write('SM-A546B')
        s.write(Buffer.concat([Buffer.from([0]), name, Buffer.from('h264')]))
        video(s)
      } else if (role === 'audio') audio(s)
      else control(s)
    }).listen(Number(readFileSync(f('port'), 'utf8')), '127.0.0.1')
  }, 300)
}

function packet(data, { config = false, key = false, pts = 0 }) {
  const h = Buffer.alloc(12)
  h.writeBigUInt64BE((config ? 1n << 62n : 0n) | (key ? 1n << 61n : 0n) | BigInt(pts))
  h.writeUInt32BE(data.length, 8)
  return Buffer.concat([h, data])
}

function nals(b) {
  const at = []
  for (let i = 0; i + 3 < b.length; i++) if (!b[i] && !b[i + 1] && b[i + 2] === 1) { at.push(i > 0 && !b[i - 1] ? i - 1 : i); i += 2 }
  return at.map((x, i) => b.subarray(x, at[i + 1] ?? b.length))
}
const type = (n) => n[n[2] === 1 ? 3 : 4] & 31

function video(s) {
  const play = (file, w, h) => {
    const size = Buffer.alloc(12); size[0] = 0x80; size.writeUInt32BE(w, 4); size.writeUInt32BE(h, 8)
    const all = nals(readFileSync(f(file)))
    s.write(size)
    s.write(packet(Buffer.concat(all.filter((n) => type(n) === 7 || type(n) === 8).slice(0, 2)), { config: true }))
    return all.filter((n) => type(n) === 1 || type(n) === 5)
  }
  let frames = play('portrait.h264', 480, 1040), i = 0, pts = 0, landscape = false
  setInterval(() => {
    if (has('drop')) process.exit(1)
    if (has('rotate') !== landscape) { landscape = has('rotate'); i = 0; frames = landscape ? play('landscape.h264', 1040, 480) : play('portrait.h264', 480, 1040) }
    const n = frames[i++ % frames.length]
    s.write(packet(n, { key: type(n) === 5, pts: (pts += 33333) }))
  }, 33)
}

function audio(s) {
  // Ogg sayfalarından ham Opus paketleri.
  const b = readFileSync(f('tone.opus')), packets = []
  let part = []
  for (let p = 0; p + 27 < b.length;) {
    const n = b[p + 26]; let d = p + 27 + n
    for (let i = 0; i < n; i++) { const l = b[p + 27 + i]; part.push(b.subarray(d, d + l)); d += l; if (l < 255) { packets.push(Buffer.concat(part)); part = [] } }
    p = d
  }
  s.write(Buffer.from('opus'))
  // scrcpy 5.x: ses kaydı başladıktan sonraki hata bütün sunucuyu kapatır.
  if (has('audiocrash')) setTimeout(() => { console.error('[server] ERROR: Audio encoding error'); process.exit(1) }, 600)
  s.write(packet(packets[0], { config: true }))
  let i = 2, pts = 0
  setInterval(() => { s.write(packet(packets[i], { pts: (pts += 20000) })); i = i + 1 < packets.length ? i + 1 : 2 }, 20)
}

function control(s) {
  let q = Buffer.alloc(0)
  s.on('data', (d) => {
    appendFileSync(f('control.bin'), d)
    q = Buffer.concat([q, d])
    // Pano mesajlarına gerçek sunucu gibi onay döner.
    const LEN = { 0: 14, 2: 32, 3: 21, 4: 2, 5: 1, 8: 2, 10: 2, 14: 3, 15: 1, 17: 1 }
    for (;;) {
      if (!q.length) return
      const t = q[0]
      const n = t === 1 || t === 22 ? (q.length < 5 ? Infinity : 5 + q.readUInt32BE(1)) : t === 9 ? (q.length < 14 ? Infinity : 14 + q.readUInt32BE(10)) : t === 12 ? (q.length < 8 || q.length < 10 + q[7] ? Infinity : 10 + q[7] + q.readUInt16BE(8 + q[7])) : t === 13 ? (q.length < 5 ? Infinity : 5 + q.readUInt16BE(3)) : t === 16 ? (q.length < 2 ? Infinity : 2 + q[1]) : LEN[t]
      if (!n || q.length < n) return
      const m = q.subarray(0, n); q = q.subarray(n)
      const log = (o) => appendFileSync(f('control.jsonl'), JSON.stringify(o) + '\n')
      if (t === 0) log({ t: 'key', a: m[1], k: m.readUInt32BE(2), meta: m.readUInt32BE(10) })
      if (t === 1) log({ t: 'text', s: m.toString('utf8', 5) })
      if (t === 2) log({ t: 'touch', a: m[1], x: m.readInt32BE(10), y: m.readInt32BE(14), w: m.readUInt16BE(18), h: m.readUInt16BE(20), p: Number(m.readBigInt64BE(2)) })
      if (t === 3) log({ t: 'scroll', v: m.readInt16BE(15) })
      if (t === 4) log({ t: 'back', a: m[1] })
      if (t === 9) {
        log({ t: 'paste', s: m.toString('utf8', 14) })
        s.write(Buffer.concat([Buffer.from([1]), m.subarray(1, 9)]))
      }
      if (t === 8) { const x = Buffer.from('telefondan şey'); const l = Buffer.alloc(5); l.writeUInt32BE(x.length, 1); s.write(Buffer.concat([l, x])) }
      if (t === 12) log({ t: 'uhid', id: m.readUInt16BE(1), name: m.toString('utf8', 8, 8 + m[7]) })
      if (t === 13) log({ t: 'hid', id: m.readUInt16BE(1), d: [...m.subarray(5)] })
      if (t === 16) log({ t: 'app', s: m.toString('utf8', 2) })
      if (t === 10) log({ t: 'display', on: m[1] })
    }
  })
}
