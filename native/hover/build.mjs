import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
if (process.platform === 'win32') {
  const windows = process.env.SystemRoot
  const framework = join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319')
  mkdirSync('resources/live', { recursive: true })
  execFileSync(
    join(framework, 'csc.exe'),
    [
      '/nologo',
      '/optimize+',
      '/target:exe',
      '/out:' + join('resources', 'live', 'TooltipReader.exe'),
      '/r:System.Drawing.dll',
      '/r:System.Web.Extensions.dll',
      ...['System.Runtime', 'System.Runtime.WindowsRuntime'].map((name) => '/r:' + join(framework, name + '.dll')),
      ...['Foundation', 'Media', 'Graphics', 'Globalization', 'Storage'].map(
        (name) => '/r:' + join(windows, 'System32', 'WinMetadata', 'Windows.' + name + '.winmd')
      ),
      join('native', 'hover', 'TooltipReader.cs')
    ],
    { stdio: 'inherit', windowsHide: true }
  )
}
