// 🤖 Έλεγχος email από το Claude — ρυθμίσεις του τρίωρου ελέγχου δηλώσεων Κέρκυρας 2026.
// Οι ρυθμίσεις φυλάσσονται στο ΙΔΙΩΤΙΚΟ αποθετήριο δεδομένων (data/settings.json → κλειδί «claude_mail_check», JSON),
// ποτέ στο δημόσιο αποθετήριο. Ο προγραμματισμένος έλεγχος του Claude τις διαβάζει σε κάθε εκτέλεση:
//   enabled   — ενεργός ή σε παύση
//   account   — ποιο Gmail πρέπει να είναι συνδεδεμένο· αν είναι άλλο, ο έλεγχος σταματά χωρίς αλλαγές
//   after     — από ποια ημερομηνία ψάχνει
//   subjects  — αρχές θέματος που δέχεται (χωρίς τόνους/κεφαλαία, χωρίς Re:/Fwd:)
//   ignore    — φράσεις θέματος που αγνοούνται
//   excuse    — λέξεις που δείχνουν δικαιολογημένη απουσία
//   report    — «changes» (αναφορά μόνο όταν αλλάξει κάτι) ή «always»
//   notes     — ελεύθερες οδηγίες προς το Claude
// Η συχνότητα (κάθε πόσες ώρες) δεν ρυθμίζεται εδώ: αλλάζει στο claude.ai/code → Routines ή με μήνυμα στη συνομιλία.
import { module, bind, toast } from '../core/app.js';
import { db } from '../core/store.js';
import { esc } from '../core/util.js';

export const CHECK_KEY = 'claude_mail_check';
export const CHECK_DEFAULT = {
  enabled: true,
  account: 'grand.chancellor@nglgreece.gr',
  after: '2026-11-01',
  subjects: ['ΜΕΤΑΚΙΝΗΣΗ', 'ΔΙΑΜΟΝΗ', 'ΚΕΡΚΥΡΑ ΜΕΤΑΚΙΝΗΣΗ'],
  ignore: ['Επιβεβαίωση Εγγραφής'],
  excuse: ['εξωτερικό', 'δεν θα μπορέσω', 'δεν θα παραστώ', 'δυστυχώς', 'λυπάμαι'],
  report: 'changes',
  notes: '',
};

// Ποιο email για ποιο πρόγραμμα (ίδιο με το docs/ΥΠΟΔΟΜΗ_ΚΑΙ_ΚΩΔΙΚΟΙ.md §0 — μόνο λογαριασμοί ρόλων, όχι προσωπικά email).
export const ACCOUNTS = [
  ['Claude — Gmail connector', 'Τρίωρος έλεγχος: δηλώσεις Κέρκυρας και απεσταλμένα «Επιβεβαίωση Εγγραφής» δείπνου, ανάγνωση email, προσχέδια', 'grand.chancellor@nglgreece.gr', 'Μία φορά (claude.ai → Settings → Connectors → Gmail)· ξανά αν το Claude δείξει άλλον λογαριασμό'],
  ['Εφαρμογή Μεγάλης Γραμματείας', 'Μητρώο, Επετηρίδα, επιστολές, διατάγματα, Κέρκυρα 2026', 'Email + κωδικός από «Πρόσκληση χρήστη»', 'Μία φορά ανά συσκευή'],
  ['Εφαρμογή → Drive / Gmail', 'PDF στο «Εξερχόμενα 2026», «📤 Αποστολή τώρα», πρόχειρα', 'info@nglgreece.gr (ποτέ @gmail.com)', 'Όποτε το ζητήσει το αναδυόμενο Google (~κάθε ώρα χρήσης)'],
  ['Δείπνο Μεγάλης Συνέλευσης (/admin, /export)', 'Δηλώσεις δείπνου, διορθώσεις, Excel, email επιβεβαίωσης (στα Απεσταλμένα του grand.chancellor@)', 'Κλειδί Εξαγωγής (όχι email)', 'Όταν διορθώνετε δηλώσεις· «🔑 Σύνδεση δείπνου» ανά 30 ημέρες'],
  ['Δηλώσεις Εκπροσώπησης Μ.Δ.', 'Δηλώσεις Διάθεσης ΜΑΞ, Αποφάσεις Μ.Δ. (Sheet + Apps Script)', 'Προσωπικός λογαριασμός Google του Μεγάλου Γραμματέως', 'Μόνο για αλλαγή κωδικών ή κώδικα'],
  ['Πύλη Γραμματέων Στοών', 'Μητρώα ανά Στοά, αλλαγές Γραμματέων (Apps Script)', 'info@nglgreece.gr', 'Μόνο για συντήρηση'],
  ['Google Cloud Console', 'Client ID για Drive/Gmail, Test users', 'info@nglgreece.gr', 'Μόνο για νέο χρήστη Google'],
  ['GitHub (webappngdsib)', 'Κώδικας (δημόσιο) και δεδομένα (ιδιωτικό)', 'Λογαριασμός webappngdsib', 'Μόνο για κλειδιά / πρόσβαση'],
];

const lines = (v) => String(v || '').split(/\n|,/).map((s) => s.trim()).filter(Boolean);

export function readCheckSettings(raw) {
  let v = {};
  try { v = typeof raw === 'string' && raw ? JSON.parse(raw) : (raw && typeof raw === 'object' ? raw : {}); } catch { v = {}; }
  const out = { ...CHECK_DEFAULT, ...v };
  for (const k of ['subjects', 'ignore', 'excuse']) out[k] = Array.isArray(out[k]) ? out[k].map(String).map((s) => s.trim()).filter(Boolean) : lines(out[k]);
  out.enabled = out.enabled !== false && out.enabled !== 'false';
  out.report = out.report === 'always' ? 'always' : 'changes';
  out.after = /^\d{4}-\d{2}-\d{2}$/.test(String(out.after)) ? String(out.after) : CHECK_DEFAULT.after;
  out.account = String(out.account || '').trim();
  out.notes = String(out.notes || '');
  return out;
}

function page() {
  const s = readCheckSettings(db.setting(CHECK_KEY));
  const updated = (() => { try { return JSON.parse(db.setting(CHECK_KEY) || '{}').updated_at || ''; } catch { return ''; } })();
  return {
    title: '🤖 Έλεγχος email (Claude)',
    html: `<h1>🤖 Έλεγχος email από το Claude</h1>
<p class="muted">Ρυθμίσεις του αυτόματου ελέγχου των δηλώσεων Κέρκυρας 2026 (κάθε 3 ώρες). Ο έλεγχος τις διαβάζει σε <b>κάθε</b> εκτέλεση· δεν στέλνει ποτέ email.
Φυλάσσονται στη Βάση Δεδομένων (ιδιωτικό αποθετήριο), όχι στο δημόσιο.</p>
<div class="card">
<label class="ms-extra"><input type="checkbox" id="ccOn"${s.enabled ? ' checked' : ''}> <b>Ενεργός έλεγχος</b> (ξετσεκάρετε για παύση)</label>
<label>Λογαριασμός Gmail που πρέπει να είναι συνδεδεμένος στο Claude<input id="ccAcc" value="${esc(s.account)}" placeholder="grand.chancellor@nglgreece.gr"></label>
<p class="muted">Αν ο Gmail connector του Claude είναι άλλος λογαριασμός, ο έλεγχος σταματά χωρίς αλλαγές και σας το αναφέρει. Ο λογαριασμός αλλάζει μόνο στο claude.ai → Settings → Connectors → Gmail.</p>
<label>Αναζήτηση από ημερομηνία<input id="ccAfter" type="date" value="${esc(s.after)}"></label>
<label>Θέματα που είναι δηλώσεις — αρχή θέματος, ένα ανά γραμμή (χωρίς τόνους/κεφαλαία και χωρίς Re:/Fwd:)<textarea id="ccSubj" rows="4">${esc(s.subjects.join('\n'))}</textarea></label>
<label>Θέματα που αγνοούνται — φράσεις, μία ανά γραμμή<textarea id="ccIgn" rows="3">${esc(s.ignore.join('\n'))}</textarea></label>
<label>Λέξεις δικαιολογημένης απουσίας (για τους εν ενεργεία Μεγάλους Αξιωματικούς), μία ανά γραμμή<textarea id="ccExc" rows="4">${esc(s.excuse.join('\n'))}</textarea></label>
<label>Αναφορά<select id="ccRep"><option value="changes"${s.report === 'changes' ? ' selected' : ''}>Μόνο όταν υπάρχει νέα δήλωση ή αλλαγή</option><option value="always"${s.report === 'always' ? ' selected' : ''}>Σε κάθε έλεγχο</option></select></label>
<label>Πρόσθετες οδηγίες προς το Claude (ελεύθερο κείμενο, π.χ. «αγνόησε τα email του Χ»)<textarea id="ccNotes" rows="4">${esc(s.notes)}</textarea></label>
<div class="toolbar" style="margin-top:10px"><button class="btn primary big" data-act="save">💾 Αποθήκευση</button><button class="btn" data-act="reset">↺ Προεπιλογές</button></div>
<p class="muted">${updated ? `Τελευταία αλλαγή: ${esc(new Date(updated).toLocaleString('el-GR'))}. ` : ''}Η <b>συχνότητα</b> (κάθε πόσες ώρες) αλλάζει στο <a href="https://claude.ai/code" target="_blank" rel="noopener">claude.ai/code</a> → Routines, ή γράφοντας στη συνομιλία με το Claude.</p>
</div>
<div class="card" id="ccAccounts"><h2>📋 Με ποιο email συνδέομαι σε κάθε πρόγραμμα</h2>
<table class="table"><thead><tr><th>Πρόγραμμα</th><th>Τι κάνει</th><th>Συνδέεστε με</th><th>Πότε</th></tr></thead><tbody>
${ACCOUNTS.map((a) => `<tr><td><b>${esc(a[0])}</b></td><td>${esc(a[1])}</td><td>${esc(a[2])}</td><td>${esc(a[3])}</td></tr>`).join('')}
</tbody></table>
<p class="muted">Συχνή σύνδεση χρειάζονται μόνο: <b>info@nglgreece.gr</b> στο αναδυόμενο Google της εφαρμογής και, αν αλλάξει, <b>grand.chancellor@nglgreece.gr</b> στον Gmail connector του Claude.
Το Claude γράφει στην αρχή κάθε απάντησης «📧 Gmail του Claude: …». Λεπτομέρειες: docs/ΥΠΟΔΟΜΗ_ΚΑΙ_ΚΩΔΙΚΟΙ.md.</p></div>`,
    mount(el) {
      const $ = (id) => el.querySelector('#' + id);
      const collect = () => readCheckSettings({
        enabled: $('ccOn').checked, account: $('ccAcc').value, after: $('ccAfter').value,
        subjects: lines($('ccSubj').value.replace(/,/g, '\n')), ignore: lines($('ccIgn').value), excuse: lines($('ccExc').value),
        report: $('ccRep').value, notes: $('ccNotes').value,
      });
      const store = async (v, msg) => {
        if (!db.backend) { toast('Συνδέστε πρώτα τη Βάση Δεδομένων.'); return; }
        await db.save('Έλεγχος email Claude: ρυθμίσεις', (tx) => tx.setting(CHECK_KEY, JSON.stringify({ ...v, updated_at: new Date().toISOString() })));
        toast(msg);
      };
      bind(el, {
        async save() {
          const v = collect();
          if (v.account && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.account)) { toast('Μη έγκυρος λογαριασμός email.'); return; }
          if (!v.subjects.length) { toast('Δώστε τουλάχιστον ένα θέμα δήλωσης.'); return; }
          await store(v, v.enabled ? '✓ Αποθηκεύτηκε — ισχύει από τον επόμενο έλεγχο.' : '⏸ Αποθηκεύτηκε — ο έλεγχος είναι σε παύση.');
        },
        async reset() {
          if (!confirm('Επαναφορά των προεπιλεγμένων ρυθμίσεων;')) return;
          await store(CHECK_DEFAULT, '↺ Επαναφέρθηκαν οι προεπιλογές.');
          location.reload();
        },
      });
    },
  };
}

module({ id: 'claude-check', routes: { '/claude-check': page } });
