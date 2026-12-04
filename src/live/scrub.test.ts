import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree, syntaxTreeAvailable, syntaxTree } from '@codemirror/language'
import { python } from '@codemirror/lang-python'
import { describe, expect, it } from 'vitest'
import { literalAt } from './scrub'

/** The editor's state over a Python file; the language makes the syntax tree the numbers are found in. */
const state = (doc: string) => {
  let created = EditorState.create({ doc, extensions: [python()] })
  // CodeMirror parses with a time budget, so on a busy machine the tree can still be incomplete — parse it now and
  // take the result into the state, instead of letting the test depend on how much CPU it got.
  ensureSyntaxTree(created, doc.length, 5000)
  created = created.update({}).state
  expect(syntaxTreeAvailable(created), `the tree must cover "${doc}"`).toBe(true)
  expect(syntaxTree(created).length).toBe(doc.length)
  return created
}
const at = (doc: string, needle: string, offset = 0) => literalAt(state(doc), doc.indexOf(needle) + offset)

describe('literalAt', () => {
  it('finds the number under the cursor, with its exact span', () => {
    const doc = 'move(3)'
    expect(at(doc, '3')).toEqual({ from: 5, to: 6, text: '3' })
    expect(at('x = 2.5\ny = 1', '2.5')).toEqual({ from: 4, to: 7, text: '2.5' })
  })

  it('treats the minus sign as part of the number, as long as it sits tight', () => {
    expect(at('move(-3)', '3')).toEqual({ from: 5, to: 7, text: '-3' })
    // "- 3" would not parse as a literal: better no slider than one that writes "- 4"
    expect(at('move(- 3)', '3')).toBeNull()
  })

  it('finds the number when the cursor sits right behind it', () => {
    const doc = 'move(3)'
    // the arrow keys put the cursor at the end of the literal: resolveInner then looks left
    expect(at(doc, '3', 1)).toEqual({ from: 5, to: 6, text: '3' })
  })

  it('leaves numbers alone that a slider must not rewrite', () => {
    expect(at('n = 0x10', '0x10')).toBeNull()
    expect(at('n = 1_000', '1_000')).toBeNull()
    expect(at('n = 3e4', '3e4')).toBeNull()
    expect(at('n = 3j', '3j')).toBeNull()
  })

  it('is quiet on text that is not a number', () => {
    expect(at('print("3")', '3')).toBeNull() // inside a string
    expect(at('count = twelve', 'twelve')).toBeNull()
    expect(at('', 'nothing')).toBeNull()
    expect(at('# 5\nx = 1', '5')).toBeNull() // a comment
  })

  it('ignores a minus that belongs to something else', () => {
    // "-x" is a negation, not a literal: the number under it is the one after the operator
    expect(at('y = -x + 4', '4')).toEqual({ from: 9, to: 10, text: '4' })
    expect(at('y = -x', 'x')).toBeNull()
  })
})
