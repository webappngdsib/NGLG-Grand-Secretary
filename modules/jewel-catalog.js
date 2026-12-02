// Κατάλογος κοσμημάτων: αρχείο εικόνας (img/jewels) ↔ αγγλικό όνομα αρχείου στον φάκελο Drive ↔ ελληνικά αξιώματα/τίτλοι.
// Πηγή: φάκελος Drive «κοσμήματα» (όνομα αρχείου στα αγγλικά, π.χ. Grand Secretary → Μέγας Γραμματεύς).
// Το ίδιο κόσμημα ισχύει για το εν ενεργεία αξίωμα και για τον τίτλο «Πρώην …» (π.χ. Πρώην Μέγας Ξιφοφόρος → Grand Sword Bearer).
// Αντίγραφο σε μορφή πίνακα: img/jewels/kosmimata.csv
export const JEWEL_CATEGORIES = {"grand": "Μεγάλη Στοά", "chain": "Περιδέραιο", "addon": "Πρόσθετο", "past": "Πρώην", "provincial": "Επαρχία / Περιφέρεια", "lodge": "Στοά", "honour": "Τάξις / Μετάλλιο"};
export const JEWEL_CATALOG = [
  {"file": "img/jewels/grand-master.png", "drive": "The Grand Master", "category": "grand", "offices": ["Μέγας Διδάσκαλος"], "note": ""},
  {"file": "img/jewels/grand-master-chain.png", "drive": "Grand Master Chain", "category": "chain", "offices": ["Περιδέραιο Μεγάλου Διδασκάλου"], "note": "Περιδέραιο (όχι κόσμημα Διατάγματος)"},
  {"file": "img/jewels/deputy-grand-master.png", "drive": "Deputy Grand Master", "category": "grand", "offices": ["Αναπληρωτής Μέγας Διδάσκαλος"], "note": "«Deputy» = Αναπληρωτής (βλ. ράβδο «ΑΝΑΠΛΗΡΩΤΗΣ»)"},
  {"file": "img/jewels/deputy-grand-master-chain.png", "drive": "debutyGM (Deputy Grand Master chain)", "category": "chain", "offices": ["Περιδέραιο Αναπληρωτού Μεγάλου Διδασκάλου"], "note": "Περιδέραιο"},
  {"file": "img/jewels/assistant-grand-master.png", "drive": "Assistant Grand Master", "category": "grand", "offices": ["Βοηθός Μέγας Διδάσκαλος"], "note": ""},
  {"file": "img/jewels/deputy-bar.png", "drive": "Deputy", "category": "addon", "offices": ["Ράβδος «ΑΝΑΠΛΗΡΩΤΗΣ»"], "note": "Πρόσθετο στο κόσμημα των Αναπληρωτών (π.χ. Αναπληρωτής Μέγας Γραμματεύς)"},
  {"file": "img/jewels/assistant-ring.png", "drive": "Assistant", "category": "addon", "offices": ["Στεφάνι «ΒΟΗΘΟΣ»"], "note": "Πρόσθετο στο κόσμημα των Βοηθών (π.χ. Βοηθός Μέγας Γραμματεύς)"},
  {"file": "img/jewels/senior-grand-warden.png", "drive": "Senior Grand Warden", "category": "grand", "offices": ["Πρώτος Μέγας Επόπτης"], "note": ""},
  {"file": "img/jewels/junior-grand-warden.png", "drive": "Junior Grand Warden", "category": "grand", "offices": ["Δεύτερος Μέγας Επόπτης"], "note": ""},
  {"file": "img/jewels/grand-chaplain.png", "drive": "Grand Chaplain", "category": "grand", "offices": ["Μέγας Ευχέτης"], "note": ""},
  {"file": "img/jewels/president-board-general-purposes.png", "drive": "President of the Board of General Purposes", "category": "grand", "offices": ["Πρόεδρος του Συμβουλίου Γενικών Υποθέσεων"], "note": ""},
  {"file": "img/jewels/grand-registrar.png", "drive": "Grand Registrar", "category": "grand", "offices": ["Μέγας Νομοφύλαξ"], "note": ""},
  {"file": "img/jewels/grand-secretary.png", "drive": "Grand Secretary", "category": "grand", "offices": ["Μέγας Γραμματεύς", "Αναπληρωτής Μέγας Γραμματεύς", "Βοηθός Μέγας Γραμματεύς"], "note": "Αναπληρωτής / Βοηθός: με τη ράβδο «ΑΝΑΠΛΗΡΩΤΗΣ» / το στεφάνι «ΒΟΗΘΟΣ»"},
  {"file": "img/jewels/grand-chancellor.png", "drive": "Grand Chancellor", "category": "grand", "offices": ["Μέγας Καγκελάριος", "Αναπληρωτής Μέγας Καγκελάριος", "Βοηθός Μέγας Καγκελάριος"], "note": "Αναπληρωτής / Βοηθός: με τη ράβδο «ΑΝΑΠΛΗΡΩΤΗΣ» / το στεφάνι «ΒΟΗΘΟΣ»"},
  {"file": "img/jewels/grand-orator.png", "drive": "Grand Orator (REVISION)", "category": "grand", "offices": [], "note": "Χωρίς αντίστοιχο αξίωμα στο Σύνταγμα — δεν χρησιμοποιείται (δεν είναι ο Μέγας Γραμματεύς Εκπαιδεύσεως)"},
  {"file": "img/jewels/grand-director-of-ceremonies.png", "drive": "Grand Director of Ceremonies", "category": "grand", "offices": ["Μέγας Τελετάρχης", "Αναπληρωτής Μέγας Τελετάρχης"], "note": "Αναπληρωτής: με τη ράβδο «ΑΝΑΠΛΗΡΩΤΗΣ»"},
  {"file": "img/jewels/grand-superintendent-of-works.png", "drive": "Grand Superintendent of Works", "category": "grand", "offices": ["Μέγας Επίτροπος των Έργων"], "note": ""},
  {"file": "img/jewels/grand-treasurer.png", "drive": "Grand Treasurer", "category": "grand", "offices": ["Μέγας Θησαυροφύλαξ"], "note": ""},
  {"file": "img/jewels/president-board-grand-charity.png", "drive": "President of the Board of Grand Charity", "category": "grand", "offices": ["Πρόεδρος του Μεγάλου Αγαθοεργού Σώματος"], "note": ""},
  {"file": "img/jewels/grand-inspector.png", "drive": "Grand Inspector", "category": "grand", "offices": ["Μέγας Επιθεωρητής Περιοχής"], "note": ""},
  {"file": "img/jewels/grand-organist.png", "drive": "Grand Organist", "category": "grand", "offices": ["Μέγας Οργανιστής"], "note": ""},
  {"file": "img/jewels/diakonos-peristeri.png", "drive": "Deacon (περιστέρι)", "category": "grand", "offices": ["Πρώτος Μέγας Διάκονος", "Δεύτερος Μέγας Διάκονος"], "note": "Για τον Μέγα Διάκονο κρατάμε το περιστέρι"},
  {"file": "img/jewels/grand-deacon.png", "drive": "Grand Deacon", "category": "grand", "offices": [], "note": "Δεν χρησιμοποιείται — για τον Μέγα Διάκονο μένει το περιστέρι"},
  {"file": "img/jewels/grand-librarian-curator.png", "drive": "Grand Librarian / Grand Curator", "category": "grand", "offices": ["Μέγας Έφορος Βιβλιοθήκης και Μουσείου"], "note": ""},
  {"file": "img/jewels/grand-superintendent-of-regalia.png", "drive": "Grand Superintendent of Regalia (REVISION)", "category": "grand", "offices": ["Μέγας Έφορος επί των Διασήμων"], "note": ""},
  {"file": "img/jewels/grand-pursuivant.png", "drive": "Grand Pursuivant", "category": "grand", "offices": ["Μέγας Προσαγωγεύς"], "note": ""},
  {"file": "img/jewels/grand-tyler.png", "drive": "Grand Tyler", "category": "grand", "offices": ["Μέγας Στεγαστής"], "note": ""},
  {"file": "img/jewels/grand-standard-bearer.png", "drive": "Grand Standard Bearers", "category": "grand", "offices": ["Μέγας Σημαιοφόρος"], "note": ""},
  {"file": "img/jewels/grand-steward.png", "drive": "Grand Steward", "category": "grand", "offices": ["Μέγας Επιμελητής του Έτους"], "note": ""},
  {"file": "img/jewels/grand-sword-bearer.png", "drive": "Grand Sword Bearer", "category": "grand", "offices": ["Μέγας Ξιφοφόρος"], "note": ""},
  {"file": "img/jewels/past-grand-officer.png", "drive": "Past Grand Officer", "category": "past", "offices": ["Πρώην Μέγας Αξιωματικός"], "note": "Γενικό κόσμημα Πρώην Μεγάλου Αξιωματικού — όταν δεν υπάρχει ειδικό"},
  {"file": "img/jewels/provincial-grand-master.png", "drive": "Provincial Grand Master", "category": "provincial", "offices": ["Επαρχιακός Μέγας Διδάσκαλος", "Περιφερειακός Μέγας Διδάσκαλος"], "note": ""},
  {"file": "img/jewels/provincial-deputy-grand-master-chain.png", "drive": "Provincial Deputy Grand Master Chain", "category": "chain", "offices": ["Περιδέραιο Αντικαταστάτου Επαρχιακού / Περιφερειακού Μεγάλου Διδασκάλου"], "note": "Περιδέραιο — να επιβεβαιωθεί"},
  {"file": "img/jewels/assistant-provincial-grand-master.png", "drive": "Assistant Provincial Grand Master", "category": "provincial", "offices": ["Βοηθός Επαρχιακός Μέγας Διδάσκαλος", "Βοηθός Περιφερειακός Μέγας Διδάσκαλος"], "note": ""},
  {"file": "img/jewels/provincial-assistant-grand-master-chain.png", "drive": "Provincial Assistant Grand Master", "category": "chain", "offices": ["Περιδέραιο Βοηθού Επαρχιακού / Περιφερειακού Μεγάλου Διδασκάλου"], "note": "Περιδέραιο"},
  {"file": "img/jewels/provincial-grand-officer.png", "drive": "Provincial Grand Officer", "category": "provincial", "offices": ["Επαρχιακός / Περιφερειακός Μέγας Αξιωματικός"], "note": ""},
  {"file": "img/jewels/past-provincial-grand-officer.png", "drive": "Past Provincial Grand Officer", "category": "past", "offices": ["Πρώην Επαρχιακός / Περιφερειακός Μέγας Αξιωματικός"], "note": ""},
  {"file": "img/jewels/provincial-grand-almoner.png", "drive": "Provincial Grand Almoner", "category": "provincial", "offices": ["Επαρχιακός / Περιφερειακός Μέγας Ελεήμων"], "note": ""},
  {"file": "img/jewels/provincial-grand-charity-steward.png", "drive": "Provincial Grand Charity Steward", "category": "provincial", "offices": ["Επαρχιακός / Περιφερειακός Μέγας Επιμελητής Αγαθοεργίας"], "note": "Σχέδιο 1 (δύο αρχεία με το ίδιο όνομα στο Drive)"},
  {"file": "img/jewels/provincial-grand-charity-steward-2.png", "drive": "Provincial Grand Charity Steward", "category": "provincial", "offices": ["Επαρχιακός / Περιφερειακός Μέγας Επιμελητής Αγαθοεργίας"], "note": "Σχέδιο 2"},
  {"file": "img/jewels/master.png", "drive": "Master", "category": "lodge", "offices": ["Σεβάσμιος Διδάσκαλος"], "note": ""},
  {"file": "img/jewels/past-master.png", "drive": "Past Master", "category": "lodge", "offices": ["Πρώην Σεβάσμιος Διδάσκαλος"], "note": "Χρυσό· στο Διάταγμα μένει το ασημένιο κόσμημα της εφαρμογής"},
  {"file": "img/jewels/senior-warden.png", "drive": "Senior Warden", "category": "lodge", "offices": ["Α΄ Επόπτης"], "note": ""},
  {"file": "img/jewels/junior-warden.png", "drive": "Junior Warden", "category": "lodge", "offices": ["Β΄ Επόπτης"], "note": ""},
  {"file": "img/jewels/chaplain.png", "drive": "Chaplain", "category": "lodge", "offices": ["Ευχέτης"], "note": ""},
  {"file": "img/jewels/treasurer.png", "drive": "Treasurer", "category": "lodge", "offices": ["Θησαυροφύλαξ"], "note": ""},
  {"file": "img/jewels/secretary.png", "drive": "Secretary", "category": "lodge", "offices": ["Γραμματεύς"], "note": ""},
  {"file": "img/jewels/deputy-secretary.png", "drive": "Deputy Secretary", "category": "lodge", "offices": ["Βοηθός Γραμματεύς"], "note": "Η ταινία γράφει «ΒΟΗΘΟΣ»"},
  {"file": "img/jewels/master-of-ceremonies.png", "drive": "Master of Ceremonies", "category": "lodge", "offices": ["Τελετάρχης"], "note": ""},
  {"file": "img/jewels/deputy-master-of-ceremonies.png", "drive": "Deputy Master of Ceremonies", "category": "lodge", "offices": ["Βοηθός Τελετάρχης"], "note": "Η ταινία γράφει «ΒΟΗΘΟΣ»"},
  {"file": "img/jewels/almoner.png", "drive": "Almoner", "category": "lodge", "offices": ["Ελεήμων"], "note": ""},
  {"file": "img/jewels/charity-steward.png", "drive": "Charity Steward", "category": "lodge", "offices": ["Επιμελητής Αγαθοεργίας"], "note": ""},
  {"file": "img/jewels/steward.png", "drive": "Steward", "category": "lodge", "offices": ["Επιμελητής"], "note": ""},
  {"file": "img/jewels/organist.png", "drive": "Organist", "category": "lodge", "offices": ["Οργανιστής"], "note": ""},
  {"file": "img/jewels/inner-guard.png", "drive": "Inner Guard", "category": "lodge", "offices": ["Εσωτερικός Φρουρός"], "note": ""},
  {"file": "img/jewels/tyler.png", "drive": "Tyler", "category": "lodge", "offices": ["Στεγαστής"], "note": ""},
  {"file": "img/jewels/deacon.png", "drive": "Deacon", "category": "lodge", "offices": ["Διάκονος"], "note": ""},
  {"file": "img/jewels/taxis-megalou-didaskalou.png", "drive": "TMD", "category": "honour", "offices": ["Τάξις του Μεγάλου Διδασκάλου"], "note": ""},
  {"file": "img/jewels/grand-masters-lodge-medal.png", "drive": "Grand Master's Lodge Medal (REVISION)", "category": "honour", "offices": ["Μετάλλιο Στοάς του Μεγάλου Διδασκάλου"], "note": ""},
  {"file": "img/jewels/grand-masters-lodge-honorary-medal.png", "drive": "Honorary Medal of the Grand Master's Lodge", "category": "honour", "offices": ["Τιμητικό Μετάλλιο Στοάς του Μεγάλου Διδασκάλου"], "note": ""},
  {"file": "img/jewels/centenary-jewel.png", "drive": "Centenary Jewel", "category": "honour", "offices": ["Κόσμημα Εκατονταετηρίδος Στοάς"], "note": ""},
  {"file": "img/jewels/bi-centenary-bar.png", "drive": "Bi-Centenary Bar", "category": "honour", "offices": ["Ράβδος Δις-Εκατονταετηρίδος"], "note": ""},
];
const norm = (s) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
const BY_OFFICE = new Map(JEWEL_CATALOG.flatMap((j) => j.offices.map((o) => [norm(o), j])));
// Κόσμημα αξιώματος/τίτλου: «Πρώην Μέγας Ξιφοφόρος» → το κόσμημα του Μεγάλου Ξιφοφόρου· χωρίς ειδικό κόσμημα → null
export function jewelFor(office) {
  const o = norm(office).replace(/\s*·.*$/, '');
  if (!o) return null;
  return BY_OFFICE.get(o) || BY_OFFICE.get(o.replace(/^Πρώην\s+/, '')) || null;
}
// Μικρή εικόνα κοσμήματος για πίνακες/κάρτες (κενό όταν δεν υπάρχει)
export const jewelThumb = (office, px = 28) => {
  const j = jewelFor(office);
  return j ? `<img class="jewel-thumb" src="${j.file}" alt="" title="Κόσμημα: ${j.drive}" loading="lazy" style="width:${px}px;height:${px}px;object-fit:contain;vertical-align:middle;margin-right:4px">` : '';
};
