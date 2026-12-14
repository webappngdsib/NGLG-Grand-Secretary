// node tests/gas/lodge_roles.test.js — Ρόλοι (Code.gs έκδοση 10): Γραμματέας Στοάς = μόνο η Στοά του · Επαρχιακή Γραμματεία = όλες οι Στοές
// της Επαρχίας και τα μέλη τους · κανείς δεν σβήνει μέλος (ούτε παραλείποντάς το, ούτε αδειάζοντας το ονοματεπώνυμο)
const assert = require('assert');
const { makeEnv } = require('./harness');
const E = makeEnv();
E.props.ADMIN_KEY = 'k';
const member = (id, sn) => ({ id, surname: sn, first_name: 'Α', email: '', mobile: '', degree: 'Διδάσκαλος', date_ea: '', date_fc: '', date_mm: '', ro: {}, lodge: { member_status: '1. ΤΑΚΤΙΚΟ' } });
const L = (no, name, login, prov) => ({ meta: { number: no, name, provincial: prov, emails: [login], login_email: login }, members: [member(Number(no) * 10, 'Μέλος' + no), member(Number(no) * 10 + 1, 'Δεύτερο' + no)] });
let r = E.call({ action: 'admin_push', key: 'k', lodges: [L('2', 'ΑΚΡΟΠΟΛΙΣ', 'l2@example.com', 'Αθηνών'), L('7', 'ΠΑΡΘΕΝΩΝ', 'l7@example.com', 'Αθηνών'), L('16', 'ΕΝΩΣΙΣ', 'l16@example.com', 'Ιονίων')] });
assert.ok(r.ok && r.written === 3, JSON.stringify(r));
const pl = (number) => ({ number, name: '', lodge_email: '', secretary_first: '', secretary_last: '', secretary_mobile: '', members: [] });
E.call({ action: 'admin_prov_push', key: 'k', provinces: [
  { short: 'Αθηνών', title: 'ΕπΜΣτ. Αθηνών', logins: ['athens@example.com'], lodges: [pl('2'), pl('7')] },
  { short: 'Ιονίων', title: 'ΕπΜΣτ. Ιονίων Νήσων', logins: ['ionian@example.com'], lodges: [pl('16')] }] });

const otp = (email) => {
  const n = E.mails.length;
  assert.ok(E.call({ action: 'lodge_otp_send', email }).ok);
  assert.equal(E.mails.length, n + 1, 'στάλθηκε κωδικός στο ' + email);
  const code = /(\d{6})/.exec(E.mails[n].subject)[1];
  return { mail: E.mails[n], v: E.call({ action: 'lodge_otp_verify', email, code }) };
};

// 1) Γραμματέας Στοάς: μόνο η Στοά του
let { v } = otp('l2@example.com');
assert.ok(v.ok && v.lodges.length === 1 && v.lodges[0].number === '2' && !v.province, JSON.stringify(v));
assert.ok(E.call({ action: 'login', lodge: '2', session: v.session }).role === 'lodge');
assert.equal(E.call({ action: 'login', lodge: '7', session: v.session }).error, 'unauthorized');
assert.equal(E.call({ action: 'login', lodge: '16', session: v.session }).error, 'unauthorized');

// 2) Επαρχιακή Γραμματεία: όλες οι Στοές της Επαρχίας της (και τα μέλη τους) — όχι άλλης Επαρχίας
let o = otp('athens@example.com');
assert.ok(/ΕπΜΣτ\. Αθηνών — 2 Στοές/.test(o.mail.htmlBody), o.mail.htmlBody.slice(0, 600));
v = o.v;
assert.ok(v.ok && v.province && v.lodges.map((l) => l.number).sort().join(',') === '2,7', JSON.stringify(v));
const P = v.session;
r = E.call({ action: 'login', lodge: '7', session: P });
assert.ok(r.ok && r.role === 'province' && r.members.length === 2, JSON.stringify(r));
assert.equal(E.call({ action: 'login', lodge: '16', session: P }).error, 'unauthorized', 'όχι Στοά άλλης Επαρχίας');

// 3) Αλλαγή ιδιοτήτων: ναι · διαγραφή μέλους: όχι (παραλείπεται → ξαναμπαίνει· κενό ονοματεπώνυμο → μένει το παλιό)
const ms = [{ ...r.members[0], mobile: '6900000007', lodge: { ...r.members[0].lodge, capacity: 'Τακτικό' }, surname: '', first_name: '' }]; // το 2ο μέλος λείπει
r = E.call({ action: 'save', lodge: '7', session: P, base_version: r.version, members: ms, note_type: 'Διόρθωση στοιχείων', by: 'Επαρχιακός Γραμματέας' });
assert.ok(r.ok && r.changes === 1, JSON.stringify(r));
r = E.call({ action: 'login', lodge: '7', session: P });
assert.equal(r.members.length, 2, 'κανένα μέλος δεν σβήνεται');
const m70 = r.members.find((m) => m.id === 70);
assert.ok(m70.surname === 'Μέλος7' && m70.first_name === 'Α' && m70.mobile === '6900000007' && m70.lodge.capacity === 'Τακτικό', JSON.stringify(m70));
const ch = E.call({ action: 'admin_pull', key: 'k' }).changes.find((c) => c.lodge === '7');
assert.ok(ch && /Επαρχία · athens@example\.com/.test(ch.by) && !ch.changes[0].fields.surname, JSON.stringify(ch));

// 4) Η εφαρμογή αφαιρεί τη Στοά από την Επαρχία → η πρόσβαση κόβεται αμέσως (και στο ανοιχτό session)
E.call({ action: 'admin_prov_push', key: 'k', provinces: [{ short: 'Αθηνών', title: 'ΕπΜΣτ. Αθηνών', logins: ['athens@example.com'], lodges: [pl('2')] }] });
assert.equal(E.call({ action: 'login', lodge: '7', session: P }).error, 'unauthorized');
assert.ok(E.call({ action: 'login', lodge: '2', session: P }).ok);
console.log('lodge roles: OK');
