import { limits } from '../shared/limits.js'

export class Bucket {
  private updated = performance.now()
  private tokens: number
  constructor(private readonly policy: readonly [number, number]) {
    this.tokens = policy[0]
  }
  take() {
    const now = performance.now()
    this.tokens = Math.min(
      this.policy[0],
      this.tokens + ((now - this.updated) * this.policy[1]) / 1000,
    )
    this.updated = now
    if (this.tokens < 1) return false
    this.tokens--
    return true
  }
}
export class Quota {
  active = 0
  last = Date.now()
  upgrade = new Bucket(limits.upgrade)
  create = new Bucket(limits.create)
  join = new Bucket(limits.join)
}
