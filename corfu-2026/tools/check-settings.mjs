#!/usr/bin/env node
// Ρυθμίσεις του τρίωρου ελέγχου email του Claude (σελίδα #/claude-check της εφαρμογής).
// Διαβάζει το κλειδί «claude_mail_check» από το data/settings.json του ΙΔΙΩΤΙΚΟΥ αποθετηρίου δεδομένων
// και τυπώνει τις τελικές ρυθμίσεις (με τις προεπιλογές) ως JSON, μαζί με το έτοιμο Gmail query.
// Χρήση: node corfu-2026/tools/check-settings.mjs --data <nglg-grammateia-data>/data
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const CHECK_DEFAULT = {
  enabled: true,
  account: 'grand.chancellor@nglgreece.gr',
  after: '2026-11-01',
  subjects: ['ΜΕΤΑΚΙΝΗΣΗ', 'ΔΙΑΜΟΝΗ', 'ΚΕΡΚΥΡΑ ΜΕΤΑΚΙΝΗΣΗ'],
  ignore: ['Επιβεβαίωση Εγγραφής'],
  excuse: ['εξωτερικό', 'δεν θα μπορέσω', 'δεν θα παραστώ', 'δυστυχώς', 'λυπάμαι'],
  report: 'changes',
  notes: '',
};

const i = process.argv.indexOf('--data');
const dir = i > 0 ? process.argv[i + 1] : null;
let raw = null, source = 'defaults';
if (dir) {
  try {
    const settings = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'));
    if (settings.claude_mail_check) { raw = settings.claude_mail_check; source = 'settings.json'; }
  } catch (e) { source = 'defaults (settings.json unreadable: ' + e.message + ')'; }
}
let v = {};
try { v = typeof raw === 'string' ? JSON.parse(raw) : (raw || {}); } catch { source = 'defaults (invalid JSON)'; }
const s = { ...CHECK_DEFAULT, ...v };
const list = (x) => (Array.isArray(x) ? x : String(x || '').split(/\n|,/)).map((t) => String(t).trim()).filter(Boolean);
for (const k of ['subjects', 'ignore', 'excuse']) s[k] = list(s[k]);
s.enabled = s.enabled !== false && s.enabled !== 'false';
s.report = s.report === 'always' ? 'always' : 'changes';
if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s.after))) s.after = CHECK_DEFAULT.after;

// Gmail query: όλες οι λέξεις των θεμάτων (με και χωρίς τόνους/πεζά όπως στο Code.gs), από την ημερομηνία έναρξης.
const fold = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
// Τονισμένες μορφές (όπως στο CFG.query του Code.gs), γιατί η φόρμα δέχεται θέματα χωρίς τόνους.
const ACCENTED = { ΜΕΤΑΚΙΝΗΣΗ: 'Μετακίνηση', ΔΙΑΜΟΝΗ: 'Διαμονή', ΚΕΡΚΥΡΑ: 'Κέρκυρα' };
const words = new Set();
for (const subj of s.subjects) for (const w of subj.split(/\s+/)) {
  if (!w) continue;
  words.add(w.toUpperCase()); words.add(fold(w).toUpperCase()); words.add(fold(w).toLowerCase());
  words.add(w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  const accented = ACCENTED[fold(w).toUpperCase()]; if (accented) words.add(accented);
}
const after = s.after.replace(/-/g, '/');
const q = (x) => (/\s/.test(x) ? `"${x}"` : x);
s.query = `after:${after} subject:(${[...words].map(q).join(' OR ')}) -in:trash -in:spam`;
s.excuse_query = `after:${after} (Κέρκυρα OR Κερκυρα OR μετακίνηση) (${s.excuse.map(q).join(' OR ')})`;
s.source = source;
console.log(JSON.stringify(s, null, 2));
