import { expect, test } from 'vitest'
import { parseRequirements } from './requirements'

test('keeps package lines, skips comments, options and miniworlds itself', () => {
  const text = '# physics\r\nminiworlds_physics\n\n-r other.txt\n--index-url https://x\npymunk>=7 # pinned\nminiworlds==4.0\nMiniworlds\nminiworlds-physics\n'
  expect(parseRequirements(text)).toEqual(['miniworlds_physics', 'pymunk>=7', 'miniworlds-physics'])
})
