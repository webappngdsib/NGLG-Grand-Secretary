// Αρχική σελίδα (πλακίδια όλων των ενοτήτων), επιλογή Υπογράφοντος και το κεντρικό μενού της εφαρμογής.
// Το μενού ορίζεται μόνο εδώ, ώστε να φαίνεται και να αλλάζει σε ένα σημείο.
import { module, chipTile, tilesHtml, bannersHtml, ACTORS, actor, setActor, bind, go, flash } from '../core/app.js';
import { bindTopicJump } from '../core/topics.js';
import { esc } from '../core/util.js';
import { activeStewards, stewardsTileTable, STEWARDS_HREF } from './grand-stewards.js';
let galaExportCode = '';

// Στοιχείο μενού: [ετικέτα, href, εξωτερικό] · ['-'] διαχωριστικό · ['# Τίτλος ενότητας'] επικεφαλίδα ενότητας (στήλη)
const M = (title, order, items, cls) => ({ title, order, cls, items: items.map(([label, href, external]) => (label === '-' ? { sep: true } : label.startsWith('# ') ? { head: label.slice(2) } : { label, href, external: !!external })) });

module({
  id: 'home',
  // Μενού κατά τη λογική της δουλειάς: ΤΙ γράφω (Έγγραφα) → ΠΟΙΟΝ αφορά (Μέλη, Στοές) → ΤΙ τρέχει (Επισκέψεις, ΣΓΥ, Ταμείο) →
  // Επικοινωνία → Σύστημα. Κάθε κατηγορία με δικό της χρώμα· οι μεγάλες χωρίζονται σε ενότητες-στήλες. Κάθε σελίδα μία φορά.
  menu: [
    M('✉ Έγγραφα', 10, [
      ['# Επιστολές'], ['+ Νέα Επιστολή', '#/letters/new'], ['Αρχείο Επιστολών', '#/letters'], ['📎 Καταχώριση έτοιμης επιστολής (PDF)', '#/letter-import'], ['🏛 + Έγκριση Εσωτερικού Κανονισμού', '#/letters/new?template=kanonismos'],
      ['# Διατάγματα'], ['+ Νέο Διάταγμα', '#/decrees/new'], ['Αρχείο Διαταγμάτων', '#/decrees'], ['Ψηφιακό Έντυπο Διατάγματος', 'diatagma/'], ['📨 ΕΝΗΜΕΡΩΣΗ ΠΡΟΘΕΣΗΣ ΔΙΟΡΙΣΜΩΝ', '#/intents'], ['👔 Οδηγός Ενδυμασίας (Dress Code) ↗', 'https://webappngdsib.github.io/NGLG-DRESS-CODE/', true],
      ['# Έντυπα & Πρωτόκολλο'], ['🎓 + Δίπλωμα Διδασκάλου Τέκτονος (A3)', '#/members/diploma'], ['Πρότυπα (Επιστολές & Διατάγματα)', '#/templates'], ['📖 Βιβλίο Πρωτοκόλλου', '#/database/protocol']], 'letters'),
    M('👥 Μέλη', 20, [
      ['# Μητρώο'], ['Μητρώο Μελών', '#/members'], ['🪪 Κάρτα Μέλους', '#/members/card'], ['Μεγάλοι Επιμελητές', '#/members/stewards'],
      ['# Επετηρίδα'], ['📜 Επετηρίδα (πίνακας)', '#/epeteirida/pinakas'], ['Ιστορικό αξιωμάτων', '#/epeteirida'], ['📚 ΕΠΕΤΗΡΙΔΑ ΚΑΙ ΔΙΑΤΑΓΜΑΤΑ', '#/epeteirida-diatagmata'],
      ['# Διπλώματα Διδασκάλου'], ['🎓 Διπλώματα Διδασκάλου', '#/members/diplomas'], ['📖 Πρωτόκολλο Διπλωμάτων', '#/members/diplomas?tab=protocol'], ['🏛 Διπλώματα ανά Στοά', '#/members/diplomas?tab=lodges'], ['⬆ Φόρτωση Διπλωμάτων (Excel)', '#/members/diplomas?tab=import']], 'members'),
    M('🏛 Στοές', 22, [
      ['# Στοές & Επαρχίες'], ['📇 Αρχείο Στοών & Επαρχιών', '#/members/lodges'], ['Συμβολικές Στοές', '#/lodges'], ['Επαρχιακές Μεγάλες Στοές', '#/provinces'], ['📇 Κατάλογος επικοινωνίας', '#/directory'], ['🏛 Στοές με < 12 κύρια μέλη', '#/members/small-lodges'],
      ['# Γραμματείς Στοών'], ['🔐 Πύλη Γραμματέων (Μητρώα Στοών)', '#/lodge-portal'], ['🗂 Γραμματείς Στοών (Επαρχίες)', '#/lodge-secretaries'], ['👑 Σεβάσμιοι & Γραμματείς Στοών', '#/lodge-officers'], ['🛡 ΕΛΕΓΧΟΣ ΑΛΛΑΓΩΝ (Αναγγελίες)', '#/registry-audit'], ['⚙ Apps Script Πύλης (κώδικας Code.gs · info@) ↗', 'https://script.google.com/home?authuser=info@nglgreece.gr', true]], 'lodges'),
    M('📅 Επισκέψεις ΜΔ', 30, [
      ['# Ροή εργασίας'], ['① Πρόγραμμα Εγκαταστάσεων', '#/visits'], ['② Δηλώσεις Διάθεσης Μ. Αξιωματικών', '#/declarations'], ['③ Αποφάσεις Μ.Δ.', '#/visits/decisions'], ['④ Ενημέρωση Επαρχίας', '#/visits/publish'], ['⑤ Αναφορά επισκέψεων', '#/visits/report'],
      ['# Καταχώριση'], ['+ Νέα επίσκεψη', '#/visits/new'], ['Εκπρόσωποι ΜΔ', '#/reps'], ['Στοές χωρίς ημερομηνία Εγκατάστασης', '#/visits/missing']], 'visits'),
    M('🏛 ΣΓΥ', 34, [
      ['# Μέλη ΣΓΥ'], ['Αναζήτηση μελών ΣΓΥ', '#/sgy/directory'], ['Μέλη και επικοινωνία', '#/sgy'], ['Μητρώο Μελών ΣΓΥ', '#/members/sgy'],
      ['# Συνεδριάσεις'], ['📋 Παρουσιολόγιο ΣΓΥ', '#/sgy/attendance'], ['📑 Ροή Συνεδρίασης & Αναφορά ΜΓραμ ↗', 'https://dskiad.github.io/SGY-report-NGLG-/', true],
      ['# Επιστολές ΣΓΥ'], ['✉ Νέα Επιστολή προς ΣΓΥ', '#/letters/new?category=ΣΓΥ&to_name=' + encodeURIComponent('Προς τα Μέλη του Συμβουλίου Γενικών Υποθέσεων')], ['Επιστολές ΣΓΥ', '#/letters?category=ΣΓΥ'], ['Πρότυπα ΣΓΥ', '#/templates?category=ΣΓΥ']], 'sgy'),
    M('💶 Ταμείο', 36, [['📊 Σύνοψη εισφορών', '#/treasury'], ['🏛 Ανά Στοά', '#/treasury/lodges'], ['👤 Ανά μέλος', '#/treasury/members'], ['🗺 Ανά Επαρχία', '#/treasury/provinces'], ['-'], ['⚙ Ποσά & ειδικές Στοές', '#/treasury/settings']], 'treasury'),
    M('🎉 Επικοινωνία', 40, [['🎉 Εορτολόγιο & ευχές', '#/namedays'], ['📣 Ενημέρωση Μεγάλων Αξιωματικών', '#/notify-officers'], ['🚌 Κέρκυρα — Υπενθύμιση ΜΑΞ', '#/corfu'], ['🏨 Κέρκυρα — Φιλοξενία ΕΜΣτΕ (email)', '#/corfu-hosted'], ['👥 Επαφές & Ομάδες (Google)', '#/contacts'], ['Πρότζεκτ ΜΔ', '#/projects']], 'contact'),
    M('⚙ Σύστημα', 50, [
      ['# Ρυθμίσεις'], ['Ρυθμίσεις', '#/settings'], ['✍ Ποιος υπογράφει', '#/identity'], ['🗄 Βάση Δεδομένων', '#/database'], ['💾 Αντίγραφο & μεταφορά δεδομένων', '#/database/backup'], ['🩺 Έλεγχος εφαρμογής', '#/system'],
      ['# Δημόσιες σελίδες'], ['Πρόγραμμα επισκέψεων ΜΔ ↗', 'programme/', true], ['Μεγάλη Συνέλευση 19/12 — Πρόγραμμα Φιλοξενίας ↗', 'grand-communication-2026/', true], ['Δηλώσεις Διάθεσης ↗', 'declarations/', true], ['Πύλη Γραμματέων Στοών ↗', 'lodge/', true], ['Γραμματείς Στοών — Επαρχίες ↗', 'secretaries/', true], ['⚖ Καγκελαρία — Πατέντες & Αναγνώριση', 'chancellor/'], ['🏛 Πύλη (όλες οι εφαρμογές)', '#/portal']], 'system'),
    // γρήγορες ενέργειες (πάντα ορατές)
    { title: '📋 Αναφορά ΜΔ', order: 60, href: '#/visits/gm-programme', cls: 'navbtn' },
    { title: '🔒 Ενημέρωση ΜΔ', order: 61, href: '#/declarations?view=report', cls: 'navbtn' },
  ],
  routes: {
    '/': () => ({
      title: 'Αρχική',
      html: `<div class="hero home-hero"><div><h1>Μεγάλη Γραμματεία</h1><p>Επιλέξτε ενότητα ή ανοίξτε μια συχνή εργασία.</p></div>
<div class="toolbar"><a class="btn primary" href="#/letters/new">+ Νέα Επιστολή</a><details class="archdrop"><summary class="btn">Αρχεία <span class="caret">▾</span></summary><div class="archdrop-menu"><a href="#/decrees">ΔΙΑΤΑΓΜΑΤΑ</a><a href="#/letters">ΕΠΙΣΤΟΛΕΣ</a></div></details><a class="btn" href="#/decrees/new">+ Νέο Διάταγμα</a><a class="btn" href="#/members/diploma">🎓 + Δίπλωμα Διδασκάλου Τέκτονος</a></div></div>${bannersHtml()}${tilesHtml()}`,
      mount(el) {
        bindTopicJump(el);
        const input = el.querySelector('#gala-export-code');
        input.value = galaExportCode;
        input.addEventListener('input', () => { galaExportCode = input.value; });
      },
    }),
    '/identity': () => ({
      title: 'Υπογράφων',
      html: `<h1>Ποιος υπογράφει;</h1><p class="muted">Ισχύει για τις νέες Επιστολές και τα Διατάγματα από αυτή τη συσκευή.</p>
<div class="identity-grid">${Object.entries(ACTORS).map(([k, v]) => `<div class="card identity-card"><h2>${esc(v)}</h2><p class="muted">${k === 'nikolaos' ? 'Αν. Μέγας Γραμματεύς' : 'Μέγας Γραμματεύς'}</p>
<button class="btn${actor() === k ? ' primary' : ''}" data-act="pick" data-k="${k}">${actor() === k ? '✓ Επιλεγμένος' : 'Επιλογή'}</button></div>`).join('')}</div>`,
      mount(el) { bind(el, { pick: (d) => { setActor(d.k); flash(`Υπογράφων: ${ACTORS[d.k]}`); go('/'); } }); },
    }),
  },
});

// Εξωτερικές σελίδες σε νέα καρτέλα. Η θέση τους στην Αρχική ορίζεται στο core/topics.js.
export const EXTERNAL_TILES = [
  ['royal-arch', '👑 ROYAL ARCH', 'Royal Arch — τελευταίες ενημερώσεις', 'https://webappngdsib.github.io/RA/#latest-updates'],
  ['gm-dates', '📅 GM DATES', 'Ημερολόγιο Μεγάλου Διδασκάλου 2027', 'https://webappngdsib.github.io/Grand-Chancellor/calendar-2027.html'],
  ['st-patrick', '☘ SAINT PATRICK', 'Saint Patrick', 'https://webappngdsib.github.io/St-Patrick/'],
  ['pilgrim', '🛡 PILGRIM PRECEPTORS', 'Masonic Order of Pilgrim Preceptors', 'https://webappngdsib.github.io/Masonic-Order-of-Pilgrim-Preceptors/'],
  ['dress-code', '👔 DRESS CODE', 'Οδηγός Ενδυμασίας (Dress Code)', 'https://webappngdsib.github.io/NGLG-DRESS-CODE/'],
  ['nglg-history', '📜 HISTORY OF NGLG', 'Origin and Regularity of the NGLG', 'https://webappngdsib.github.io/ORIGIN-AND-REGULARITY-NGLG-CHANCELLOR/'],
  ['masonic-history', '🏛 MASONIC HISTORY', 'Τεκτονική καταγωγή της ΕΜΣτΕ — από το Λονδίνο (1717) στην Αθήνα (1986)', 'masonic-history/'],
  ['banners', '🚩 COLLECTION BANNERS', 'Beyond the Craft — συλλογή λαβάρων', 'https://webappngdsib.github.io/BEYOND-THE-CRAFT-BANNERS/'],
  ['amity-planet', '🌍 AMITY PLANET', 'NGLG Amity Planet', 'https://nglg-amity-planet.pages.dev/'],
  ['nglg-library', '📚 NGLG LIBRARY', 'Βιβλιοθήκη της ΕΜΣτΕ', 'https://library.nglgreece.org/'],
];
EXTERNAL_TILES.forEach(([key, title, sub, url], i) => module({
  id: `${key}-tile`,
  tile: { order: 97 + i, render: () => `<div class="dtile" data-tile="${key}"><h3><a href="${url}" target="_blank" rel="noopener">${esc(title)}</a></h3><div class="muted">${esc(sub)}</div>
<div class="acts"><a class="btn primary" href="${url}" target="_blank" rel="noopener">Άνοιγμα ↗</a></div></div>` },
}));
// GRAND STEWARDS: ο πίνακας των εν ενεργεία Μεγάλων Επιμελητών (όνομα, κινητό, email, τάξις, Στοά, Σεβάσμιος από)
const GS_SITE = 'https://webappngdsib.github.io/';
module({
  id: 'grand-stewards-site-tile',
  tile: { order: 97 + EXTERNAL_TILES.length, render: () => `<div class="dtile" data-tile="grand-stewards-site"><h3><a href="${STEWARDS_HREF}">🎖 GRAND STEWARDS</a></h3><div class="big">${activeStewards().length}</div><div class="muted">Εν ενεργεία Μεγάλοι Επιμελητές</div>
${stewardsTileTable()}
<div class="acts"><a class="btn primary" href="${STEWARDS_HREF}">📋 Πλήρης πίνακας · αλλαγές · Excel</a><a class="btn gs-site" href="${GS_SITE}" target="_blank" rel="noopener">Σελίδα Grand Stewards ↗</a></div></div>` },
});
// Πλακίδιο «TOP SECRET» — ΠΡΩΤΟ στην Αρχική, ολόκληρο κόκκινο με χρυσά γράμματα· ανοίγει την ενημέρωση (briefing) του Royal Arch σε νέα καρτέλα.
// Δεν παίρνει αριθμό (έχει ★), ώστε τα υπόλοιπα πλακίδια να κρατούν την αρίθμησή τους 1–28.
const TOP_SECRET_URL = 'https://webappngdsib.github.io/RA/briefing/';
module({
  id: 'top-secret-tile',
  tile: { order: -100, render: () => `<div class="dtile topsecret" data-tile="top-secret"><h3><a href="${TOP_SECRET_URL}" target="_blank" rel="noopener">TOP SECRET</a></h3><div class="muted">Ενημέρωση (briefing)</div>
<div class="acts"><a class="btn primary" href="${TOP_SECRET_URL}" target="_blank" rel="noopener">Άνοιγμα ↗</a></div></div>` },
});
// Σύνταγμα (Βοηθός Συντάγματος): πλακίδιο στην Αρχική που ανοίγει μόνο την αυτόνομη σελίδα constitution/ σε νέα καρτέλα
module({
  id: 'constitution-tile',
  tile: { order: 32, render: () => `<div class="dtile"><h3><a href="constitution/" target="_blank" rel="noopener">📜 Σύνταγμα</a></h3><div class="muted">Βοηθός Συντάγματος — Γενικοί Νόμοι και Κανονισμοί (αυτόνομη σελίδα, για αποστολή)</div>
<div class="acts"><a class="btn primary" href="constitution/" target="_blank" rel="noopener">Άνοιγμα ↗</a></div></div>` },
});

// ΣΓΥ · Ροή Συνεδρίασης & Αναφορά Μεγάλου Γραμματέως: αυτόνομη σελίδα (αποθετήριο dskiad/SGY-report-NGLG-) — μόνο σύνδεσμοι, σε νέα καρτέλα.
// Το πλακίδιο διαβάζει το latest.json εκείνου του αποθετηρίου (τρέχουσα Συνεδρίαση, PDF), ώστε να ενημερώνεται αυτόματα·
// χωρίς δίκτυο μένουν οι προεπιλογές παρακάτω.
const SGY_REPORT = 'https://dskiad.github.io/SGY-report-NGLG-/';
const SGY_LATEST = SGY_REPORT + 'latest.json';
const SGY_DEFAULT = {
  title: 'Τακτική Συνεδρίαση 02/11/2026',
  summary: 'ροή θεμάτων, ψηφοφορίες, Αναφορά ΜΓραμ (Συνοπτική Εποπτική Αναφορά + Τεύχος Ανάλυσης Δεδομένων)',
  page: SGY_REPORT,
  live: 'https://claude.ai/artifact/TokGbLGVAzWv6V5Nz1TFSb',
  report_pdf: SGY_REPORT + 'Anafora_MGram_SGY_301026_v20.pdf',
  session_pdf: SGY_REPORT + 'SGY_Synedriasi_021126_v20.pdf',
  archive: 'https://github.com/dskiad/SGY-report-NGLG-/tree/main/archive',
};
let sgyLatest = null, sgyFetched = 0;
const safeUrl = (u, d) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : d);
const ext = (href, label, cls = 'btn', title = '') => `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener"${title ? ` title="${esc(title)}"` : ''}>${esc(label)} ↗</a>`;
export function galaCategoryHtml() {
  return `<details class="gl-section gala-category"><summary>ΔΗΛΩΣΗ GALA</summary>
<div class="acts">${ext('https://nglg-gala-registrations.dskiad.workers.dev/export', 'Εξαγωγή δηλώσεων', 'btn primary')}</div>
<label class="gala-export-code">Κωδικός εξαγωγής
<input id="gala-export-code" type="text" placeholder="Επικολλήστε τον κωδικό σας" autocomplete="off" spellcheck="false" autocapitalize="off"></label>
<div class="acts">${ext('https://webappngdsib.github.io/NGLG-GALA-REGISTRATIONS/', 'Φόρμα συμμετοχής')}</div>
<div class="acts">${ext('https://nglg-gala-registrations.dskiad.workers.dev/admin', '✎ Διορθώσεις δηλώσεων (admin)')}</div></details>`;
}

function sgyTileHtml() {
  const L = sgyLatest || {}, D = SGY_DEFAULT, u = (k) => safeUrl(L[k], D[k]);
  const title = typeof L.title === 'string' ? L.title : D.title, summary = typeof L.summary === 'string' ? L.summary : D.summary;
  return `<div class="dtile gold" data-tile="sgy-report"><h3><a href="${esc(u('page'))}" target="_blank" rel="noopener">📑 ΣΓΥ · Ροή Συνεδρίασης &amp; Αναφορά Μεγάλου Γραμματέως</a></h3>
<div class="muted">${esc(title)} · ${esc(summary)}</div>
<div class="acts">${ext(u('page'), 'Άνοιγμα Ροής ΣΓΥ', 'btn primary goldflash', 'Η σελίδα όπου συμπληρώνετε τη Συνεδρίαση και την Αναφορά')}${u('live') !== u('page') ? ext(u('live'), 'Ζωντανή σελίδα', 'btn', 'Κοινές καταχωρίσεις και στατιστικά Gmail/Drive (λογαριασμός claude.ai του Μεγάλου Γραμματέως)') : ''}${ext(u('report_pdf'), 'PDF Αναφοράς', 'btn', 'Αναφορά Μεγάλου Γραμματέως')}${ext(u('session_pdf'), 'PDF Συνεδρίασης', 'btn', 'Πλήρης Συνεδρίαση')}${ext(u('archive'), 'Αρχείο GitHub', 'btn', 'Αρχείο συνεδριάσεων ΣΓΥ στο GitHub')}</div></div>`;
}
function sgyRefresh() {
  if (Date.now() - sgyFetched < 60000) return;  // το πολύ μία ανάγνωση το λεπτό
  sgyFetched = Date.now();
  fetch(SGY_LATEST, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
    if (!j || typeof j !== 'object') return;
    sgyLatest = j;
    const el = document.querySelector('[data-tile="sgy-report"]');
    if (el) {
      const open = el.open;
      el.outerHTML = chipTile(sgyTileHtml());
      if (open) document.querySelector('[data-tile="sgy-report"]').open = true;
    }
  }).catch(() => {});
}
module({
  id: 'sgy-report-tile',
  tile: { order: 16, render: () => { setTimeout(sgyRefresh, 0); return sgyTileHtml(); } },
});

// «⚙ Περισσότερες επιλογές» (κινητό / tablet / Fold): σε στενή οθόνη κάθε σελίδα δείχνει πρώτα τα βασικά πεδία και κουμπιά·
// τα δευτερεύοντα (class="opt2") ανοίγουν με το κουμπί .more-toggle. Σε μεγάλη οθόνη φαίνονται όλα.
const moreLabel = (b, on) => { b.textContent = on ? '▲ Λιγότερες επιλογές' : '⚙ Περισσότερες επιλογές'; b.setAttribute('aria-expanded', on ? 'true' : 'false'); };
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.more-toggle'); if (!b) return;
  e.preventDefault();
  const on = document.body.classList.toggle('show-opts');
  document.querySelectorAll('.more-toggle').forEach((x) => moreLabel(x, on));
});
window.addEventListener('hashchange', () => { document.body.classList.remove('show-opts'); });
