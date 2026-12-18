import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'

const directory = new URL('../../.github/workflows/', import.meta.url)

async function workflows(): Promise<Array<{ name: string; text: string }>> {
  const names = (await readdir(directory)).filter((name) => /\.ya?ml$/.test(name))
  assert.ok(names.length > 0, 'no workflows found')
  return Promise.all(names.map(async (name) => ({ name, text: await readFile(new URL(name, directory), 'utf8') })))
}

test('every workflow action is pinned to a full commit SHA', async () => {
  for (const { name, text } of await workflows()) {
    const uses = [...text.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map((match) => match[1] ?? '')
    assert.ok(uses.length > 0, `${name} uses no actions`)
    for (const reference of uses) {
      if (reference.startsWith('./')) continue
      assert.match(reference, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `${name}: ${reference} is not pinned to a commit SHA`)
    }
  }
})

test('every workflow declares its token permissions at the top level', async () => {
  for (const { name, text } of await workflows()) {
    assert.match(text, /^permissions:\s*$/m, `${name} has no top-level permissions`)
    assert.doesNotMatch(text, /^permissions:\s*write-all/m, `${name} grants write-all`)
  }
})
