import path from 'node:path'
import { randomInt } from 'node:crypto'
import { SCRCPY_VERSION } from '../shared/protocol.ts'
import type { PhoneApp, PhoneFile } from '../shared/types.ts'
import { type Adb, AdbError } from './adb.ts'

/** scrcpy çıktısı: " - Ad     paket" (- kullanıcı, * sistem). Uzun adlarda paket alt satırdadır. */
export function parseApps(out: string): PhoneApp[] {
  const apps: PhoneApp[] = []
  let pending: { name: string; system: boolean } | null = null
  for (const line of out.split(/\r?\n/)) {
    const head = /^ ([*-]) (.*)$/.exec(line)
    if (head) {
      const system = head[1] === '*'
      const m = /^(.*?)\s+([\w]+(?:\.[\w]+)+)\s*$/.exec(head[2]!)
      if (m) { apps.push({ name: m[1]!.trim(), id: m[2]!, system }); pending = null }
      else pending = { name: head[2]!.trim(), system }
    } else if (pending && /^\s+[\w.]+\s*$/.test(line)) {
      apps.push({ ...pending, id: line.trim() })
      pending = null
    }
  }
  return apps.sort((a, b) => Number(a.system) - Number(b.system) || a.name.localeCompare(b.name, 'tr'))
}

export async function listApps(adb: Adb, serial: string, jar: string): Promise<PhoneApp[]> {
  // Ayrı dosya adı: oturum kapanınca sunucu kendi jar'ını siler.
  const remote = `/data/local/tmp/telefonum-liste-${randomInt(1e9)}.jar`
  await adb.run(['-s', serial, 'push', jar, remote], 30000)
  const out = await adb.shell(serial, `CLASSPATH=${remote} app_process / com.genymobile.scrcpy.Server ${SCRCPY_VERSION} list_apps=true cleanup=false 2>&1; rm -f ${remote}`, 60000)
  const apps = parseApps(out)
  if (!apps.length) throw new AdbError('APPS_EMPTY')
  return apps
}

const ROOT = '/sdcard'
/** Telefondaki yolu paylaşılan depolamanın içinde tutar. */
export function safePhonePath(p: string): string {
  const n = path.posix.normalize(p)
  if (n !== ROOT && !n.startsWith(ROOT + '/')) throw new AdbError('PATH_OUTSIDE')
  return n
}
export const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

export function parseFiles(out: string): PhoneFile[] {
  return out.split(/\r?\n/).flatMap((line) => {
    const m = /^([^|]+)\|(\d+)\|(\d+)\|(.+)$/.exec(line)
    if (!m || !/directory|regular/.test(m[1]!)) return []
    return [{ name: m[4]!, dir: m[1]!.includes('directory'), size: Number(m[2]), time: Number(m[3]) * 1000 }]
  }).sort((a, b) => Number(b.dir) - Number(a.dir) || (a.dir ? a.name.localeCompare(b.name, 'tr') : b.time - a.time))
}

export async function listFiles(adb: Adb, serial: string, dir: string): Promise<PhoneFile[]> {
  // Boş klasörde "*" eşleşmez ve stat hata verir; bu bir hata değildir.
  return parseFiles(await adb.shell(serial, `cd ${quote(safePhonePath(dir))} && { stat -L -c '%F|%s|%Y|%n' -- * 2>/dev/null || true; }`, 30000))
}

/** Android'de geçerli ama Windows'ta yasak adları düzeltir. */
export function windowsName(name: string): string {
  const s = path.posix.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '')
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) || !s ? `_${s}` : s
}
