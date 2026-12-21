// Σωστή γραφή ονομάτων: «ΔΗΜΗΤΡΙΟΣ» / «δημητριος» → «Δημήτριος», «ΠΑΠΑΔΟΠΟΥΛΟΣ» → «Παπαδόπουλος» (οι τόνοι από τα ονόματα
// του Μητρώου Μελών και του Εορτολογίου)· ξένα ονόματα μένουν με λατινικούς χαρακτήρες σε «John Smith» (proper case).
import { db } from './store.js';

const GR = /[\u0370-\u03ff\u1f00-\u1fff]/;
const LAT = /[A-Za-z]/;
// κλειδί σύγκρισης: χωρίς τόνους, πεζά, «ς» → «σ»
export const nameKey = (w) => String(w || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ').trim();

let memo = { head: undefined, dict: null };
// Λεξικό γραφής: κλειδί → η συχνότερη τονισμένη μορφή (από Μητρώο Μελών + Εορτολόγιο)
export function nameDict() {
  if (memo.head === db.head && memo.dict) return memo.dict;
  const cnt = new Map();
  const add = (w, n = 1) => {
    for (const part of String(w || '').split(/[\s-]+/)) {
      if (!GR.test(part) || !/[άέήίόύώΐΰ]/.test(part) || part === part.toUpperCase()) continue; // μόνο σωστά γραμμένες (πεζά με τόνο)
      const k = nameKey(part); if (!k) continue;
      const m = cnt.get(k) || new Map(); m.set(part, (m.get(part) || 0) + n); cnt.set(k, m);
    }
  };
  for (const m of db.all('member_registry')) { add(m.first_name); add(m.surname); }
  for (const n of db.all('namedays')) { add(n.name, 5); add(n.official, 5); }
  const dict = new Map();
  for (const [k, m] of cnt) dict.set(k, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]);
  memo = { head: db.head, dict };
  return dict;
}

const cap = (w) => (w ? w.charAt(0).toLocaleUpperCase('el') + w.slice(1) : w);
function fixGreekWord(w, dict) {
  const lower = w.toLocaleLowerCase('el').replace(/σ(?=$|[^α-ωάέήίόύώϊϋΐΰ])/g, 'ς');
  const k = nameKey(lower), hit = dict && dict.get(k);
  if (hit) return cap(hit.toLocaleLowerCase('el').replace(/σ$/, 'ς'));
  return cap(lower);
}
function fixLatinWord(w) {
  // John · McDonald · O'Brien · Jean-Luc
  return w.toLowerCase().replace(/(^|['’-])([a-z])/g, (m, p, c) => p + c.toUpperCase()).replace(/^Mc([a-z])/, (m, c) => 'Mc' + c.toUpperCase());
}
// Ένα ονοματεπώνυμο σε σωστή γραφή (κάθε λέξη ξεχωριστά· παύλες διατηρούνται)
export function properName(text, dict = null) {
  const d = dict || nameDict();
  return String(text || '').replace(/\s+/g, ' ').trim().split(' ').map((word) => word.split('-').map((w) => {
    if (!w) return w;
    if (GR.test(w)) return fixGreekWord(w, d);
    if (LAT.test(w)) return fixLatinWord(w);
    return w;
  }).join('-')).join(' ');
}
// Χρειάζεται διόρθωση; (κεφαλαία, χωρίς τόνο, ανάμεικτοι χαρακτήρες)
export function nameIssue(text) {
  const t = String(text || '').trim(); if (!t) return '';
  if (t.split(' ').some((w) => GR.test(w) && LAT.test(w))) return 'ανάμεικτα ελληνικά-λατινικά';
  if (t.length > 2 && t === t.toUpperCase() && /[A-ZΑ-Ω]/.test(t)) return 'όλο κεφαλαία';
  if (t.split(' ').some((w) => GR.test(w) && w.length > 2 && !/[άέήίόύώΐΰ]/.test(w))) return 'χωρίς τόνο';
  return '';
}
