// src/IroncladLoader.js
// Loads the compiled Rust module (wasm-pack output in src/ironclad_security). If the module has not been built yet,
// the app still builds and runs normally: encryption simply reports "not available" (amber/red lock) until it is added.
const found = import.meta.glob(['./ironclad_security/ironclad_security.js', './ironclad_security.js']);
let cached = null;
export async function loadIronclad() {
  if (cached) return cached;
  const keys = Object.keys(found);
  if (!keys.length) throw new Error('The Rust encryption module has not been added to the app yet');
  const m = await found[keys[0]]();
  if (typeof m.default === 'function') await m.default();
  cached = m;
  return m;
}
