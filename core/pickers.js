// Επιλογή μέλους / επαφής με αναζήτηση (Μητρώο Μελών, Επαρχίες, Στοές). Χρησιμοποιείται σε όλες τις φόρμες.
import { db } from './store.js';
import { esc, matches, sortBy } from './util.js';

// Διαγραμμένο μέλος (ΔΙΑΓΡΑΦΕΝ σε όλες τις Στοές του — members.js isDereg): απαγορεύεται κάθε επικοινωνία.
export const noContact = (m) => !!m && Number(m.no_contact) === 1;
export const NO_CONTACT = '⛔ Διαγραμμένος — απαγορεύεται κάθε επικοινωνία';
export const memberName = (m) => `${m.surname || ''} ${m.first_name || ''}`.trim();
export const memberLodges = (mid) => db.all('member_lodges').filter((l) => l.member_id === mid);
export function searchMembers(q, limit = 12, withBlocked = false) {
  if (!q || q.trim().length < 2) return [];
  const byM = {};
  for (const l of db.all('member_lodges')) (byM[l.member_id] ||= []).push(`${l.lodge_name} ${l.lodge_number}`);
  return sortBy(db.all('member_registry').filter((m) => (withBlocked || !noContact(m)) && matches(q, m.surname, m.first_name, m.surname_variants, m.first_name_variants, m.email, m.other_emails, m.mobile, m.other_mobiles, m.registry_no, m.diploma_no ? 'MM' + m.diploma_no : '', m.registry_no != null ? 'M' + m.registry_no : '', (byM[m.id] || []).join(' '))), 'surname', 'first_name').slice(0, limit);
}

// Πεδίο αναζήτησης· onPick(item) όταν επιλεγεί. items(q) → [{label, sub, value}]
export function attachPicker(input, items, onPick) {
  const box = document.createElement('div');
  box.className = 'picker-list'; box.hidden = true;
  input.parentElement.classList.add('picker');
  input.after(box);
  let cur = [];
  const show = () => {
    cur = items(input.value.trim());
    box.innerHTML = cur.map((it, i) => `<button type="button" data-i="${i}"><b>${esc(it.label)}</b>${it.sub ? `<br><small class="muted">${esc(it.sub)}</small>` : ''}</button>`).join('')
      || (input.value.trim().length >= 2 ? '<div class="muted" style="padding:8px">Δεν βρέθηκε — συμπληρώστε χειροκίνητα.</div>' : '');
    box.hidden = !box.innerHTML;
  };
  input.addEventListener('input', show);
  input.addEventListener('focus', () => { if (input.value.trim()) show(); });
  box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; onPick(cur[+b.dataset.i].value); box.hidden = true; input.value = ''; });
  document.addEventListener('pointerdown', (e) => { if (!box.contains(e.target) && e.target !== input) box.hidden = true; });
}

// Λίστες επιλογής Αδελφών: με την Προσφώνηση από την Επετηρίδα (π.χ. «Πσεβ. Αδ. Παπαδόπουλος Γεώργιος»)
export const memberItems = (q) => searchMembers(q).map((m) => ({ label: [((t) => (t && t !== 'Αδ.' ? t : ''))(memberTitle(m)), memberName(m)].filter(Boolean).join(' '), sub: [String(m.diploma_no ?? '').trim() ? 'MM' + String(m.diploma_no).trim() : m.registry_no != null ? 'M' + m.registry_no : '', m.degree, m.email, m.mobile, memberLodges(m.id).map((l) => `${l.lodge_name} ${l.lodge_number}`).join(', ')].filter(Boolean).join(' · '), value: m }));

// Τίτλος μέλους (π.χ. «Πσεβ. Αδ.») — ορίζεται από τις Ευχές/Εορτολόγιο, που γνωρίζουν αξιώματα και Επετηρίδα
let titleFn = () => '';
export const setMemberTitle = (fn) => { titleFn = fn; };
export const memberTitle = (m) => (m ? titleFn(m) || '' : '');
export const titledName = (m) => [memberTitle(m), `${m.first_name || ''} ${m.surname || ''}`.trim()].filter(Boolean).join(' ');

// Όλες οι επαφές για παραλήπτες: Επαρχίες (Γραμματεία, ΕπΜΔ, ΕπΜΓρ.), Στοές, μέλη
let contactSources = [];
export const addContactSource = (fn) => contactSources.push(fn);
export function contactItems(q) {
  if (!q || q.length < 2) return [];
  const out = [];
  for (const src of contactSources) for (const c of src()) if (matches(q, c.name, c.email, c.sub)) out.push({ label: c.name, sub: [c.sub, c.email].filter(Boolean).join(' · '), value: c });
  for (const m of searchMembers(q, 8)) out.push({ label: memberName(m), sub: ['Μέλος', m.email].filter(Boolean).join(' · '), value: { name: titledName(m), email: m.email || '', member_id: m.id } });
  return out.slice(0, 20);
}

// Ομάδες παραληπτών για άμεση ενημέρωση (π.χ. «officers»: εν ενεργεία Μεγάλοι Αξιωματικοί, «stewards»: Μεγάλοι Επιμελητές).
// Ορίζονται από τα modules που τις γνωρίζουν (grand-stewards.js)· fn() → { label, people: [{ name, email }] }
// email: ΜΟΝΟ το κύριο email του Μητρώου (όχι τα «Άλλα email»)· χωρίς διαγραμμένους.
const groups = {};
// field: σε ποιο πεδίο μπαίνουν τα email ('bcc' προεπιλογή· 'cc' = Κοιν., π.χ. Επαρχιακές Μεγάλες Γραμματείες, Στοές Κέντρου)
export const setRecipientGroup = (key, label, fn, { field = 'bcc' } = {}) => { groups[key] = { label, fn, field }; };
export const recipientGroups = () => Object.entries(groups).map(([key, g]) => ({ key, label: g.label, field: g.field }));
export const groupFieldLabel = (f) => (f === 'cc' ? 'Κοιν.' : f === 'to' ? 'Προς' : 'Bcc');
export function recipientGroup(key) {
  const g = groups[key];
  if (!g) return { label: '', people: [], emails: [], missing: [] };
  const people = g.fn() || [], emails = [...new Map(people.filter((p) => p.email).map((p) => [p.email.toLowerCase(), p.email])).values()];
  return { label: g.label, field: g.field, people, emails, missing: people.filter((p) => !p.email).map((p) => p.name) };
}
// Κύριο email μέλους (πεδίο «Email»), αν έχει πολλά χωρισμένα με κόμμα κρατά το πρώτο
export const primaryEmailOf = (m) => (m ? String(m.email || '').split(/[;,\s]+/).find((e) => e.includes('@')) || '' : '');
