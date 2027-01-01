// adb ve scrcpy sunucusunu resmi scrcpy sürümünden indirir, SHA-256 ile doğrular.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
const V = '5.2'
const FILES = {
  win32: { name: `scrcpy-win64-v${V}.zip`, sha: 'f5f70ed1f7fa09577f1b6d79743623bfd52f325c5e4d3c37eec6771d8234e0fa', keep: ['adb.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll', 'scrcpy-server', 'LICENSE.txt'] },
  linux: { name: `scrcpy-linux-x86_64-v${V}.tar.gz`, sha: 'b5a13b73dd82d39dd2816b68e28c2f1ef8944d116b29b21b7f0ffd4cda174a9d', keep: ['adb', 'scrcpy-server', 'LICENSE'] },
}
const platform = process.argv[2] ?? process.platform
const f = FILES[platform]
if (!f) throw new Error(`Desteklenmeyen sistem: ${platform}`)
if (!process.argv[2] && f.keep.every((x) => existsSync(path.join('vendor', x)))) process.exit(0)
const res = await fetch(`https://github.com/Genymobile/scrcpy/releases/download/v${V}/${f.name}`)
if (!res.ok) throw new Error(`İndirilemedi: ${res.status}`)
const data = Buffer.from(await res.arrayBuffer())
if (createHash('sha256').update(data).digest('hex') !== f.sha) throw new Error('İndirilen dosyanın özeti tutmuyor')
const tmp = mkdtempSync(path.join(tmpdir(), 'telefonum-'))
writeFileSync(path.join(tmp, f.name), data)
// Windows 10+ ile gelen tar, zip de açar.
if (f.name.endsWith('.zip') && process.platform !== 'win32') execFileSync('unzip', ['-q', f.name], { cwd: tmp })
else execFileSync('tar', ['-xf', f.name], { cwd: tmp })
const dir = path.join(tmp, readdirSync(tmp).find((x) => !x.includes('.zip') && !x.includes('.tar')))
rmSync('vendor', { recursive: true, force: true })
mkdirSync('vendor')
for (const x of f.keep) copyFileSync(path.join(dir, x), path.join('vendor', x))
if (platform !== 'win32') chmodSync('vendor/adb', 0o755)
rmSync(tmp, { recursive: true, force: true })
