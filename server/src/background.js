// Runs work after the HTTP response is sent.
// On Vercel the function is frozen once it responds, so the work is handed to waitUntil()
// which keeps the function alive until the promise settles.
let waitUntil = null;
if (process.env.VERCEL) {
  try {
    ({ waitUntil } = await import('@vercel/functions'));
  } catch {
    waitUntil = null;
  }
}

export function background(label, promise) {
  const p = Promise.resolve(promise).catch((e) => console.error(`[${label}]`, e?.message || e));
  if (waitUntil) waitUntil(p);
  return p;
}
