import { execFile } from 'node:child_process'

// Plain AppleScript's `activate` no longer brings its dialog in front of the browser on recent macOS, so the picker
// is written in JavaScript for Automation, which can ask AppKit to come to the front.
const PICKER_SCRIPT = [
  "ObjC.import('AppKit')",
  '$.NSApplication.sharedApplication.activateIgnoringOtherApps(true)',
  'const app = Application.currentApplication()',
  'app.includeStandardAdditions = true',
  "app.chooseFolder({ withPrompt: 'Open an app’s folder' }).toString()",
]
const USER_CANCELLED = '(-128)'

/** Shows the Mac's folder picker in front of other windows; resolves to the chosen folder, or null if cancelled. */
export function pickFolderWithMacPicker(): Promise<string | null> {
  const scriptArguments = ['-l', 'JavaScript', ...PICKER_SCRIPT.flatMap((line) => ['-e', line])]
  return new Promise((resolve, reject) => {
    execFile('osascript', scriptArguments, (error, stdout, stderr) => {
      if (!error) return resolve(stdout.trim())
      if (stderr.includes(USER_CANCELLED)) return resolve(null)
      reject(error)
    })
  })
}
