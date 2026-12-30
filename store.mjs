import { randomBytes } from 'node:crypto'

export function store() {
  const owners = new Map()
  function issue() {
    const key = randomBytes(32).toString('hex')
    owners.set(key, { runs: new Map(), spent: 0 })
    return key
  }
  function authorize(key) {
    const owner = owners.get(key)
    if (!owner) throw 401
    const find = id => {
      const run = owner.runs.get(id)
      if (!run) throw 404
      return run
    }
    return {
      list: () => [...owner.runs.values()].reverse(),
      find,
      acknowledge(id) { find(id).acknowledged = true },
      save(run) {
        if (owner.runs.has(run.id)) throw 409
        if (owner.runs.size >= 64 || owner.spent + run.known > 1_000_000) throw 429
        owner.spent += run.known
        owner.runs.set(run.id, run)
      }
    }
  }
  return { issue, authorize }
}
