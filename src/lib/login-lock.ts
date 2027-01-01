import type { CollectionAfterErrorHook, CollectionAfterOperationHook, CollectionBeforeOperationHook } from "payload"

/**
 * Payload stores sessions as an array on the user row and rewrites it on every
 * login (read, push, write). Two simultaneous logins by one administrator can
 * overwrite each other, so only one session survives. Serialising logins inside
 * this single Node process removes that race. A short timeout prevents a stuck
 * request from blocking later sign-ins.
 */
const HOLD_LIMIT_MS = 5000
let tail: Promise<void> = Promise.resolve()
const RELEASE = Symbol("loginRelease")
type Ctx = Record<string | symbol, unknown>

export const acquireLoginLock: CollectionBeforeOperationHook = async ({ args, context, operation }) => {
  if (operation !== "login") return args
  const previous = tail
  let release!: () => void
  tail = new Promise<void>((resolve) => (release = resolve))
  await previous
  const timer = setTimeout(release, HOLD_LIMIT_MS)
  ;(context as Ctx)[RELEASE] = () => {
    clearTimeout(timer)
    release()
  }
  return args
}

const release = (context: unknown) => {
  const fn = (context as Ctx | undefined)?.[RELEASE] as (() => void) | undefined
  if (fn) {
    ;(context as Ctx)[RELEASE] = undefined
    fn()
  }
}

export const releaseLoginLock: CollectionAfterOperationHook = async ({ operation, req, result }) => {
  if (operation === "login") release(req.context)
  return result
}

export const releaseLoginLockOnError: CollectionAfterErrorHook = async ({ context }) => {
  release(context)
}
