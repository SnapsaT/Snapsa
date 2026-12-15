// src/IroncladLoader.js
// Loads the compiled Snapsa security module (wasm-pack output in src/snapsa_security).
// If it is missing or wrong, the app still runs; the lock pill says exactly what is wrong.
const found = import.meta.glob(['./snapsa_security/snapsa_security.js', './snapsa_security.js']);
let cached = null;
export async function loadIronclad() {
  if (cached) return cached;
  const keys = Object.keys(found);
  if (!keys.length) throw new Error('snapsa_security files are not in src/ (build not saved)');
  let m;
  try { m = await found[keys[0]](); } catch (e) { throw new Error('could not read the module: ' + (e && e.message ? e.message : e)); }
  try { if (typeof m.default === 'function') await m.default(); } catch (e) { throw new Error('module file (.wasm) failed to load: ' + (e && e.message ? e.message : e)); }
  if (typeof m.SnapsaSecurity !== 'function') throw new Error('wrong module: no SnapsaSecurity inside (old ironclad build?)');
  cached = m;
  return m;
}
