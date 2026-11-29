import type { Fs } from '../workspace'

export const REQUIREMENTS_FILE = 'requirements.txt'
const MAX_REQUIREMENTS = 20

/**
 * Package lines of a pip requirements file, as far as micropip understands them: comments and pip options (`-r`, `-e`,
 * `--index-url` …) are skipped. miniworlds itself is left out, its version is chosen by the project settings.
 */
export function parseRequirements(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|\s)#.*$/, '').trim())
    .filter((line) => line !== '' && !line.startsWith('-') && !/^miniworlds(?![\w.-])/i.test(line))
    .slice(0, MAX_REQUIREMENTS)
}

export async function readRequirements(fs: Fs): Promise<string[]> {
  try {
    return (await fs.exists(REQUIREMENTS_FILE)) ? parseRequirements(await fs.read(REQUIREMENTS_FILE)) : []
  } catch {
    return [] // unreadable file: run without it, the import error names what is missing
  }
}
