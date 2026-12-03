/** Pyodide is pinned (PLAN, offline cache). Override with VITE_PYODIDE_BASE to self-host (e.g. behind a school firewall). */
export const PYODIDE_VERSION = '0.29.5'
export const PYODIDE_BASE: string =
  (import.meta.env?.VITE_PYODIDE_BASE as string | undefined) ?? `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`

/** Pyodide packages each worker loads. scripts/selfhost.mjs reads these two lists (with their dependencies) to know what to host. */
export const RUNTIME_PACKAGES = ['micropip', 'numpy', 'pygame-ce']
export const LANGUAGE_PACKAGES = ['micropip', 'jedi']
/** Loaded only when a project needs them: cffi for pymunk (miniworlds_physics), which micropip does not pull in by itself. */
export const ON_DEMAND_PACKAGES = ['cffi']

/** Soft stop gets this long before the worker is terminated (a program stuck in a loop cannot answer). */
export const STOP_TIMEOUT_MS = 1500
/** A boot (Pyodide + wheels over the network) that takes longer is reported instead of waiting forever. */
export const BOOT_TIMEOUT_MS = 90_000
/** Requests to a worker that stays silent get this long before they fail (no leaked waiters). */
export const RPC_TIMEOUT_MS = 8_000
/** micropip can be slow on a bad network, but not endless. */
export const INSTALL_TIMEOUT_MS = 120_000
/** While idle, the page checks now and then that the worker is still alive. */
export const HEARTBEAT_MS = 15_000
