// Συμβολικές Στοές — η κεντρική βάση Στοών (αριθμός, όνομα, Ανατολή, ΕπΜΣτ., email, Σεβάσμιος, Γραμματέας, Τυπικό, τόπος).
import { db } from '../core/store.js';
import { module, flash, go, toast, bind, confirmDo } from '../core/app.js';
import { crud } from '../core/crud.js';
import { esc, sortBy, fold, fmtDate } from '../core/util.js';
import { addContactSource, attachPicker, memberItems } from '../core/pickers.js';
import { lodgeOfficer, linkOfficer, fullName } from '../core/officers.js';
import { provincialChoices } from './provinces.js';
import { resolveFileImages } from '../core/paper.js';

export const LODGE_STATUSES = ['Ενεργή', 'Σε αργία', 'Ανενεργή', 'Κλειστή'];
export const LODGE_KINDS = ['Κανονική', 'Ειδική', 'Ερευνητική', 'Αγγλόφωνη', 'Γαλλόφωνη', 'Γερμανόφωνη', 'Ιταλόφωνη'];
// Επίσημος κατάλογος Στοών (seed/lodges.json): αριθμός, όνομα, ΕπΜΣτ., Ανατολή, είδος, κατάσταση, Τυπικό, πλήρης τίτλος.
const official = async () => (await fetch(new URL('../seed/lodges.json', import.meta.url))).json();
const OFFICIAL_KEYS = ['name', 'provincial', 'orient', 'kind', 'status', 'ritual', 'full_title'];
db.seed('lodges', async () => (await official()).map((x, i) => ({ id: i + 1, ...x, email: '', master: '', secretary: '', secretary_email: '', meeting_place: '', notes: '', source: 'Επίσημος κατάλογος' })));
// Εφαρμογή του επίσημου καταλόγου σε υπάρχουσα βάση: ενημερώνει αυτά τα πεδία, προσθέτει όσες Στοές λείπουν·
// email, Σεβάσμιος, Γραμματέας, τόπος και σημειώσεις δεν αλλάζουν.
db.migrate('lodges-official-2026-10', async (tx) => {
  for (const x of await official()) {
    const ex = tx.find('lodges', (l) => lodgeNoKey(l.number) === lodgeNoKey(x.number));
    if (ex) tx.update('lodges', ex.id, Object.fromEntries(OFFICIAL_KEYS.map((k) => [k, x[k]])));
    else tx.insert('lodges', { ...x, email: '', master: '', secretary: '', secretary_email: '', meeting_place: '', notes: '', source: 'Επίσημος κατάλογος' });
  }
});

// Νέα Στοά 118 «ΑΤΛΑΣ» (Ανατολή Πειραιώς, ΕπΜΣτ. Πειραιώς & Νήσων Αρχ. Αιγαίου, ίδρυση 2/11/2026)· τα στοιχεία από τον επίσημο κατάλογο.
db.migrate('lodges-118-atlas-2026-10', async (tx) => {
  const x = (await official()).find((l) => l.number === '118'); if (!x) return;
  const ex = tx.find('lodges', (l) => lodgeNoKey(l.number) === '118');
  if (ex) tx.update('lodges', ex.id, { ...Object.fromEntries(OFFICIAL_KEYS.map((k) => [k, x[k]])), founded_on: ex.founded_on || x.founded_on });
  else tx.insert('lodges', { ...x, email: '', master: '', secretary: '', secretary_email: '', meeting_place: '', notes: '', source: 'Επίσημος κατάλογος' });
});

// Αντιστοίχιση Στοάς → Επαρχίας κατά τον πίνακα της Μεγάλης Γραμματείας (email Επαρχίας ανά Στοά, 28/10/2026): η Επαρχία κάθε Στοάς
// από τον επίσημο κατάλογο (π.χ. η 117 ΣΠΥΡΟΣ ΣΑΜΑΡΑΣ υπάγεται στην ΕπΜΣτ. Αθηνών)· τα υπόλοιπα στοιχεία δεν αλλάζουν.
db.migrate('lodges-provincial-by-province-email-2026-10', async (tx) => {
  for (const x of await official()) {
    const ex = tx.find('lodges', (l) => lodgeNoKey(l.number) === lodgeNoKey(x.number));
    if (ex && ex.provincial !== x.provincial) tx.update('lodges', ex.id, { provincial: x.provincial, full_title: x.full_title });
  }
});

// Τυπικό: 19 Στοές εργάζονται σε Σκωτικό (η Φοίνιξ Κερκύρας σε Σκωτικό 1700)· οι υπόλοιπες σε Emulation.
// Εντολή Μεγάλου Γραμματέως 6/12/2026: η Στοά 117 ανήκει στην ΕπΜΣτ. Ιονίων Νήσων· η Στοά 73 είναι κλειστή
db.migrate('lodges-117-ionian-73-closed-2026-12', (tx) => {
  const ion = tx.all('grand_lodges').find((p) => /Ιονίων/.test(p.short || ''));
  for (const l of tx.all('lodges')) {
    if (String(l.number) === '117' && ion && l.provincial !== ion.short) tx.update('lodges', l.id, { provincial: ion.short });
    if (String(l.number) === '73' && l.status !== 'Κλειστή') tx.update('lodges', l.id, { status: 'Κλειστή' });
  }
});
db.migrate('lodges-rituals-2026-10', (tx) => {
  for (const l of tx.all('lodges')) {
    const r = lodgeNoKey(l.number) === 'Φ' ? 'ΣΚΩΤΙΚΟ 1700' : String(l.ritual || '').trim() === 'Αμίλης' ? 'Emulation' : null;
    if (r && r !== l.ritual) tx.update('lodges', l.id, { ritual: r });
  }
});

// Οι 3, 31 και 85 (Emulation En / Schroder) εργάζονται κι αυτές σε Emulation.
db.migrate('lodges-rituals-emulation-2026-10', (tx) => {
  for (const l of tx.all('lodges')) if (['3', '31', '85'].includes(lodgeNoKey(l.number)) && l.ritual !== 'Emulation') tx.update('lodges', l.id, { ritual: 'Emulation' });
});

export const lodgeNoKey = (n) => { n = String(n ?? '').replace(/\s+/g, '').toUpperCase(); return n.replace(/^0+/, '') || n; };
const cleanGreek = (v) => String(v || '').toUpperCase().replace(/[ABEZHIKMNOPTXY]/g, (c) => 'ΑΒΕΖΗΙΚΜΝΟΡΤΧΥ'['ABEZHIKMNOPTXY'.indexOf(c)]);
export const cleanLodgeName = (v) => String(v || '').replace(/\s+/g, ' ').trim().split(' ')
  .map((w) => (/[A-Za-z]/.test(w) ? w.replace(/[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ]/g, (c) => 'ABEZHIKMNOPTYX'['ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ'.indexOf(c)]) : w)).join(' ');
const sortKey = (x) => (/^\d+$/.test(String(x.number)) ? Number(x.number) : 1e9);
export const lodgesAll = (activeOnly = false) => sortBy(db.all('lodges').filter((x) => !activeOnly || !['Ανενεργή', 'Κλειστή'].includes(x.status || 'Ενεργή')), sortKey, 'number');
export function lodgeTitle(x, prefix = 'Σεβ. Στοά') {
  const n = String(x.number || '').trim();
  let t = `${prefix} «${String(x.name || '').trim()}»`;
  if (/^\d+$/.test(n)) t += ` υπ’ αριθμ. ${n}`;
  if (String(x.orient || '').trim()) t += `, Αν. ${x.orient.trim()}`;
  return t;
}
export const lodgeEmail = (x) => String(x.email || '').trim() || String(x.secretary_email || '').trim();
// Γραμματέας της Στοάς (ονοματεπώνυμο): νέα πεδία επώνυμο/όνομα, αλλιώς το παλιό «Γραμματέας»
// Γραμματέας / Σεβάσμιος της Στοάς: από το Μητρώο (core/officers.js)
export const lodgeSecretaryName = (l) => (l ? lodgeOfficer(l, 'secretary').name : '');
export const lodgeMasterName = (l) => (l ? lodgeOfficer(l, 'master').name : '');
export const lodgeByNumber = (n) => db.all('lodges').find((l) => lodgeNoKey(l.number) === lodgeNoKey(n)) || null;
let countsMemo = { head: null, v: null };
export function lodgeMemberCounts() {
  if (countsMemo.head === db.head && countsMemo.v) return countsMemo.v;
  const active = new Set(db.all('member_registry').filter((m) => m.active !== 0).map((m) => m.id)), seen = {}, out = {};
  for (const l of db.all('member_lodges')) {
    // ίδιος έλεγχος με το Μητρώο (lodgeDeregged): χωρίς τόνους και για «Διαγραφή», «Μετεσθείς» κ.λπ.
    const st = fold(l.member_status).toUpperCase();
    if (!active.has(l.member_id) || /ΔΙΑΓΡΑΦ|ΜΕΤΕΣΘ/.test(st)) continue;
    const k = lodgeNoKey(l.lodge_number), key = k + ':' + l.member_id;
    if (!k || seen[key]) continue;
    seen[key] = 1; out[k] = (out[k] || 0) + 1;
  }
  countsMemo = { head: db.head, v: out };
  return out;
}

addContactSource(() => lodgesAll(true).filter(lodgeEmail).map((l) => ({ name: lodgeTitle(l), email: lodgeEmail(l), sub: `Στοά ${l.number} · ${l.provincial || ''}`, lodge_number: l.number })));

// Κελί αξιωματικού: όνομα (σύνδεσμος στο μέλος), email, κινητό — όλα από το Μητρώο
export const officerCell = (o) => !o || !o.name ? '<span class="muted">—</span>'
  : `${o.id ? `<a href="#/members/${o.id}">${esc(o.name)}</a>` : `${esc(o.name)} <span class="pill warn" title="Δεν βρέθηκε μοναδικό μέλος στο Μητρώο">⚠ χωρίς σύνδεση</span>`}`
    + (o.email ? `<br><small><a href="mailto:${esc(o.email)}">${esc(o.email)}</a></small>` : '') + (o.mobile ? `<br><small><a href="tel:${esc(String(o.mobile).replace(/[^\d+]/g, ''))}">${esc(o.mobile)}</a></small>` : '');
const rituals = () => [...new Set(db.all('lodges').map((x) => String(x.ritual || '').trim()).filter(Boolean))].sort();
const fields = [
  { k: 'number', label: 'Αριθμός Στοάς', required: true },
  { k: 'name', label: 'Όνομα Στοάς', required: true },
  { k: 'orient', label: 'Ανατολή (πόλη)', placeholder: 'π.χ. Αθηνών' },
  { k: 'provincial', label: 'Επαρχιακή / Περιφερειακή Μεγάλη Στοά', type: 'select', empty: '— Χωρίς ορισμό —', options: () => provincialChoices() },
  { k: 'founded_on', label: 'Ημερομηνία ίδρυσης', type: 'date' },
  { k: 'email', label: 'Email Στοάς', type: 'email' },
  { k: 'status', label: 'Κατάσταση', type: 'select', options: LODGE_STATUSES },
  { k: 'kind', label: 'Είδος', type: 'select', empty: '—', options: LODGE_KINDS },
  { k: 'full_title', label: 'Πλήρης τίτλος', full: true, placeholder: 'π.χ. ΣΣτ. 2 Ακρόπολις υπό την Σκ. της ΕπΜΣτ. Αθηνών' },
  { k: 'master_pick', label: '🔎 Σεβάσμιος από το Μητρώο Μελών', placeholder: 'επώνυμο, όνομα, αρ. μητρώου…', full: true },
  { k: 'master', label: 'Σεβάσμιος', help: 'Συνδέεται με το μέλος του Μητρώου· email/κινητό από το Μητρώο.' },
  { k: 'master_id', label: 'Μέλος (Σεβάσμιος)', type: 'number', hidden: true },
  { k: 'master_mobile', label: 'Κινητό Σεβασμίου (αν δεν υπάρχει στο Μητρώο)', type: 'tel' },
  { k: 'secretary_pick', label: '🔎 Γραμματέας από το Μητρώο Μελών', placeholder: 'επώνυμο, όνομα, αρ. μητρώου…', full: true },
  { k: 'secretary', label: 'Γραμματέας', help: 'Συνδέεται με το μέλος του Μητρώου.' },
  { k: 'secretary_id', label: 'Μέλος (Γραμματέας)', type: 'number', hidden: true },
  { k: 'secretary_email', label: 'Email Γραμματέα (θέσης — για την Πύλη)', type: 'email' },
  { k: 'secretary_mobile', label: 'Κινητό Γραμματέα', type: 'tel' },
  { k: 'next_installation', label: 'Επόμενη Εγκατάσταση Σεβασμίου (δήλωση Στοάς)', type: 'date', help: 'Από την Πύλη Γραμματέων ή χειροκίνητα.' },
  { k: 'doc_kanonismos', label: '📜 Εσωτερικός Κανονισμός (σύνδεσμος Drive)', placeholder: 'https://drive.google.com/…', help: 'Ανεβαίνει από τον Γραμματέα στην Πύλη.' },
  { k: 'doc_charter', label: '📃 Χάρτης λειτουργίας (σύνδεσμος Drive)', placeholder: 'https://drive.google.com/…', help: 'Ανεβαίνει από τον Γραμματέα στην Πύλη.' },
  { k: 'ritual', label: 'Τυπικό', placeholder: 'π.χ. Emulation, Σκωτικό', datalist: rituals },
  { k: 'meeting_place', label: 'Τόπος συνεδριάσεων', full: true, placeholder: 'π.χ. Τεκτονικόν Μέγαρον, Ερεσού 38, Αθήνα' },
  { k: 'notes', label: 'Σημειώσεις', type: 'textarea', full: true },
];

// Λογότυπο / Θυρεός κάθε Στοάς: αρχείο εικόνας στα δεδομένα (files/lodges/…), πεδίο logo_file
const LOGO_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
export const lodgeLogoImg = (x, cls = 'lodge-logo') => (x && x.logo_file ? `<img class="${cls}" data-dfile="${esc(x.logo_file)}" alt="Λογότυπο Στοάς ${esc(x.number)}">` : '');
const logoCard = (x) => `<div class="card lodge-logo-card"><h2>🛡 Λογότυπο / Θυρεός Στοάς</h2>
${x.logo_file ? lodgeLogoImg(x, 'lodge-logo-big') : '<p class="muted">Δεν έχει ανέβει λογότυπο.</p>'}
<div class="toolbar"><label class="dz-file btn">🖼 ${x.logo_file ? 'Αλλαγή' : 'Ανέβασμα'} λογοτύπου (PNG, JPG, WEBP, SVG)<input type="file" id="logo-up" accept="image/png,image/jpeg,image/webp,image/svg+xml"></label>
${x.logo_file ? '<button type="button" class="btn danger" data-act="logoDel">Αφαίρεση λογοτύπου</button>' : ''}</div></div>`;
async function saveLogo(x, f) {
  const ext = LOGO_TYPES[f.type]; if (!ext) throw new Error('Επιλέξτε εικόνα PNG, JPG, WEBP ή SVG.');
  if (f.size > 4 * 1024 * 1024) throw new Error('Η εικόνα είναι πάνω από 4 MB.');
  const bytes = new Uint8Array(await f.arrayBuffer()), path = `lodges/logo-${lodgeNoKey(x.number)}-${Date.now()}.${ext}`;
  await db.save(`Στοά ${x.number} · ${x.name}: λογότυπο`, (tx) => { tx.putFile(path, bytes); tx.update('lodges', x.id, { logo_file: path, logo_name: f.name }); });
}

module({
  id: 'lodges',
  routes: crud({
    table: 'lodges', base: '/lodges', title: 'Συμβολικές Στοές', one: 'Στοά', fields,
    defaults: { status: 'Ενεργή', source: 'Χειροκίνητα' },
    name: (x) => `Στοά ${x.number} · ${x.name}`,
    sort: (xs) => sortBy(xs, sortKey, 'number'),
    filterHtml: (q) => `<select name="prov"><option value="">Όλες οι ΕπΜΣτ.</option>${provincialChoices().map((p) => `<option${p === q.prov ? ' selected' : ''}>${esc(p)}</option>`).join('')}<option value="-"${q.prov === '-' ? ' selected' : ''}>Χωρίς ορισμό</option></select>`,
    filter: (xs, q) => (q.prov === '-' ? xs.filter((x) => !x.provincial) : q.prov ? xs.filter((x) => x.provincial === q.prov) : xs),
    search: ['number', 'name', 'orient', 'provincial', 'email', 'master', 'secretary', 'secretary_email', 'ritual', 'meeting_place', 'kind', 'full_title'],
    intro: () => {
      const xs = db.all('lodges'), miss = xs.filter((x) => !lodgeEmail(x)).length, noprov = xs.filter((x) => !x.provincial).length;
      return miss || noprov ? `<p class="muted">Προς συμπλήρωση: ${miss} Στοές χωρίς email, ${noprov} χωρίς ορισμένη ΕπΜΣτ.</p>` : '';
    },
    columns: [
      { label: 'Αρ.', v: (x) => `<b>${esc(x.number)}</b>` },
      { label: 'Λογότυπο', v: (x) => lodgeLogoImg(x) || '<span class="muted">—</span>' },
      { label: 'Όνομα', v: (x) => esc(x.name) + (x.status && x.status !== 'Ενεργή' ? ` <span class="pill warn">${esc(x.status)}</span>` : '') + (x.founded_on ? `<br><small class="muted">Ίδρυση ${esc(x.founded_on.split('-').reverse().join('/'))}</small>` : '') },
      { label: 'Ανατολή', v: (x) => esc(x.orient) },
      { label: 'Είδος', v: (x) => esc(x.kind || '') },
      { label: 'Τυπικό', v: (x) => esc(x.ritual || '') },
      { label: 'ΕπΜΣτ.', v: (x) => esc(x.provincial || '—') },
      { label: 'Email', v: (x) => esc(lodgeEmail(x)) || '<span class="muted">—</span>' },
      { label: 'Σεβάσμιος', v: (x) => officerCell(lodgeOfficer(x, 'master')) },
      { label: 'Γραμματέας', v: (x) => officerCell(lodgeOfficer(x, 'secretary')) },
      { label: 'Έγγραφα · Εγκατάσταση', v: (x) => [x.doc_kanonismos ? `<a href="${esc(x.doc_kanonismos)}" target="_blank" rel="noopener">📜 Κανονισμός</a>` : '', x.doc_charter ? `<a href="${esc(x.doc_charter)}" target="_blank" rel="noopener">📃 Χάρτης</a>` : '', x.next_installation ? `🗓 ${esc(fmtDate(x.next_installation))}` : ''].filter(Boolean).join('<br>') || '<span class="muted">—</span>' },
      { label: 'Ενεργά μέλη', v: (x) => { const n = lodgeMemberCounts()[lodgeNoKey(x.number)] || 0; return `<a href="#/members?field=lodge&q=${encodeURIComponent(x.number)}">${n}</a>`; } },
    ],
    mountList: (el) => resolveFileImages(el),
    extra: (x) => logoCard(x),
    mountForm(el, x) {
      for (const r of ['master', 'secretary']) {
        attachPicker(el.querySelector(`[name=${r}_pick]`), memberItems, (m) => {
          el.querySelector(`[name=${r}]`).value = fullName(m); el.querySelector(`[name=${r}_id]`).value = m.id;
          if (r === 'secretary' && m.email && !el.querySelector('[name=secretary_email]').value) el.querySelector('[name=secretary_email]').value = m.email;
        });
      }
      if (!x) return;
      resolveFileImages(el);
      const up = el.querySelector('#logo-up');
      up.addEventListener('change', async () => {
        const f = up.files[0]; if (!f) return;
        try { await saveLogo(x, f); flash('Το λογότυπο αποθηκεύτηκε.'); go(`/lodges/edit/${x.id}`); } catch (e) { toast(e.message || String(e), 'error'); }
      });
      bind(el.querySelector('.lodge-logo-card'), { async logoDel() {
        if (!confirmDo('Αφαίρεση του λογοτύπου της Στοάς;')) return;
        await db.save(`Στοά ${x.number} · ${x.name}: αφαίρεση λογοτύπου`, (tx) => tx.update('lodges', x.id, { logo_file: '', logo_name: '' }));
        flash('Το λογότυπο αφαιρέθηκε.'); go(`/lodges/edit/${x.id}`);
      } });
    },
    validate(d, tx, id) {
      d.name = cleanLodgeName(d.name); d.number = lodgeNoKey(d.number);
      if (!LODGE_STATUSES.includes(d.status)) d.status = 'Ενεργή';
      if (tx.find('lodges', (x) => lodgeNoKey(x.number) === d.number && x.id !== id)) throw new Error(`Υπάρχει ήδη Στοά με αριθμό ${d.number}.`);
      delete d.master_pick; delete d.secretary_pick;
      const old = id ? tx.get('lodges', id) : null;
      // ο Γραμματέας από τη φόρμα αντικαθιστά τα πεδία επώνυμο/όνομα που έστειλε η Επαρχία
      if (old && String(old.secretary || '').trim() !== d.secretary) { d.secretary_last = ''; d.secretary_first = ''; }
      linkOfficer(d, 'master_id', 'master', d.number, old); linkOfficer(d, 'secretary_id', 'secretary', d.number, old);
      return d;
    },
    excel: {
      file: 'EMSTE_SYMBOLIKES_STOES.xlsx', sheet: 'ΣΥΜΒΟΛΙΚΕΣ ΣΤΟΕΣ', key: 'number',
      cols: [{ k: 'number', label: 'Αριθμός', aliases: ['Αρ.', 'Αρ', 'Number', 'No', 'ΝΟ', 'ΣΤΟΑ ΥΠ. ΑΡΙΘΜ.', 'ΥΠ. ΑΡΙΘΜ.', 'Αριθμός Στοάς'], w: 9 }, { k: 'name', label: 'Όνομα', aliases: ['Στοά', 'Name', 'Lodge'], w: 32 }, { k: 'orient', label: 'Ανατολή', aliases: ['Πόλη', 'Orient', 'City'], w: 16 },
        { k: 'provincial', label: 'Επαρχιακή Μεγάλη Στοά', aliases: ['ΕπΜΣτ.', 'ΕπΜΣτ', 'Provincial'], w: 34 }, { k: 'email', label: 'Email Στοάς', aliases: ['Email', 'Email address', 'E-mail', 'Επίσημο email'], w: 32 }, { k: 'master', label: 'Σεβάσμιος', aliases: ['Master'], w: 26 }, { k: 'master_mobile', label: 'Κινητό Σεβασμίου', aliases: ['Κιν', 'Κινητό'], w: 16 },
        { k: 'secretary', label: 'Γραμματέας', aliases: ['Secretary'], w: 26 }, { k: 'secretary_email', label: 'Email Γραμματέα', aliases: ['Secretary Email'], w: 32 }, { k: 'secretary_mobile', label: 'Κινητό Γραμματέα', aliases: ['Κινητό Γραμματέως'], w: 16 }, { k: 'status', label: 'Κατάσταση', aliases: ['Status'], w: 12 },
        { k: 'founded_on', label: 'Ημ. ίδρυσης', aliases: ['Ίδρυση', 'Ημερομηνία ίδρυσης', 'Founded'], w: 12 },
        { k: 'ritual', label: 'Τυπικό', aliases: ['Ritual'], w: 18 }, { k: 'meeting_place', label: 'Τόπος συνεδριάσεων', aliases: ['Τόπος', 'Venue'], w: 40 }, { k: 'notes', label: 'Σημειώσεις', aliases: ['Notes'], w: 30 },
        { k: 'kind', label: 'Είδος', aliases: ['ΕΙΔΟΣ'], w: 14 }, { k: 'full_title', label: 'Πλήρης τίτλος', aliases: ['Πληρης', 'Πλήρης'], w: 70 }],
      // Πίνακας «ΝΟ, ΣΤΟΑ, ΕΔΡΑ, ΕΙΔΟΣ, ΤΥΠΙΚΟ, Ονομα, Επώνυμο, Κιν»: Όνομα + Επώνυμο = Σεβάσμιος
      importOnly: [{ k: '_fn', label: 'Όνομα Σεβασμίου' }, { k: '_sn', label: 'Επώνυμο Σεβασμίου', aliases: ['Επώνυμο'] }],
      prepare(rows) {
        const K = (x) => fold(String(x || '')).replace(/[^\p{L}\p{N}]/gu, ''), h = rows[0].map(K);
        if (!h.includes(K('Επώνυμο'))) return rows;
        return [rows[0].map((x, i) => (h[i] === K('Ονομα') ? 'Όνομα Σεβασμίου' : h[i] === K('ΣΤΟΑ') ? 'Όνομα' : h[i] === K('ΕΔΡΑ') ? '' : x)), ...rows.slice(1)];
      },
      normalize(d, tx) {
        d.number = lodgeNoKey(d.number);
        // Αριθμός που δεν υπάρχει στον κατάλογο (π.χ. «0» για τη ΦΟΙΝΙΞ «Φ»): ταύτιση με το όνομα της Στοάς
        const all = tx ? tx.all('lodges') : db.all('lodges');
        if (d.name && !all.some((x) => lodgeNoKey(x.number) === d.number)) {
          const nm = fold(cleanLodgeName(d.name));
          let byName = all.filter((x) => fold(x.name) === nm);
          if (!byName.length) byName = all.filter((x) => fold(x.name).startsWith(nm + ' ')); // «ΦΟΙΝΙΞ» → «ΦΟΙΝΙΞ ΚΕΡΚΥΡΑΣ»
          if (byName.length === 1) d.number = lodgeNoKey(byName[0].number);
        }
        const fn = String(d._fn || '').trim(), sn = String(d._sn || '').trim();
        delete d._fn; delete d._sn;
        if (fn || sn) d.master = `${fn} ${sn}`.trim();
        if (d.kind) d.kind = LODGE_KINDS.find((k) => fold(k) === fold(cleanGreek(d.kind))) || '';
        if (d.name && tx && tx.find('lodges', (x) => lodgeNoKey(x.number) === d.number)) delete d.name; // τα ονόματα έρχονται από τον επίσημο κατάλογο
        if (d.name) d.name = cleanLodgeName(d.name);
        if (d.provincial) d.provincial = provincialChoices().find((p) => fold(p) === fold(d.provincial)) || d.provincial;
        if (d.status && !LODGE_STATUSES.includes(d.status)) d.status = 'Ενεργή';
        const ex = all.find((x) => lodgeNoKey(x.number) === d.number);
        if (ex) d.number = ex.number;
        return d;
      },
      canAdd: (d) => !!d.name,
    },
  }),
});
