import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { join } from 'node:path'

export type SpawnFn = (command: string, args: string[], options: SpawnOptions) => ChildProcess

export type HelloResult = 'verified' | 'denied' | 'unavailable'

const TIMEOUT_MS = 120_000

/**
 * Asks Windows Hello through Windows PowerShell, which can call WinRT without a native module.
 * Fixed text: nothing is ever inserted into it. Prints "unavailable" or the
 * UserConsentVerificationResult.
 */
export const HELLO_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$verifier = [Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$availability = [Windows.Security.Credentials.UI.UserConsentVerifierAvailability, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$result = [Windows.Security.Credentials.UI.UserConsentVerificationResult, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
} | Select-Object -First 1
function Wait-Operation($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  $task.Wait()
  $task.Result
}
if ((Wait-Operation ($verifier::CheckAvailabilityAsync()) $availability) -ne 'Available') {
  Write-Output 'unavailable'
  exit 0
}
Write-Output ([string](Wait-Operation ($verifier::RequestVerificationAsync('Antimony wants to use a saved password.')) $result))
`

/** What the script printed, as an answer; only an explicit "Verified" counts as one. */
export function parseHello(stdout: string, code: number | null): HelloResult {
  const answer = stdout.trim().split(/\s+/).at(-1) ?? ''
  if (code === 0 && answer === 'Verified') return 'verified'
  if (['unavailable', 'DeviceNotPresent', 'NotConfiguredForUser'].includes(answer)) {
    return 'unavailable'
  }
  return 'denied'
}

export function askWindowsHello({
  spawn = nodeSpawn,
  env = process.env,
  timeoutMs = TIMEOUT_MS,
}: { spawn?: SpawnFn; env?: NodeJS.ProcessEnv; timeoutMs?: number } = {}): Promise<HelloResult> {
  // The full path: a "powershell.exe" elsewhere on PATH must not answer.
  const powershell = join(
    env['SystemRoot'] ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  )
  return new Promise((resolve) => {
    const child = spawn(
      powershell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(HELLO_SCRIPT, 'utf16le').toString('base64'),
      ],
      { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true },
    )
    let stdout = ''
    const timer = setTimeout(() => {
      child.kill()
      resolve('denied')
    }, timeoutMs)
    child.stdout?.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
    child.on('error', () => {
      clearTimeout(timer)
      resolve('unavailable')
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve(parseHello(stdout, code))
    })
  })
}
