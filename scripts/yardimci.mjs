// Telefona kurulan yardımcı uygulamayı Android Studio olmadan derler. JDK 17+ gerekir.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
const AGP = '9.5.3', AAPT = '9.5.3-16666295', R8 = '9.6.3'
const G = 'https://maven.google.com/com/android/tools'
const os = { win32: 'windows', linux: 'linux', darwin: 'osx' }[process.platform]
const FILES = {
  aapt2: `${G}/build/aapt2/${AAPT}/aapt2-${AAPT}-${os}.jar`,
  r8: `${G}/r8/${R8}/r8-${R8}.jar`,
  apksig: `${G}/build/apksig/${AGP}/apksig-${AGP}.jar`,
  // Google'ın SDK sunucusu yerine Maven Central'daki aynı Android sınıfları.
  android: 'https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar',
}
const cache = path.join(homedir(), '.cache', 'telefonum')
mkdirSync(cache, { recursive: true })
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const out = 'vendor/yardimci.apk'
const sources = walk('yardimci').filter((f) => !f.endsWith('.p12'))
if (existsSync(out) && sources.every((f) => statSync(f).mtimeMs < statSync(out).mtimeMs)) process.exit(0)
const jar = {}
await Promise.all(Object.entries(FILES).map(async ([k, url]) => {
  jar[k] = path.join(cache, path.basename(url))
  if (existsSync(jar[k])) return
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  writeFileSync(jar[k], Buffer.from(await r.arrayBuffer()))
}))
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'pipe'] })
const tmp = mkdtempSync(path.join(tmpdir(), 'yardimci-'))
const t = (...p) => path.join(tmp, ...p)
execFileSync('jar', ['xf', jar.aapt2], { cwd: tmp, stdio: 'pipe' })
const aapt2 = t(process.platform === 'win32' ? 'aapt2.exe' : 'aapt2')
if (process.platform !== 'win32') run('chmod', '+x', aapt2)
run(aapt2, 'compile', '--dir', 'yardimci/res', '-o', t('res.zip'))
run(aapt2, 'link', '-o', t('base.apk'), '-I', jar.android, '--manifest', 'yardimci/AndroidManifest.xml', '--java', t('gen'), t('res.zip'))
mkdirSync(t('cls')); mkdirSync(t('dex')); mkdirSync('vendor', { recursive: true })
run('javac', '-encoding', 'UTF-8', '--release', '11', '-cp', jar.android, '-d', t('cls'), ...sources.filter((f) => f.includes(`${path.sep}java${path.sep}`)))
run('java', '-cp', jar.r8, 'com.android.tools.r8.D8', '--release', '--min-api', '26', '--lib', jar.android, '--output', t('dex'), ...walk(t('cls')))
// Anahtar depoya girmez. Kaybolursa uygulama eski yardımcıyı kaldırıp yenisini kurar.
const key = 'yardimci/imza.p12', pass = 'telefonum'
if (!existsSync(key)) run('keytool', '-genkeypair', '-keystore', key, '-storetype', 'PKCS12', '-storepass', pass, '-alias', 'telefonum', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=Telefonum')
run('java', '-cp', jar.apksig, 'yardimci/Paketle.java', t('base.apk'), t('dex', 'classes.dex'), key, pass, out)
if (process.argv.includes('--dok')) run(aapt2, 'dump', 'badging', out)
rmSync(tmp, { recursive: true, force: true })
