// node tests/gas/lodge_email_login.test.js — είσοδος Γραμματέα ΜΟΝΟ με το email της Στοάς: κωδικός στο email → session → Μητρώο / αποθήκευση
const assert = require('assert');
const { makeEnv, hash } = require('./harness');
const E = makeEnv();
E.props.ADMIN_KEY = 'k';
const member = (id, sn) => ({ id, surname: sn, first_name: 'Α', email: '', mobile: '', degree: 'Διδάσκαλος', date_ea: '', date_fc: '', date_mm: '', ro: {}, lodge: { member_status: '1. ΤΑΚΤΙΚΟ' } });
const L = (no, name, login) => ({ meta: { number: no, name, provincial: 'Π', emails: [login], login_email: login }, members: [member(Number(no) * 10, 'Μέλος' + no)] });
let r = E.call({ action: 'admin_push', key: 'k', lodges: [L('2', 'ΑΚΡΟΠΟΛΙΣ', 'Akropolis02@Example.com'), L('104', 'ΑΚΡΟΠΟΛΙΣ', 'akro104@example.com')], codes: { 2: hash('2', 'ABCD-1234') } });
assert.ok(r.ok && r.written === 2, JSON.stringify(r));
// ο παλιός κωδικός Στοάς δεν ανοίγει Στοά που έχει email
assert.equal(E.call({ action: 'login', lodge: '2', code: 'ABCD-1234' }).error, 'email_only');
// άγνωστο email: ίδια απάντηση, κανένα email
assert.ok(E.call({ action: 'lodge_otp_send', email: 'other@example.com' }).ok && E.mails.length === 0);
r = E.call({ action: 'lodge_otp_send', email: 'akropolis02@example.com' });
assert.ok(r.ok && E.mails.length === 1 && E.mails[0].to === 'akropolis02@example.com' && /Στοά «ΑΚΡΟΠΟΛΙΣ» Αρ\. 2/.test(E.mails[0].htmlBody), JSON.stringify(E.mails[0]).slice(0, 200));
const code = /(\d{6})/.exec(E.mails[0].subject)[1];
r = E.call({ action: 'lodge_otp_verify', email: 'akropolis02@example.com', code });
assert.ok(r.ok && r.session && r.lodges.length === 1 && r.lodges[0].number === '2', JSON.stringify(r));
const S = r.session;
r = E.call({ action: 'login', lodge: '2', session: S });
assert.ok(r.ok && r.members.length === 1, JSON.stringify(r));
assert.equal(E.call({ action: 'login', lodge: '104', session: S }).error, 'unauthorized', 'μόνο η Στοά του email');
const ms = r.members.map((m) => ({ ...m, mobile: '6900000002' }));
r = E.call({ action: 'save', lodge: '2', session: S, base_version: r.version, members: ms, note_type: 'Διόρθωση στοιχείων', by: 'Γραμματέας' });
assert.ok(r.ok && r.changes === 1, JSON.stringify(r));
assert.ok(/akropolis02@example\.com/.test(E.call({ action: 'admin_pull', key: 'k' }).changes[0].by));
// αλλαγή email της Στοάς από την εφαρμογή → το παλιό session παύει, το νέο email παίρνει κωδικό
E.call({ action: 'admin_ack', key: 'k', ids: E.call({ action: 'admin_pull', key: 'k' }).changes.map((c) => c.id) });
E.call({ action: 'admin_push', key: 'k', lodges: [L('2', 'ΑΚΡΟΠΟΛΙΣ', 'new2@example.com')] });
assert.equal(E.call({ action: 'login', lodge: '2', session: S }).error, 'unauthorized');
E.call({ action: 'lodge_otp_send', email: 'akropolis02@example.com' });
assert.equal(E.mails.length, 1 + 1 /* αλλαγή */, 'το παλιό email δεν παίρνει πια κωδικό');
E.call({ action: 'lodge_otp_send', email: 'new2@example.com' });
assert.equal(E.mails[E.mails.length - 1].to, 'new2@example.com');
console.log('lodge email login: OK');

// Είσοδος μόνο με τον αριθμό της Στοάς: ο κωδικός πηγαίνει στο καταχωρισμένο email· «φ» / «F» = «Φ»
{
  const E2 = makeEnv(); E2.props.ADMIN_KEY = 'k';
  E2.call({ action: 'admin_push', key: 'k', lodges: [L('96', 'ΘΕΜΙΣΤΟΚΛΗΣ', 'themis96@example.com'), L('Φ', 'ΦΟΙΝΙΞ ΚΕΡΚΥΡΑΣ', 'phoenix@example.com'), { meta: { number: '6', name: 'ΟΜΟΝΟΙΑ', provincial: 'Π', emails: [] }, members: [] }] });
  let x = E2.call({ action: 'lodge_lookup', lodge: '96' });
  assert.ok(x.found && x.has_email && x.name === 'ΘΕΜΙΣΤΟΚΛΗΣ' && x.masked === 'th••••••@example.com', JSON.stringify(x));
  assert.ok(E2.call({ action: 'lodge_lookup', lodge: 'φ' }).name === 'ΦΟΙΝΙΞ ΚΕΡΚΥΡΑΣ' && E2.call({ action: 'lodge_lookup', lodge: 'F' }).lodge === 'Φ');
  assert.ok(!E2.call({ action: 'lodge_lookup', lodge: '6' }).has_email && !E2.call({ action: 'lodge_lookup', lodge: '999' }).found);
  assert.equal(E2.call({ action: 'lodge_otp_send', lodge: '6' }).error, 'no_email');
  assert.ok(E2.call({ action: 'lodge_otp_send', lodge: 'φ' }).ok && E2.mails[0].to === 'phoenix@example.com');
  const c2 = /(\d{6})/.exec(E2.mails[0].subject)[1];
  x = E2.call({ action: 'lodge_otp_verify', lodge: 'Φ', code: c2 });
  assert.ok(x.ok && x.lodges[0].number === 'Φ' && E2.call({ action: 'login', lodge: 'Φ', session: x.session }).ok, JSON.stringify(x));
  console.log('lodge number login: OK');
}

// Δοκιμαστής (TEST_EMAILS, έκδοση 9): Bcc κάθε κωδικού Στοάς · είσοδος με το δικό του email σε όλες τις Στοές · αποθήκευση = ΔΟΚΙΜΗ
{
  const E3 = makeEnv(); E3.props.ADMIN_KEY = 'k'; E3.props.TEST_EMAILS = 'Tester@Example.com';
  E3.call({ action: 'admin_push', key: 'k', lodges: [L('96', 'ΘΕΜΙΣΤΟΚΛΗΣ', 'themis96@example.com'), L('118', 'ΑΤΛΑΣ', 'atlas@example.com')] });
  assert.ok(E3.call({ action: 'lodge_otp_send', lodge: '96' }).ok && E3.mails[0].to === 'themis96@example.com' && E3.mails[0].bcc === 'tester@example.com', JSON.stringify(E3.mails[0]).slice(0, 300));
  E3.call({ action: 'lodge_otp_send', email: 'tester@example.com' });
  const tm = E3.mails[1];
  assert.ok(tm.to === 'tester@example.com' && /^\[ΔΟΚΙΜΗ\]/.test(tm.subject) && !tm.bcc, JSON.stringify(tm).slice(0, 300));
  let t = E3.call({ action: 'lodge_otp_verify', email: 'tester@example.com', code: /(\d{6})/.exec(tm.subject)[1] });
  assert.ok(t.ok && t.tester && t.lodges.map((l) => l.number).join() === '96,118', JSON.stringify(t));
  const lg = E3.call({ action: 'login', lodge: '118', session: t.session });
  assert.ok(lg.ok && lg.tester && lg.lodge.name === 'ΑΤΛΑΣ', JSON.stringify(lg));
  const n0 = E3.mails.length;
  const sv = E3.call({ action: 'save', lodge: '118', session: t.session, base_version: lg.version, members: lg.members.map((m) => ({ ...m, mobile: '6911111111' })), by: 'Δοκιμή' });
  assert.ok(sv.ok && sv.test && sv.changes === 1 && sv.version === lg.version, JSON.stringify(sv));
  assert.ok(E3.mails.length === n0 + 1 && E3.mails[n0].to === 'tester@example.com' && /\[ΔΟΚΙΜΗ\]/.test(E3.mails[n0].subject) && /6911111111/.test(E3.mails[n0].body), 'email μόνο στον δοκιμαστή');
  assert.equal(E3.call({ action: 'login', lodge: '118', session: t.session }).members[0].mobile, '', 'τίποτα δεν καταχωρίστηκε');
  assert.equal(E3.call({ action: 'admin_pull', key: 'k' }).changes.length, 0, 'τίποτα στο Μητρώο');
  console.log('lodge tester mode: OK');
}

// Στοιχεία Στοάς (έκδοση 9): Γραμματέας, κινητό, επόμενη Εγκατάσταση, Εσωτερικός Κανονισμός, Χάρτης λειτουργίας → admin_info
{
  const E4 = makeEnv(); E4.props.ADMIN_KEY = 'k'; E4.props.SUPER_ADMINS = 'gs@example.com'; E4.props.ANNOUNCE_EMAILS = 'mg@example.com'; E4.props.TEST_EMAILS = 'tester@example.com';
  E4.call({ action: 'admin_push', key: 'k', lodges: [L('96', 'ΘΕΜΙΣΤΟΚΛΗΣ', 'themis96@example.com')] });
  E4.call({ action: 'lodge_otp_send', lodge: '96' });
  const s4 = E4.call({ action: 'lodge_otp_verify', lodge: '96', code: /(\d{6})/.exec(E4.mails[0].subject)[1] }).session;
  let lg = E4.call({ action: 'login', lodge: '96', session: s4 });
  assert.deepEqual(lg.info, {});
  assert.equal(E4.call({ action: 'lodge_info_save', lodge: '96', session: s4, info: { next_installation: '20/1/2027' } }).error, 'bad_date');
  assert.equal(E4.call({ action: 'lodge_info_save', lodge: '96', session: s4, info: {}, files: [{ kind: 'kanonismos', name: 'x.exe', mime: 'application/x-msdownload', data: 'QQ==' }] }).error, 'bad_file');
  const pdf = Buffer.from('%PDF-1.4 test').toString('base64');
  let r4 = E4.call({ action: 'lodge_info_save', lodge: '96', session: s4, by: 'Γραμματέας Δοκιμής',
    info: { secretary_name: 'Δοκιμής Γεώργιος', secretary_mobile: '6900 000 111', next_installation: '2027-01-20' },
    files: [{ kind: 'kanonismos', name: 'Κανονισμός.pdf', mime: 'application/pdf', data: pdf }, { kind: 'charter', name: 'Χάρτης.jpg', mime: 'image/jpeg', data: pdf }] });
  assert.ok(r4.ok && r4.info.secretary_mobile === '6900 000 111' && r4.info.docs.kanonismos.url.startsWith('https://drive.google.com/') && r4.info.docs.charter.name.endsWith('.jpg'), JSON.stringify(r4));
  const m4 = E4.mails[E4.mails.length - 1];
  assert.ok(/Στοιχεία Στοάς/.test(m4.subject) && m4.to === 'themis96@example.com' && /Επόμενη Εγκατάσταση Σεβασμίου: 2027-01-20/.test(m4.body) && m4.opt.bcc === 'mg@example.com', JSON.stringify(m4).slice(0, 300));
  lg = E4.call({ action: 'login', lodge: '96', session: s4 });
  assert.equal(lg.info.secretary_name, 'Δοκιμής Γεώργιος');
  const ai = E4.call({ action: 'admin_info', key: 'k' });
  assert.ok(ai.ok && ai.info['96'].next_installation === '2027-01-20' && ai.info['96'].docs.charter.url, JSON.stringify(ai).slice(0, 300));
  // δοκιμαστής: τίποτα δεν αποθηκεύεται
  E4.call({ action: 'lodge_otp_send', email: 'tester@example.com' });
  const ts = E4.call({ action: 'lodge_otp_verify', email: 'tester@example.com', code: /(\d{6})/.exec(E4.mails[E4.mails.length - 1].subject)[1] }).session;
  const t4 = E4.call({ action: 'lodge_info_save', lodge: '96', session: ts, info: { secretary_name: 'Άλλος', next_installation: '2027-02-02' } });
  assert.ok(t4.ok && t4.test && E4.call({ action: 'admin_info', key: 'k' }).info['96'].secretary_name === 'Δοκιμής Γεώργιος');
  // έκδοση 10: Σεβάσμιος & Γραμματέας (θητεία), Εγκατάσταση κατά τον Κανονισμό, ερώτημα Κανονισμού — καθαρισμένα, στο email και στο admin_info
  const r5 = E4.call({ action: 'lodge_info_save', lodge: '96', session: s4, by: 'Γραμματέας Δοκιμής',
    info: { secretary_name: 'Δοκιμής Γεώργιος', secretary_mobile: '6900000111', next_installation: '2027-01-20', installation_rule: 'το β΄ Σάββατο του Ιουνίου', kanonismos_checked: 'yes',
      officers: { master: { name: 'Δημήτριος Παπαδόπουλος', mobile: '6911 111 111', email: 'DP@Example.com', since: '2025-06-14', from: '2026-06-13', to: '2027-06-12', member_id: '7' },
        secretary: { name: 'Δοκιμής Γεώργιος', mobile: '6900000111', email: 'not-an-email', since: 'χθες', from: '', to: '' }, extra: { name: 'x' } } } });
  assert.ok(r5.ok, JSON.stringify(r5));
  const o5 = E4.call({ action: 'admin_info', key: 'k' }).info['96'];
  assert.equal(o5.officers.master.email, 'dp@example.com'); assert.equal(o5.officers.master.to, '2027-06-12'); assert.equal(o5.officers.master.member_id, '7');
  assert.equal(o5.officers.secretary.email, ''); assert.equal(o5.officers.secretary.since, ''); assert.ok(!o5.officers.extra);
  assert.equal(o5.installation_rule, 'το β΄ Σάββατο του Ιουνίου'); assert.equal(o5.kanonismos_checked, 'yes');
  assert.ok(o5.docs.kanonismos, 'τα έγγραφα μένουν');
  const m5 = E4.mails[E4.mails.length - 1].body;
  assert.ok(/Σεβάσμιος: Δημήτριος Παπαδόπουλος/.test(m5) && /Θητεία: 13\/06\/2026 – 12\/06\/2027/.test(m5) && /εγκεκριμένος από τη Μεγάλη Γραμματεία: Ναι/.test(m5), m5);
  assert.equal(E4.call({ action: 'lodge_info_save', lodge: '96', session: s4, info: { kanonismos_checked: 'maybe' } }).info.kanonismos_checked, '');
  console.log('lodge info & documents: OK');
}
