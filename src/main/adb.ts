import { execFile, spawn, type ChildProcess } from 'node:child_process'

export type Phone = {
  /** Telefonun donanım seri numarası; USB ve Wi-Fi'de aynıdır. */
  id: string
  name: string
  via: 'usb' | 'wifi'
  state: 'ready' | 'unauthorized' | 'offline'
  /** adb'nin -s ile beklediği ad. Henüz bağlanılmamışsa ip:port. */
  serial: string
  /** Ağda duyuruldu ama adb henüz bağlanmadı. */
  needsConnect: boolean
}

type AdbDevice = { serial: string; state: string; model: string }
type MdnsService = { name: string; type: string; address: string }

const TLS_NAME = /^adb-(.+)-[A-Za-z0-9]{6}(?: \(\d+\))?$/

export function parseDevices(out: string): AdbDevice[] {
  return out.split(/\r?\n/).slice(1).flatMap((line) => {
    // mDNS adlarında boşluk olabilir ("adb-XYZ-ab12cd (2)._adb-tls-connect._tcp").
    const m = /^(.+?)\s+(device|offline|unauthorized|authorizing|connecting|recovery|sideload|no permissions)\b(.*)$/.exec(line.trim())
    if (!m) return []
    const model = /\bmodel:(\S+)/.exec(m[3]!)?.[1]?.replace(/_/g, ' ') ?? ''
    return [{ serial: m[1]!, state: m[2]!, model }]
  })
}

export function parseMdns(out: string): MdnsService[] {
  return out.split(/\r?\n/).flatMap((line) => {
    const m = /^(.+?)\s+(_adb[\w-]*\._tcp)\.?\s+(\S+:\d+)\s*$/.exec(line)
    return m ? [{ name: m[1]!.trim(), type: m[2]!, address: m[3]! }] : []
  })
}

/** Bir telefon hem kabloda hem ağda görünebilir; kullanıcıya tek satır gösterilir. */
export function mergePhones(devices: AdbDevice[], services: MdnsService[], known: Record<string, { name: string; address?: string }>): Phone[] {
  const found = new Map<string, Phone>()
  const rank = (p: Phone) => (p.state === 'ready' ? 0 : 10) + (p.via === 'usb' ? 0 : 1) + (p.needsConnect ? 2 : 0)
  const add = (p: Phone) => {
    const old = found.get(p.id)
    if (!old || rank(p) < rank(old)) found.set(p.id, p)
  }
  const tls = services.filter((s) => s.type === '_adb-tls-connect._tcp')
  const idOf = (serviceName: string) => TLS_NAME.exec(serviceName)?.[1]
  for (const d of devices) {
    const state = d.state === 'device' ? 'ready' : d.state === 'unauthorized' || d.state === 'authorizing' ? 'unauthorized' : 'offline'
    const mdnsName = d.serial.split('._adb')[0]!
    const isMdns = d.serial.includes('._adb')
    const isIp = /:\d+$/.test(d.serial)
    const id = isMdns ? idOf(mdnsName)
      : isIp ? idOf(tls.find((s) => s.address === d.serial)?.name ?? '') ?? Object.keys(known).find((k) => known[k]!.address === d.serial)
      : d.serial
    const key = id ?? d.serial
    add({ id: key, name: known[key]?.name || d.model || 'Android telefon', via: isMdns || isIp ? 'wifi' : 'usb', state, serial: d.serial, needsConnect: false })
  }
  for (const s of tls) {
    const id = idOf(s.name)
    if (!id) continue
    add({ id, name: known[id]?.name || 'Android telefon', via: 'wifi', state: 'ready', serial: s.address, needsConnect: true })
  }
  return [...found.values()]
}

export class AdbError extends Error {}

export class Adb {
  readonly path: string
  private prefix: string[]
  constructor(path: string, prefix: string[] = []) { this.path = path; this.prefix = prefix }

  run(args: string[], timeout = 15000): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(this.path, [...this.prefix, ...args], { timeout, windowsHide: true, maxBuffer: 8 << 20 }, (err, stdout, stderr) => {
        if (err) reject(new AdbError((stderr || stdout || err.message).trim()))
        else resolve(stdout)
      })
    })
  }

  runBinary(args: string[], timeout = 20000): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      execFile(this.path, [...this.prefix, ...args], { timeout, windowsHide: true, maxBuffer: 64 << 20, encoding: 'buffer' }, (err, stdout, stderr) => {
        if (err) reject(new AdbError(stderr.toString().trim() || err.message))
        else resolve(stdout)
      })
    })
  }

  spawn(args: string[]): ChildProcess {
    return spawn(this.path, [...this.prefix, ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  }

  shell(serial: string, command: string, timeout?: number) {
    return this.run(['-s', serial, 'shell', command], timeout)
  }

  async phones(known: Record<string, { name: string; address?: string }>): Promise<Phone[]> {
    const [devices, services] = await Promise.all([
      this.run(['devices', '-l']),
      this.run(['mdns', 'services'], 5000).catch(() => ''),
    ])
    return mergePhones(parseDevices(devices), parseMdns(services), known)
  }

  /** `adb connect` başarısız olsa da 0 ile çıkabilir; sonucu metinden anlamak gerekir. */
  async connect(address: string) {
    const out = await this.run(['connect', address], 10000)
    if (!/connected to/i.test(out) || /failed|cannot|unable/i.test(out)) throw new AdbError(out.trim())
  }

  async pair(address: string, code: string) {
    const out = await this.run(['pair', address, code], 20000)
    if (!/successfully paired/i.test(out)) throw new AdbError(out.trim())
  }

  async info(serial: string) {
    const out = await this.shell(serial, 'getprop ro.serialno; getprop ro.build.version.sdk; getprop ro.product.manufacturer; getprop ro.product.model')
    const [id = '', sdk = '0', brand = '', model = ''] = out.split(/\r?\n/).map((s) => s.trim())
    const name = model.toLowerCase().startsWith(brand.toLowerCase()) ? model : `${brand} ${model}`
    return { id: id || serial, sdk: Number(sdk), name: name.trim().replace(/^[a-z]/, (c) => c.toUpperCase()) || 'Android telefon' }
  }

  /**
   * Kablodaki telefonda kablosuz hata ayıklamayı açar ve Wi-Fi üzerinden bağlanır.
   * Bilgisayara USB ile bir kez izin verildiği için ayrıca kod girmek gerekmez.
   */
  async enableWifi(usbSerial: string, onWaiting: () => void, waitMs = 60000): Promise<string> {
    const { sdk } = await this.info(usbSerial)
    if (sdk < 30) throw new AdbError('WIFI_NEEDS_ANDROID_11')
    const route = await this.shell(usbSerial, 'ip -4 -o addr show wlan0').catch(() => '')
    const ip = /inet (\d+\.\d+\.\d+\.\d+)/.exec(route)?.[1]
    if (!ip) throw new AdbError('PHONE_NOT_ON_WIFI')
    await this.shell(usbSerial, 'settings put global adb_wifi_enabled 1')
    const until = Date.now() + waitMs
    let told = false
    for (;;) {
      const port = Number((await this.shell(usbSerial, 'getprop service.adb.tls.port')).trim())
      if (port > 0) {
        await this.connect(`${ip}:${port}`)
        return `${ip}:${port}`
      }
      if (Date.now() > until) throw new AdbError('WIFI_NOT_ALLOWED')
      if (!told) { told = true; onWaiting() }
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
}
