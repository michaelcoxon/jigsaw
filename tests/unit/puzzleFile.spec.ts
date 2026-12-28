import { expect, test } from '@playwright/test'
import { isPuzzleFile, PuzzleFileError, readPuzzleFile, writePuzzleFile } from '../../src/app/puzzleFile'
import type { Background, PuzzleDefinition } from '../../src/services/contracts'
import { classic2d } from '../../src/styles/classic2d'

const definition: PuzzleDefinition = {
  version: 1,
  styleId: classic2d.id,
  shapeId: classic2d.shapes[0].id,
  shapeValues: { ...classic2d.shapes[0].defaults },
  targetPieces: 60,
  seed: 42,
  imageWidth: 640,
  imageHeight: 480,
}

/** The structure of a JPEG, with nothing worth looking at inside. */
const jpeg = new Uint8Array([
  0xff, 0xd8,
  0xff, 0xe0, 0, 7, 0x4a, 0x46, 0x49, 0x46, 0,
  0xff, 0xc0, 0, 8, 8, 480 >> 8, 480 & 255, 640 >> 8, 640 & 255, 1,
  0xff, 0xda, 0, 2, 1, 2, 3,
  0xff, 0xd9,
])
const image = new Blob([jpeg], { type: 'image/jpeg' })
const background = { color: '#26384f', texture: 'wood' } as const
const write = (changes: object = {}, title = 'Lake', look: object | undefined = background) =>
  writePuzzleFile({ title, definition: { ...definition, ...changes }, background: look as Background, image })
const refusal = async (file: File) => {
  const error = await readPuzzleFile(file).then(() => null, (e: unknown) => e)
  expect(error).toBeInstanceOf(PuzzleFileError)
  return (error as Error).message
}

test('a puzzle survives being written and read, picture included', async () => {
  const file = await write({}, 'Évening: lake 🧩')
  expect(file.name).toBe('Évening lake 🧩.jigsaw')
  const bytes = new Uint8Array(await file.arrayBuffer())
  expect([...bytes.slice(0, 13)]).toEqual([...jpeg.slice(0, 13).slice(0, 11), 0xff, 0xef]) // Still starts as a normal JPEG.
  const read = await readPuzzleFile(file)
  expect(read.title).toBe('Évening: lake 🧩')
  expect(read.definition).toEqual(definition)
  expect(read.background).toEqual(background)
  expect(new Uint8Array(await read.image.arrayBuffer())).toEqual(jpeg)
})

test('settings an old puzzle never had stay missing, so its pieces stay the same', async () => {
  const { position: _, corner: __, ...shapeValues } = definition.shapeValues
  expect((await readPuzzleFile(await write({ shapeValues }))).definition.shapeValues).toEqual(shapeValues)
})

/** A file with this exact JSON in its block, as another version of the app would write it. */
const fileOf = (json: string) => {
  const body = new TextEncoder().encode('jigsaw-puzzle\0' + json)
  const length = body.length + 2
  return new File([jpeg.slice(0, 11), new Uint8Array([0xff, 0xef, length >> 8, length & 255, ...body]), jpeg.slice(11)], 'a.jigsaw')
}
// Never change these: people have files like them.
const FIRST_DEFINITION = '{"version":1,"styleId":"classic-2d","shapeId":"knob","shapeValues":{"size":0.65,"neck":0.5,"oval":0.4,"position":0.07,"corner":0.075,"sweep":0.075,"lean":9,"mix":0.4,"curve":0.15,"variation":0.5,"fitted":1,"spread":0.14},"targetPieces":60,"seed":42,"imageWidth":640,"imageHeight":480}'
const FIRST_FILE = `"title":"Lake","definition":${FIRST_DEFINITION},"background":{"color":"#26384f","texture":"wood"}`

test('files from before the format had a version still open, as do those from version 1', async () => {
  for (const json of [`{${FIRST_FILE}}`, `{"format":1,${FIRST_FILE}}`]) {
    const { image: picture, ...read } = await readPuzzleFile(fileOf(json))
    expect(read).toEqual({ title: 'Lake', definition: JSON.parse(FIRST_DEFINITION), background })
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(jpeg)
  }
})

test('a file in a newer or impossible format is refused', async () => {
  expect(await refusal(fileOf(`{"format":2,${FIRST_FILE}}`))).toContain('newer version')
  for (const format of ['0', '1.5', '"1"', 'null']) {
    expect(await refusal(fileOf(`{"format":${format},${FIRST_FILE}}`))).toContain('damaged')
  }
})

test('files from a newer version are refused', async () => {
  for (const change of [{ version: 2 }, { shapeId: 'star' }, { styleId: '3d' }, { shapeValues: { ...definition.shapeValues, sparkle: 1 } }]) {
    expect(await refusal(await write(change))).toContain('newer version')
  }
})

test('settings out of range are refused', async () => {
  const shapeValues = { ...definition.shapeValues, size: 40 }
  for (const change of [{ targetPieces: 1_000_000 }, { targetPieces: 10.5 }, { seed: -1 }, { seed: '42' }, { imageWidth: 90_000 }, { shapeValues }]) {
    expect(await refusal(await write(change))).toContain('out of range')
  }
})

test('damaged files are refused', async () => {
  const good = new Uint8Array(await (await write()).arrayBuffer())
  const { size: _, ...shapeValues } = definition.shapeValues
  const bad = [
    new File([], 'a.jigsaw'),
    new File(['not a picture'], 'a.jigsaw'),
    new File([jpeg], 'a.jigsaw'), // The puzzle data was stripped.
    new File([good.slice(0, 60)], 'a.jigsaw'),
    await write({ imageWidth: 641 }), // Doesn't match its picture.
    await write({ shapeValues }),
    await write({ shapeValues: null }),
  ]
  for (const file of bad) expect(await refusal(file)).toContain('damaged')
})

test('only the extension marks a puzzle file', () => {
  expect(['a.jigsaw', 'A.JIGSAW', 'a.jigsaw.jpg', 'jigsaw', 'a.jpg'].map(isPuzzleFile)).toEqual([true, true, false, false, false])
})

test('a missing or unusable background becomes plain instead of refusing the puzzle', async () => {
  const plain = { color: null, texture: 'plain' }
  for (const look of [{}, { color: 'url(https://example.com)', texture: 'lava' }, { color: 7 }, []]) {
    expect((await readPuzzleFile(await write({}, 'Lake', look))).background).toEqual(plain)
  }
})

test('the variance travels with the puzzle, so a shared one has exactly the same pieces', async () => {
  const shapeValues = { ...definition.shapeValues, spread: 0.35 }
  const { definition: read } = await readPuzzleFile(await write({ shapeValues }))
  const cut = (d: PuzzleDefinition) => classic2d.layout.cut({ ...d, shape: classic2d.shapes[0], values: d.shapeValues })
  expect(cut(read)).toEqual(cut({ ...definition, shapeValues }))
  expect(cut(read)).not.toEqual(cut(definition))
})
