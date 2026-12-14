#!/usr/bin/env node
// Δείπνο 19/12/2026 — λίστα από τα ΑΠΕΣΤΑΛΜΕΝΑ «Επιβεβαίωση Εγγραφής» / «Ενημέρωση Εγγραφής» του λογαριασμού ελέγχου
// (grand.chancellor@nglgreece.gr). Το email επιβεβαίωσης φεύγει από τον Worker του δείπνου ΜΟΝΟ μετά από επιτυχή καταχώριση,
// άρα κάθε απεσταλμένο = μία εγγραφή· η «Ενημέρωση Εγγραφής» αντικαθιστά τα στοιχεία της ίδιας εγγραφής (ίδιο κινητό).
//
// Χρήση: node corfu-2026/tools/dinner-from-sent.mjs <dinner-sent.json> --data <nglg-grammateia-data> [--live N] [--dry-run]
//   <dinner-sent.json>: πίνακας μηνυμάτων όπως τα διαβάζει το Claude από το Gmail (ΠΟΤΕ στο δημόσιο αποθετήριο):
//     { date, kind: "confirm"|"update", test, assembly: "dec2026"|"may2027", fullname, salutation, status_office,
//       province, lodge, partners, mobile, email }
//   --live N: το σύνολο εγγραφών του Worker (/api/stats → dec2026.registrations) για σύγκριση.
//   --merge: σταδιακή ενημέρωση — ξεκινά από το υπάρχον αρχείο και εφαρμόζει μόνο τα νέα μηνύματα
//            (ο τρίωρος έλεγχος ψάχνει από το «last_message» του αρχείου και μετά). Χωρίς --merge: πλήρης ανακατασκευή.
//   Κάθε γραμμή έχει «key»: σύνοψη SHA-256 του κινητού (όχι το κινητό), ώστε η Ενημέρωση να βρίσκει την ίδια εγγραφή.
// Γράφει ΜΟΝΟ στο ιδιωτικό αποθετήριο: files/corfu-2026/dinner-sent.json — χωρίς κινητά/email
// (όνομα, επώνυμο, προσφώνηση, αξίωμα, Επαρχία, Στοά, συνοδοί, ημερομηνία). Η εφαρμογή το περνά στη σελίδα corfu-2026/
// μόνο στον browser της συσκευής (localStorage «corfu2026-gala»), όπως τα email του Μητρώου.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^(00)?30(?=69)/, '');
export function splitName(full) {
  const t = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (t.length < 2) return { name: t[0] || '', surname: '' };
  return { name: t.slice(0, -1).join(' '), surname: t[t.length - 1] };
}
const officeOf = (s) => { const v = String(s || '').trim(); const i = v.indexOf(' - '); return (i >= 0 ? v.slice(i + 3) : v).trim(); };

export const keyOf = (m) => { const mob = digits(m.mobile); return mob.length >= 10 ? 'h:' + createHash('sha256').update(mob).digest('hex').slice(0, 16) : 'n:' + fold(m.fullname); };
// Δοκιμαστικά ονόματα χωρίς «[ΔΟΚΙΜΗ]» στο θέμα (π.χ. «test test», «εεε εεε»): όλες οι λέξεις ίδιες ή test/δοκιμή
export const looksTest = (full) => { const t = fold(full).split(' ').filter(Boolean); return t.some((w) => /^(TEST|ΔΟΚΙΜΗ|ΔΟΚΙΜΑΣΤΙΚ\S*)$/.test(w)) || (t.length > 1 && t.every((w) => w === t[0])); };
export function buildDinner(messages, { assembly = 'dec2026', prior = [] } = {}) {
  const msgs = messages.filter((m) => !m.test && !looksTest(m.fullname) && (m.assembly || 'dec2026') === assembly && (m.fullname || '').trim())
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const byKey = new Map(prior.filter((r) => r.key).map((r) => [r.key, r])), errors = messages.filter((m) => m.error).length;
  let last = prior.reduce((d, r) => (String(r.updated || r.date) > d ? String(r.updated || r.date) : d), '');
  for (const m of msgs) {
    const k = keyOf(m), prev = byKey.get(k);
    if (prev && String(prev.updated || prev.date) >= String(m.date)) continue; // ήδη εφαρμοσμένο
    // Ενημέρωση = νέα στοιχεία της ίδιας εγγραφής· νέα «Επιβεβαίωση» με το ίδιο κινητό = επανεγγραφή μετά από διαγραφή.
    const { name, surname } = splitName(m.fullname);
    byKey.set(k, { key: k, name, surname, fullname: String(m.fullname).trim(), salutation: m.salutation || '', office: officeOf(m.status_office),
      province: m.province || '', lodge: m.lodge || '', partners: Math.max(0, Number(m.partners) || 0),
      date: prev ? prev.date : m.date, updated: prev ? m.date : '' });
    if (String(m.date) > last) last = String(m.date);
  }
  const rows = [...byKey.values()].sort((a, b) => (a.surname + ' ' + a.name).localeCompare(b.surname + ' ' + b.name, 'el'));
  // Πιθανά διπλά: ίδιο ονοματεπώνυμο με διαφορετικό κινητό
  const seen = new Map(), dups = [];
  for (const r of rows) { const k = fold(r.fullname).split(' ').sort().join(' '); if (seen.has(k)) dups.push(r.fullname); else seen.set(k, 1); }
  const partners = rows.reduce((n, r) => n + r.partners, 0);
  return { rows, registrations: rows.length, partners, total: rows.length + partners, messages: msgs.length, duplicates: dups, errors, last_message: last };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const input = args.find((a, i) => !a.startsWith('--') && !['--data', '--live'].includes(args[i - 1]));
  const dataRepo = opt('--data'), live = opt('--live') != null ? Number(opt('--live')) : null, dry = args.includes('--dry-run');
  if (!input || !dataRepo) { console.error('Χρήση: node corfu-2026/tools/dinner-from-sent.mjs <dinner-sent.json> --data <nglg-grammateia-data> [--live N] [--dry-run]'); process.exit(2); }
  const messages = JSON.parse(readFileSync(input, 'utf8'));
  if (!Array.isArray(messages)) throw Error('Το αρχείο πρέπει να είναι πίνακας μηνυμάτων');
  const file = join(dataRepo, 'files', 'corfu-2026', 'dinner-sent.json');
  let prev = null; try { prev = JSON.parse(readFileSync(file, 'utf8')); } catch {}
  const r = buildDinner(messages, { prior: args.includes('--merge') ? prev?.rows || [] : [] });
  const out = { updated: new Date().toISOString(), source: 'Απεσταλμένα «Επιβεβαίωση / Ενημέρωση Εγγραφής» (δείπνο 19/12/2026)',
    registrations: r.registrations, partners: r.partners, total: r.total, live_registrations: live, last_message: r.last_message, rows: r.rows };
  const prevKeys = new Set((prev?.rows || []).map((x) => fold(x.fullname)));
  const added = r.rows.filter((x) => !prevKeys.has(fold(x.fullname))).map((x) => x.fullname);
  const same = prev && JSON.stringify(prev.rows) === JSON.stringify(out.rows);
  if (!dry && !same) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(out, null, 2) + '\n'); }
  console.log(JSON.stringify({ messages: r.messages, registrations: r.registrations, partners: r.partners, total: r.total,
    live_registrations: live, last_message: r.last_message, difference: live == null ? null : live - r.registrations, new_since_last: added.length,
    possible_duplicates: r.duplicates.length, read_errors: r.errors, written: !dry && !same, file: existsSync(file) ? file : null }, null, 2));
}
