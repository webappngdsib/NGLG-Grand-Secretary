// 🗄 Αρχείο Διαταγμάτων σε PDF: κάθε Διάταγμα που εκδίδεται από την εφαρμογή αποθηκεύεται αυτόματα και στο αρχείο
// (πίνακας «decree_archive», αρχείο files/decrees/archive/<έτος>/<αριθμός>-<έτος>.pdf στο αποθετήριο δεδομένων), τη στιγμή
// που το τελικό PDF του σώζεται στο Drive. Έτσι εμφανίζεται με «📄 PDF» στη σελίδα «Επετηρίδα και Διατάγματα» και μπαίνει
// στο βιβλίο. Μία εγγραφή ανά αριθμό / έτος: νέα αποθήκευση αντικαθιστά το αρχείο, δεν δημιουργεί δεύτερη εγγραφή.
import { db } from '../core/store.js';

const T = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
export const ARCHIVE_ISSUER = 'ΕΜΣτΕ';
export const archivePath = (no, year) => `decrees/archive/${year}/${String(no).padStart(3, '0')}-${year}.pdf`;
// «20626 - ΔΙΑΤΑΓΜΑ 532 2026 ΙΩΑΝΝΗΣ ΘΥΜΗΣ ΠΡΩΗΝ ΜΕΓΑΣ ΞΙΦΟΦΟΡΟΣ» → «ΙΩΑΝΝΗΣ ΘΥΜΗΣ ΠΡΩΗΝ ΜΕΓΑΣ ΞΙΦΟΦΟΡΟΣ»
export function archiveSubject(d, title = d.drive_title) {
  const t = T(String(title || '').replace(/^\s*(\d+\s*-\s*)?ΔΙΑΤΑΓΜΑ\s+\d+\s+\d{4}\s*/i, ''));
  return /[Α-ΩA-Z]{3}/.test(t) ? t : T(d.recipient_name ? `${d.matter || ''} — ${d.recipient_name}` : d.matter || d.subject);
}
// d: η εγγραφή του «decree_documents» · pdf: Blob ή bytes του τελικού PDF · title: το όνομα του αρχείου (χωρίς .pdf)
export async function archiveDecreePdf(d, pdf, title) {
  const no = num(d && d.decree_no), year = num(d && d.decree_year);
  if (!no || !year || !pdf) return null;
  const bytes = pdf instanceof Blob ? new Uint8Array(await pdf.arrayBuffer()) : pdf, path = archivePath(no, year), subject = archiveSubject(d, title);
  return db.save(`Αρχείο Διαταγμάτων: ${no}/${year}`, (tx) => {
    tx.putFile(path, bytes);
    const old = tx.find('decree_archive', (a) => num(a.decree_no) === no && num(a.decree_year) === year && (!a.issuer || a.issuer === ARCHIVE_ISSUER));
    const row = { decree_no: no, decree_year: year, decree_date: d.decree_date || (old && old.decree_date) || '', issuer: ARCHIVE_ISSUER, subject, summary: old && old.summary && old.summary !== old.subject ? old.summary : subject, file: path, source_name: `${title || d.drive_title || ''}.pdf`, note: (old && old.note) || '' };
    return old ? tx.update('decree_archive', old.id, row) : tx.insert('decree_archive', row);
  });
}
