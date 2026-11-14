/**
 * Keeps the result of an async function in memory for a while, per server instance, and shares
 * one in-flight call between concurrent requests. For read-mostly data that only changes when an
 * import runs (the home page's counts and featured products), this turns "several database
 * statements on every page view" into "several statements every few minutes". A failed call is
 * never kept.
 */
export function ttlMemo<A extends unknown[], T>(
  fn: (...args: A) => Promise<T>,
  ttlMs: number,
  keyFor: (...args: A) => string = (...args) => JSON.stringify(args),
): ((...args: A) => Promise<T>) & { clear: () => void } {
  const entries = new Map<string, { at: number; value: Promise<T> }>();
  const memoized = (...args: A): Promise<T> => {
    const key = keyFor(...args);
    const hit = entries.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    const entry = { at: Date.now(), value: fn(...args) };
    entries.set(key, entry);
    entry.value.catch(() => {
      if (entries.get(key) === entry) entries.delete(key);
    });
    return entry.value;
  };
  memoized.clear = () => entries.clear();
  return memoized;
}
