// Κοινή σειρά για την Αρχική και την Πύλη. Τα tiles είναι τα id των ενοτήτων.
// Τα links δίνουν άμεση πρόσβαση χωρίς άνοιγμα του πλακιδίου.
import { esc } from './util.js';

export const topics = [
  {
    id: 'sgy', title: 'ΣΓΥ · Συμβούλιο Γενικών Υποθέσεων',
    tiles: ['sgy', 'sgy-report-tile'],
    links: [
      ['Αναζήτηση μελών', '#/sgy/directory'], ['Μέλη και επικοινωνία', '#/sgy'],
      ['Μητρώο ΣΓΥ', '#/members/sgy'], ['Παρουσιολόγιο', '#/sgy/attendance'],
      ['Επιστολές ΣΓΥ', '#/letters?category=ΣΓΥ'], ['Πρότυπα ΣΓΥ', '#/templates?category=ΣΓΥ'],
    ],
  },
  {
    id: 'members', title: 'Μέλη και Επετηρίδα',
    tiles: ['members', 'epeteirida-table', 'grand-stewards-site-tile'],
    links: [
      ['Μητρώο Μελών', '#/members'], ['Κάρτα μέλους', '#/members/card'], ['Διπλώματα', '#/members/diplomas'],
      ['Επετηρίδα', '#/epeteirida/pinakas'], ['Ιστορικό αξιωμάτων', '#/epeteirida'], ['Μεγάλοι Επιμελητές', '#/members/stewards'],
    ],
  },
  {
    id: 'letters', title: 'Επιστολές και πρωτόκολλο', tiles: ['letters'],
    links: [
      ['Νέα επιστολή', '#/letters/new'], ['Αρχείο επιστολών', '#/letters'], ['Καταχώριση PDF', '#/letter-import'],
      ['Έγκριση κανονισμού', '#/letters/new?template=kanonismos'], ['Πρότυπα', '#/templates'], ['Βιβλίο πρωτοκόλλου', '#/database/protocol'],
    ],
  },
  {
    id: 'decrees', title: 'Διατάγματα και διορισμοί',
    tiles: ['decrees', 'epeteirida-diatagmata', 'decree-dress', 'dress-code-tile'],
    links: [
      ['Νέο διάταγμα', '#/decrees/new'], ['Αρχείο διαταγμάτων', '#/decrees'],
      ['Προθέσεις διορισμών', '#/intents'], ['Επετηρίδα και Διατάγματα', '#/epeteirida-diatagmata'],
    ],
  },
  {
    id: 'lodges', title: 'Στοές και επισκέψεις', tiles: ['directory', 'visits', 'declarations'],
    links: [
      ['Κατάλογος Στοών', '#/directory'], ['Στοές και Επαρχίες', '#/members/lodges'], ['Γραμματείς Στοών', '#/lodge-secretaries'],
      ['Πύλη Γραμματέων', '#/lodge-portal'], ['Πρόγραμμα εγκαταστάσεων', '#/visits'], ['Δηλώσεις διάθεσης', '#/declarations'],
    ],
  },
  {
    id: 'events', title: 'Συνελεύσεις και πρόγραμμα ΜΔ', tiles: ['corfu-remind', 'gm-dates-tile', 'projects'],
    links: [['Συνέλευση Κέρκυρας', '#/corfu'], ['Φιλοξενία', '#/corfu-hosted'], ['Πρότζεκτ ΜΔ', '#/projects']],
  },
  {
    id: 'office', title: 'Επικοινωνία και διοίκηση', tiles: ['namedays', 'treasury', 'database', 'portal'],
    links: [
      ['Εορτολόγιο', '#/namedays'], ['Επαφές', '#/contacts'], ['Ταμείο', '#/treasury'],
      ['Βάση δεδομένων', '#/database'], ['Ρυθμίσεις', '#/settings'],
    ],
  },
  {
    id: 'library', title: 'Σύνταγμα, βιβλιοθήκη και ιστορία',
    tiles: ['constitution-tile', 'nglg-library-tile', 'nglg-history-tile', 'masonic-history-tile', 'banners-tile'], links: [],
  },
  {
    id: 'bodies', title: 'Άλλα Σώματα και Γραφεία',
    tiles: ['royal-arch-tile', 'st-patrick-tile', 'pilgrim-tile', 'amity-planet-tile'], links: [],
  },
];

const style = new URL('../css/topics.css', import.meta.url);
style.search = new URL(import.meta.url).search;

export function topicsHtml(lead, renderCards, portal = false) {
  const sections = topics.map(t => {
    const cards = renderCards(t);
    const links = t.links.map(([label, href]) => {
      const title = portal && href === '#/sgy/directory' ? 'ΣΓΥ · Αναζήτηση μελών' : label;
      return `<a class="topic-link${portal ? ' portal-card' : ''}" href="${esc(href)}">${esc(title)}</a>`;
    }).join('');
    if (!cards && !links) return '';
    return `<section class="topic" data-topic="${t.id}" aria-labelledby="topic-${t.id}">
      <h2 id="topic-${t.id}" tabindex="-1">${esc(t.title)}</h2>
      ${cards ? `<div class="dash">${cards}</div>` : ''}
      ${links ? `<div class="topic-links">${links}</div>` : ''}
    </section>`;
  }).join('');
  return `<link rel="stylesheet" href="${esc(style.href)}"><div class="topics${portal ? ' topics-public' : ''}">
    <div class="topic-tools">${lead}<select aria-label="Μετάβαση σε ενότητα" data-topic-jump>
      <option value="">Ενότητες</option>
      ${topics.map(t => `<option value="${t.id}">${esc(t.title)}</option>`).join('')}
    </select></div>${sections}</div>`;
}

export function bindTopicJump(root) {
  const jump = root.querySelector('[data-topic-jump]');
  jump.addEventListener('change', () => {
    const heading = document.getElementById('topic-' + jump.value);
    if (!heading) return;
    heading.focus({ preventScroll: true });
    const offset = document.querySelector('header.top')?.getBoundingClientRect().height || 0;
    window.scrollBy(0, heading.getBoundingClientRect().top - offset - 12);
    jump.value = '';
  });
}
