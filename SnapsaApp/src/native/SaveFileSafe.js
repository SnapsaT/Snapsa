// src/native/SaveFileSafe.js
// Saves a text file (like your data copy) on the phone and CHECKS that it really exists before saying "saved".
// Order: 1) your Documents/Snapsa folder  2) the phone's share sheet (save to Files, Drive, WhatsApp…)  3) honest failure.
import { Capacitor, registerPlugin } from '@capacitor/core';
const Filesystem = registerPlugin('Filesystem');
const Directory = { Documents: 'DOCUMENTS', Cache: 'CACHE' };
const Encoding = { UTF8: 'utf8' };

export async function saveTextFile(name, text, mime = 'application/json') {
  const native = Capacitor.isNativePlatform();
  if (!native) {
    try {
      const o = URL.createObjectURL(new Blob([text], { type: mime }));
      const a = document.createElement('a'); a.href = o; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(o), 4000);
      return { ok: true, where: 'your Downloads' };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }
  // 1) Documents/Snapsa
  try {
    try { await Filesystem.requestPermissions(); } catch {}
    const w = await Filesystem.writeFile({ path: `Snapsa/${name}`, data: text, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
    const st = await Filesystem.stat({ path: `Snapsa/${name}`, directory: Directory.Documents });
    if (st && Number(st.size) > 0) return { ok: true, where: 'Documents/Snapsa', uri: w && w.uri };
  } catch (e) { console.warn('[save] documents failed', e && e.message); }
  // 2) share sheet
  try {
    const w = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    const st = await Filesystem.stat({ path: name, directory: Directory.Cache });
    const Share = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share;
    if (st && Number(st.size) > 0 && Share && w && w.uri) {
      await Share.share({ title: name, text: name, url: w.uri, dialogTitle: 'Save your Snapsa file' });
      return { ok: true, where: 'the place you picked' };
    }
  } catch (e) { if (/cancel/i.test(String(e && e.message))) return { ok: false, cancelled: true }; console.warn('[save] share failed', e && e.message); }
  return { ok: false, error: 'The phone would not let Snapsa save the file' };
}
