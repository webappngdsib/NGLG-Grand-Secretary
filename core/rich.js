// Μορφοποίηση κειμένου (Έντονα, Πλάγια, Μέγεθος) σε επιλεγμένο τμήμα: το κείμενο μένει απλό, με σημάνσεις
//   [b]…[/b]  [i]…[/i]  [size=14]…[/size]   (μέγεθος σε pt)
//   [align=left|center|right|justify]…[/align]   στοίχιση ολόκληρων γραμμών/παραγράφων
// richHtml → έντυπο/PDF/email HTML · richPlain → απλό κείμενο (email χωρίς HTML, WhatsApp) · richRuns → Word
import { linkify, linkPlain } from './util.js';

export const SIZES = [['9', 'Μικρά'], ['13', 'Μεγάλα'], ['16', 'Πολύ μεγάλα'], ['20', 'Τίτλος']];
const TAG = /\[(\/?)(b|i|size|align)(?:=(\d{1,2}|left|center|right|justify))?\]/g;
export const ALIGNS = [['left', '⇤', 'Στοίχιση αριστερά'], ['center', '↔', 'Στοίχιση στο κέντρο'], ['right', '⇥', 'Στοίχιση δεξιά'], ['justify', '☰', 'Πλήρης στοίχιση']];
const ALIGN_RE = /\[align=(left|center|right|justify)\]([\s\S]*?)\[\/align\]\n?/g;
// Τμήματα κειμένου με τη στοίχισή τους (για το Word): [{ align: 'center' | null, text }]
export function alignSegments(t) {
  const s = String(t ?? ''), out = [];
  let last = 0, m;
  ALIGN_RE.lastIndex = 0;
  while ((m = ALIGN_RE.exec(s))) { if (m.index > last) out.push({ align: null, text: s.slice(last, m.index) }); out.push({ align: m[1], text: m[2] }); last = ALIGN_RE.lastIndex; }
  if (last < s.length) out.push({ align: null, text: s.slice(last) });
  return out;
}
const okSize = (n) => Math.min(36, Math.max(6, Number(n) || 11.5));

export const richPlain = (t) => linkPlain(String(t ?? '').replace(TAG, ''));

// Ζεύγη σημάνσεων → HTML (ανοιχτές/μονές σημάνσεις απλώς αφαιρούνται)
export function richHtml(t, { links = true } = {}) {
  let h = linkify(t, { links }), prev; // [λέξη](url): σύνδεσμος (links=false → μόνο η λέξη)
  do {
    prev = h;
    h = h.replace(/\[b\]([\s\S]*?)\[\/b\]/g, '<b>$1</b>').replace(/\[i\]([\s\S]*?)\[\/i\]/g, '<i>$1</i>')
      .replace(/\[size=(\d{1,2})\]([\s\S]*?)\[\/size\]/g, (_, n, x) => `<span style="font-size:${okSize(n)}pt">${x}</span>`);
  } while (h !== prev);
  h = h.replace(ALIGN_RE, (_, a, x) => `<div class="ral" style="text-align:${a}">${x}</div>`);
  return h.replace(TAG, '');
}

// → [{ text, bold, italic, size }] για το Word
export function richRuns(t) {
  const out = [], st = { b: 0, i: 0, size: [] };
  let last = 0, m;
  const push = (s) => { if (s) out.push({ text: s, bold: st.b > 0, italic: st.i > 0, size: st.size.length ? okSize(st.size[st.size.length - 1]) : null }); };
  const s = linkPlain(t); // Word: «λέξη (url)»
  TAG.lastIndex = 0;
  while ((m = TAG.exec(s))) {
    push(s.slice(last, m.index)); last = TAG.lastIndex;
    const close = m[1] === '/', k = m[2];
    if (k === 'size') { if (close) st.size.pop(); else st.size.push(m[3]); } else st[k] = Math.max(0, st[k] + (close ? -1 : 1));
  }
  push(s.slice(last));
  return out;
}

// Μπάρα μορφοποίησης πάνω από ένα textarea: τυλίγει το επιλεγμένο κείμενο
export function formatBar(ta) {
  if (!ta || ta.dataset.richBar) return;
  ta.dataset.richBar = '1';
  const bar = document.createElement('div');
  bar.className = 'richbar noprint';
  bar.innerHTML = `<button type="button" data-w="b" title="Έντονα (Ctrl+B)"><b>B</b></button><button type="button" data-w="i" title="Πλάγια (Ctrl+I)"><i>I</i></button>
<select data-w="size" title="Μέγεθος γραμμάτων"><option value="">Μέγεθος…</option>${SIZES.map(([v, l]) => `<option value="${v}">${l} (${v})</option>`).join('')}</select>
<span class="rb-align">${ALIGNS.map(([a, sym, t]) => `<button type="button" data-w="align" data-a="${a}" title="${t} — του επιλεγμένου κειμένου (χωρίς επιλογή: όλο το κείμενο)">${sym}</button>`).join('')}</span>
<button type="button" data-w="clear" title="Αφαίρεση μορφοποίησης από την επιλογή">✕ Καθαρισμός</button><small class="muted">Επιλέξτε κείμενο και πατήστε.</small>`;
  ta.before(bar);
  const wrap = (open, close) => {
    const a = ta.selectionStart, z = ta.selectionEnd, v = ta.value;
    if (a === z) { ta.focus(); return; }
    ta.value = v.slice(0, a) + open + v.slice(a, z) + close + v.slice(z);
    ta.setSelectionRange(a + open.length, z + open.length);
    ta.focus(); ta.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const clear = () => {
    const a = ta.selectionStart, z = ta.selectionEnd, v = ta.value;
    const sel = a === z ? v : v.slice(a, z), clean = richPlain(sel);
    ta.value = a === z ? clean : v.slice(0, a) + clean + v.slice(z);
    ta.focus(); ta.dispatchEvent(new Event('input', { bubbles: true }));
  };
  // Στοίχιση: ολόκληρες γραμμές της επιλογής (χωρίς επιλογή: όλο το κείμενο)· αντικαθιστά προηγούμενη στοίχιση στο ίδιο τμήμα
  const align = (a) => {
    let s = ta.selectionStart, z = ta.selectionEnd, v = ta.value;
    if (s === z) { s = 0; z = v.length; } else { s = v.lastIndexOf('\n', s - 1) + 1; const e = v.indexOf('\n', z - (v[z - 1] === '\n' ? 1 : 0)); z = e < 0 ? v.length : e; }
    const inner = v.slice(s, z).replace(/\[\/?align(?:=[a-z]+)?\]/g, '');
    const ins = a === 'justify' && s === 0 && z === v.length ? inner : `[align=${a}]${inner}[/align]`;
    ta.value = v.slice(0, s) + ins + v.slice(z);
    ta.setSelectionRange(s, s + ins.length);
    ta.focus(); ta.dispatchEvent(new Event('input', { bubbles: true }));
  };
  bar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // να μη χαθεί η επιλογή
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.w === 'clear') clear(); else if (b.dataset.w === 'align') align(b.dataset.a); else wrap(`[${b.dataset.w}]`, `[/${b.dataset.w}]`);
  });
  const sel = bar.querySelector('select');
  sel.addEventListener('change', () => { // το textarea κρατά την επιλογή του και μετά την απώλεια εστίασης
    const n = sel.value; sel.value = '';
    if (n) wrap(`[size=${n}]`, '[/size]');
  });
  ta.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'b' || k === 'i') { e.preventDefault(); wrap(`[${k}]`, `[/${k}]`); }
  });
}
// «🔗 Link σε λέξη»: η επιλεγμένη λέξη → [λέξη](https://…) (χωρίς επιλογή: ζητά και τη λέξη)
export function insertLink(ta, ask = (m, d) => window.prompt(m, d)) {
  if (!ta) return false;
  const a = ta.selectionStart, z = ta.selectionEnd, v = ta.value;
  let word = v.slice(a, z).replace(/[\[\]\n]+/g, ' ').trim();
  if (!word) word = String(ask('Λέξη που θα γίνει σύνδεσμος (π.χ. ΔΗΛΩΣΗ):', '') || '').replace(/[\[\]\n]+/g, ' ').trim();
  if (!word) return false;
  let url = String(ask(`Διεύθυνση (link) για τη λέξη «${word}»:`, 'https://') || '').trim().replace(/\s+/g, '');
  if (!url || /^https?:\/\/$/i.test(url)) return false;
  if (!/^(https?:\/\/|mailto:)/i.test(url)) url = (/^[^@/]+@[^@/]+\.[^@/]+$/.test(url) ? 'mailto:' : 'https://') + url.replace(/^\/+/, '');
  const ins = `[${word}](${url})`;
  ta.value = v.slice(0, a) + ins + v.slice(z);
  ta.setSelectionRange(a + ins.length, a + ins.length);
  ta.focus(); ta.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}
// Όλα τα «Κείμενο» της σελίδας
export const attachFormatBars = (root) => root.querySelectorAll('textarea[name=body], textarea[name=g_body], textarea[data-rich]').forEach(formatBar);
