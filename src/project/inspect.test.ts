import { describe, expect, it } from 'vitest'
import { MemoryFs } from '../workspace'
import { fixAssetPaths, fixEncoding, inspectProject } from './inspect'

const ansi = new Uint8Array([0x70, 0x72, 0x69, 0x6e, 0x74, 0x28, 0x22, 0x47, 0x72, 0xfc, 0xdf, 0x65, 0x22, 0x29, 0x0a]) // print("Grüße")

async function project(files: Record<string, string | Uint8Array>): Promise<MemoryFs> {
  const fs = new MemoryFs()
  for (const [path, content] of Object.entries(files)) await fs.write(path, content)
  return fs
}

describe('inspecting an imported project', () => {
  it('accepts references that fit the files', async () => {
    const fs = await project({
      'main.py': 'bild = "images/hai.png"\ntext = "kein Bild"\nurl = "https://example.org/x.png"\n',
      'images/hai.png': 'PNG',
    })
    expect(await inspectProject(fs)).toEqual({ python: ['main.py'], legacy: [], assets: [] })
  })

  it('ignores paths that are only built while the program runs', async () => {
    const fs = await project({ 'main.py': 'for i in range(3):\n    b = f"images/{i}.png"\n', 'images/0.png': 'PNG' })
    expect((await inspectProject(fs)).assets).toEqual([])
  })

  it('finds a path written with backslashes and proposes the project path', async () => {
    const fs = await project({ 'spiel.py': 'b = "images\\hai.png"\n', 'images/hai.png': 'PNG' })
    const check = await inspectProject(fs)
    expect(check.assets).toEqual([{ file: 'spiel.py', line: 1, literal: 'images\\hai.png', found: 'images/hai.png', why: 'separator' }])
  })

  it('finds a name that only differs in capital letters', async () => {
    const fs = await project({ 'spiel.py': 'b = "Bilder/Hai.PNG"\n', 'bilder/hai.png': 'PNG' })
    expect((await inspectProject(fs)).assets[0]).toMatchObject({ found: 'bilder/hai.png', why: 'case' })
  })

  it('finds a path from the pupil\u2019s own computer when the name is unique', async () => {
    const fs = await project({ 'spiel.py': 'b = "C:\\\\Users\\\\lena\\\\Hai.png"\n', 'images/hai.png': 'PNG' })
    expect((await inspectProject(fs)).assets[0]).toMatchObject({ found: 'images/hai.png', why: 'absolute' })
  })

  it('reports a reference with no file at all, and does not propose anything', async () => {
    const fs = await project({ 'spiel.py': 'b = "images/wal.png"\n', 'images/hai.png': 'PNG' })
    expect((await inspectProject(fs)).assets).toEqual([{ file: 'spiel.py', line: 1, literal: 'images/wal.png', found: null, why: 'missing' }])
  })

  it('names the line of every reference, also in a longer file', async () => {
    const fs = await project({ 'main.py': 'a = 1\n\nb = "bild.png"\n', 'bilder/bild.png': 'PNG' })
    expect((await inspectProject(fs)).assets[0]).toMatchObject({ line: 3, why: 'elsewhere', found: 'bilder/bild.png' })
  })

  it('accepts a picture the engine finds in images/, also under another ending', async () => {
    const fs = await project({ 'main.py': 'a = "hai.png"\nb = "wal.png"\n', 'images/hai.png': 'PNG', 'images/wal.jpg': 'JPG' })
    expect((await inspectProject(fs)).assets).toEqual([])
  })

  it('does not extend that to sounds', async () => {
    const fs = await project({ 'main.py': 'a = "plopp.wav"\n', 'images/plopp.wav': 'WAV' })
    expect((await inspectProject(fs)).assets[0]).toMatchObject({ found: 'images/plopp.wav', why: 'elsewhere' })
  })

  it('reads paths from the folder of the start file, where the program runs', async () => {
    const fs = await project({
      'Krabbe/main.py': 'a = "images/hai.png"\nb = "Images/Hai.png"\nc = "../ton.wav"\n',
      'Krabbe/images/hai.png': 'PNG',
      'ton.wav': 'WAV',
    })
    const check = await inspectProject(fs, 'Krabbe/main.py')
    expect(check.assets).toEqual([{ file: 'Krabbe/main.py', line: 2, literal: 'Images/Hai.png', found: 'images/hai.png', why: 'case' }])
  })

  it('proposes a way out of the start folder when the file lies elsewhere', async () => {
    const fs = await project({ 'src/main.py': 'a = "ton.wav"\n', 'sounds/ton.wav': 'WAV' })
    expect((await inspectProject(fs, 'src/main.py')).assets[0]).toMatchObject({ found: '../sounds/ton.wav' })
  })

  it('reports Python files that are not UTF-8', async () => {
    const fs = await project({ 'main.py': 'print(1)\n', 'spiel.py': ansi })
    expect((await inspectProject(fs)).legacy).toEqual(['spiel.py'])
  })
})

describe('fixing what the inspection found', () => {
  it('writes the proposed paths into the file', async () => {
    const fs = await project({ 'spiel.py': 'b = "Bilder/Hai.PNG"\nc = "Bilder/Hai.PNG"\n', 'bilder/hai.png': 'PNG' })
    const check = await inspectProject(fs)
    expect(await fixAssetPaths(fs, check.assets)).toBe(1)
    expect(await fs.read('spiel.py')).toBe('b = "bilder/hai.png"\nc = "bilder/hai.png"\n')
    expect((await inspectProject(fs)).assets).toEqual([])
  })

  it('replaces only the reported reference, not a longer one that contains it', async () => {
    const fs = await project({ 'main.py': 'a = "ton.wav"\nb = "sounds/ton.wav"\n# ton.wav\n', 'sounds/ton.wav': 'WAV' })
    const check = await inspectProject(fs)
    expect(await fixAssetPaths(fs, check.assets)).toBe(1)
    expect(await fs.read('main.py')).toBe('a = "sounds/ton.wav"\nb = "sounds/ton.wav"\n# ton.wav\n')
  })

  it('does not write a reference that stays ambiguous', async () => {
    const fs = await project({ 'spiel.py': 'b = "Hai.png"\n', 'eins/hai.png': 'PNG', 'zwei/hai.png': 'PNG' })
    const check = await inspectProject(fs)
    expect(check.assets[0]).toMatchObject({ found: null, why: 'missing' })
    expect(await fixAssetPaths(fs, check.assets)).toBe(0)
    expect(await fs.read('spiel.py')).toBe('b = "Hai.png"\n')
  })

  it('stores a file from an old Windows editor as UTF-8, keeping its text', async () => {
    const fs = await project({ 'spiel.py': ansi })
    expect(await fixEncoding(fs, ['spiel.py'])).toBe(1)
    expect(await fs.read('spiel.py')).toBe('print("Grüße")\n')
    expect((await inspectProject(fs)).legacy).toEqual([])
  })

  it('leaves a file that is already UTF-8 alone', async () => {
    const fs = await project({ 'main.py': 'print("Grüße")\n' })
    expect(await fixEncoding(fs, ['main.py'])).toBe(0)
  })
})
