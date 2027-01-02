// Πύλη — όλες οι εφαρμογές και ιστοσελίδες της Μεγάλης Γραμματείας και των άλλων Γραφείων σε μία σελίδα.
// Ανοίγει και χωρίς σύνδεση. Για νέα κάρτα: προσθέστε μία γραμμή στο CARDS.
import { module } from '../core/app.js';
import { topicsHtml, bindTopicJump } from '../core/topics.js';
import { db } from '../core/store.js';
import { esc } from '../core/util.js';

const CARDS = {
  sgy: [
    ['ΣΓΥ · Ροή Συνεδρίασης & Αναφορά Μεγάλου Γραμματέως', 'Ροή της Τακτικής Συνεδρίασης του ΣΓΥ με ψηφοφορίες, και η Αναφορά του Μεγάλου Γραμματέως (Συνοπτική Εποπτική Αναφορά + Τεύχος Ανάλυσης Δεδομένων) με PDF.', 'https://dskiad.github.io/SGY-report-NGLG-/', 'Αυτόνομη σελίδα'],
  ],
  decrees: [
    ['Ψηφιακό Έντυπο Διατάγματος', 'Διάταγμα σε περγαμηνή της Μεγάλης Στοάς — θυρεός, κείμενο, υπογραφή, σφραγίδα — με ζωντανή προεπισκόπηση και λήψη PNG ή PDF A4.', 'diatagma/', 'Εφαρμογή'],
    ['👔 Οδηγός Ενδυμασίας (Dress Code)', 'Τεκτονική περιβολή ανά βαθμό και αξίωμα (Συμβολική Στοά, Επαρχιακή και Μεγάλη Στοά, Πρώην) — με εκτύπωση / PDF. Από κάθε Διάταγμα με έναν Αδελφό ανοίγει απευθείας στο αξίωμά του.', 'https://webappngdsib.github.io/NGLG-DRESS-CODE/', 'Ιστοσελίδα'],
  ],
  lodges: [
    ['Δηλώσεις Διάθεσης Μ. Αξιωματικών', 'Εκπροσώπηση του Μεγάλου Διδασκάλου σε Εγκαταστάσεις: φόρμα δήλωσης για τους Μεγάλους Αξιωματικούς και πρόγραμμα επισκέψεων.', 'https://webappngdsib.github.io/NGLG-Grand-Secretary/declarations/', 'Δημόσια σελίδα'],
  ],
  events: [
    ['🏛 Μεγάλη Συνέλευση 19/12/2026 — Πρόγραμμα Φιλοξενίας', 'Επίσημο Πρόγραμμα Φιλοξενίας, Κέρκυρα 17–19 Δεκεμβρίου 2026 (Club ROKA), σε 5 γλώσσες: ΕΛ · EN · IT · ET · SQ.', 'grand-communication-2026/', 'Δημόσια σελίδα', true],
    ['Φόρμες εγγραφής', 'Το μητρώο των φορμών εγγραφής (π.χ. Εξαμηνιαία Μεγάλη Σύνοδος Κέρκυρα 2026, δείπνα) με συνδέσμους στις ζωντανές φόρμες.', 'https://github.com/dskiad/nglg-registration-forms', 'Μητρώο'],
  ],
  library: [
    ['📜 Σύνταγμα ΕΜΣτΕ', 'Ψηφιακό Ευρετήριο Συνταγμάτων — Γενικοί Νόμοι και Κανονισμοί, με αναζήτηση και PDF (αυτόνομη σελίδα, για αποστολή).', 'constitution/', 'Αυτόνομη σελίδα', true],
    ['🏛 Masonic History', 'Πίνακας της τεκτονικής καταγωγής της ΕΜΣτΕ, από το Λονδίνο (1717) έως την Αθήνα (1986), στα αγγλικά.', 'masonic-history/', 'Αυτόνομη σελίδα', true],
    ['Τεκτονικές Ομιλίες', 'Η ψηφιακή βιβλιοθήκη της Μεγάλης Στοάς — ομιλίες και εργασίες σε PDF, σε θεματικά ράφια.', 'https://library.nglgreece.org/', 'Βιβλιοθήκη'],
    ['Bear Bell Ritual', 'Το δίγλωσσο διαδραστικό τυπικό (Αγγλικά/Ελληνικά). Ανοίγει μόνο για όσους έχουν πρόσβαση.', 'https://github.com/dskiad/bear-bell-ritual', 'Περιορισμένη πρόσβαση'],
  ],
  bodies: [
    ['Μέγας Καγκελάριος · ΕΜΣτΕ', 'Το Γραφείο του Μεγάλου Καγκελαρίου.', 'chancellor/', 'Ιστοσελίδα'],
    ['Μέγας Γραμματέας · Athelstan', 'Masonic Order of Athelstan — Grand Secretary.', 'https://dskiad.github.io/ATHELSTAN-GRAND-SECRETARY/', 'Ιστοσελίδα'],
  ],
};

export function portalHtml() {
  const lead = '<a class="topic-start" href="#/">Ψηφιακή Μεγάλη Γραμματεία →</a>';
  return topicsHtml(lead, topic => (CARDS[topic.id] || []).map(([t, d, href, tag, newTab]) => {
    const ext = /^https?:/.test(href) || newTab;
    return `<a class="dtile portal-card" href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}><small class="pill">${esc(tag)}${ext ? ' ↗' : ''}</small><h3>${esc(t)}</h3><span class="muted">${esc(d)}</span></a>`;
  }).join(''), true);
}

module({
  id: 'portal',
  public: ['/portal'],
  routes: {
    '/portal': () => ({
      title: 'Πύλη', bare: !db.backend,
      html: `${db.backend ? '' : '<p><a href="#/connect">← Σύνδεση</a></p>'}<a href="#/" class="homebtn homefloat">⌂ Αρχική</a><h1>🏛 Πύλη Μεγάλης Γραμματείας</h1><p class="muted">${db.backend ? 'Εθνική Μεγάλη Στοά της Ελλάδος' : 'Για τις εσωτερικές λειτουργίες απαιτείται σύνδεση στη βάση της Γραμματείας.'}</p>${portalHtml()}`,
      mount: bindTopicJump,
    }),
  },
  tile: { order: 90, render: () => `<div class="dtile"><h3><a href="#/portal">🏛 Πύλη</a></h3><div class="muted">Έντυπο Διατάγματος, Τεκτονικές Ομιλίες, φόρμες εγγραφής, άλλα Γραφεία</div>
<div class="acts"><a class="btn primary" href="#/portal">Άνοιγμα</a><a class="btn" href="diatagma/">Έντυπο Διατάγματος</a></div></div>` },
});
