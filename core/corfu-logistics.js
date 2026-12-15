const plain = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('el-GR');
const nameKey = value => plain(value).replace(/\s+/g, ' ').trim();
const isDouble = row => /^δικλινο/.test(plain(row.room)); // και «ΔΙΚΛΙΝΟ» χωρίς τόνο

export const isResident = row => /Κάτοικος/i.test(row.travel || '');
export const isUnknownTravel = row => !String(row.travel || '').trim() || /Δεν δηλώθηκε/i.test(row.travel);
export const isPrivate = row => !isResident(row) && /Ιδιωτικ/i.test(row.travel || '');
export const isBus = row => !isResident(row) && !isPrivate(row) && !isUnknownTravel(row);

// «Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό»: δωρεάν δίκλινο της ΕΜΣτΕ με συγκάτοικο που ορίζει η Γραμματεία
export const wantsHostedShare = row => isDouble(row) && /φιλοξενουμενος/.test(plain(row.room));
// Υποψήφιοι συγκάτοικοι: όσοι δήλωσαν φιλοξενία ΕΜΣτΕ με άλλον αδελφό ή έχουν ήδη δωρεάν δίκλινο
export const roommateCandidate = row => wantsHostedShare(row) || (isDouble(row) && row.no_charge === true);

export function roomCategory(row) {
  if (!isDouble(row)) return '';
  if (row.no_charge === true || row.roommate) return 'shared';
  if (row.shared_room_pending || row.price_label || /φιλοξενουμενος/.test(plain(row.room))) return 'special';
  return 'paid';
}

export function applyLogisticsOverrides(attendees, overrides) {
  const byName = new Map(overrides.map(row => [nameKey(row.name), row]));
  // name_fix: ορθό ονοματεπώνυμο όταν η δήλωση (Gmail) το γράφει λάθος — ο συγχρονισμός δεν το αναιρεί
  const rows = attendees.filter(row => row && typeof row.name === 'string')
    .map(row => {
      const first = byName.get(nameKey(row.name)) || {}, name = first.name_fix || row.name;
      return { ...row, ...first, ...(name !== row.name ? byName.get(nameKey(name)) : {}), name };
    })
    // removed: true — αφαιρέθηκε από τη λίστα με απόφαση της Μεγάλης Γραμματείας (ο συγχρονισμός Gmail δεν τον επαναφέρει)
    .filter(row => row.removed !== true);
  return linkRoommates(rows);
}

// Αμοιβαίος συγκάτοικος: αν ο Α έχει συγκάτοικο τον Β, ο Β δείχνει αυτόματα τον Α (ο τελευταίος ορισμός υπερισχύει).
export function linkRoommates(rows) {
  const byKey = new Map(rows.map(row => [nameKey(row.name), row]));
  for (const row of rows) {
    const mate = row.roommate && byKey.get(nameKey(row.roommate));
    if (!row.roommate) continue;
    if (!mate || mate === row) { delete row.roommate; continue; }
    row.roommate = mate.name;
    if (!mate.roommate || !byKey.get(nameKey(mate.roommate))) mate.roommate = row.name;
  }
  for (const row of rows) {
    const mate = row.roommate && byKey.get(nameKey(row.roommate));
    if (mate && nameKey(mate.roommate) !== nameKey(row.name)) delete row.roommate;
  }
  return rows;
}

export function summarizeLogistics(records) {
  const summary = { bus: 0, privateRoom: 0, sharedBeds: 0, shared: 0, paid: 0, special: 0 };
  for (const row of records) {
    if (isBus(row)) summary.bus++;
    const category = roomCategory(row);
    if (category === 'shared') summary.sharedBeds++;
    if (category === 'paid') summary.paid++;
    if (category === 'special') summary.special++;
    if (category !== 'shared' &&
        (category === 'paid' || row.private_room === true || /^μονοκλινο/.test(plain(row.room)))) {
      summary.privateRoom++;
    }
  }
  summary.shared = Math.ceil(summary.sharedBeds / 2);
  return summary;
}

// Πίνακας Διαμονής: ένα δωμάτιο ανά ζεύγος συγκατοίκων ή ανά μεμονωμένο δίκλινο.
// shared  = δωρεάν δίκλινο ΕΜΣτΕ (2 αδελφοί ή 1 με διαθέσιμη κλίνη) → χρέωση ΕΜΣτΕ 90 €/βράδυ
// paid    = 1 αδελφός (ή με σύζυγο) → 45 € ο διαμένων + 45 € η ΕΜΣτΕ ανά βράδυ
// special = ειδική ρύθμιση (π.χ. «Ιδιοκτήτης Ξενοδοχείου») → χωρίς χρέωση
export const ROOM_RATE = 45, HOSTED_ROOM_RATE = 90, NIGHTS = 2;
// Check-in / check-out ανά αδελφό (Δεκέμβριος 2026): πεδία check_in / check_out (π.χ. «19» ή «2026-12-19») από το overrides.json,
// αλλιώς το πρώτο διάστημα «Η1–Η2/12» της μετακίνησης ή του δωματίου, αλλιώς 18/12 (in) – 20/12 (out).
export const CHECK_IN = 18, CHECK_OUT = 20;
const dayOf = value => { const m = /(?:\d{4}-12-)?(\d{1,2})(?:\/12)?\s*$/.exec(String(value ?? '').trim()); return m ? Number(m[1]) : null; };
export function stayOf(row) {
  let checkIn = dayOf(row.check_in), checkOut = dayOf(row.check_out);
  if (checkIn == null || checkOut == null) {
    const m = /(\d{1,2})\s*[–-]\s*(\d{1,2})\s*\/\s*12/.exec(row.travel || '') || /(\d{1,2})\s*[–-]\s*(\d{1,2})\s*\/\s*12/.exec(row.room || '');
    if (checkIn == null) checkIn = m ? Number(m[1]) : CHECK_IN;
    if (checkOut == null) checkOut = m ? Number(m[2]) : CHECK_OUT;
  }
  if (!(checkOut > checkIn)) { checkIn = CHECK_IN; checkOut = CHECK_OUT; }
  return { checkIn, checkOut, nights: checkOut - checkIn };
}
export const stayDate = day => String(day).padStart(2, '0') + '/12/2026';
export function buildRoomPlan(records) {
  const byKey = new Map(records.map(row => [nameKey(row.name), row]));
  const used = new Set(), rooms = [];
  for (const row of records) {
    const key = nameKey(row.name);
    if (used.has(key) || !isDouble(row)) continue;
    const category = roomCategory(row);
    const mate = row.roommate && byKey.get(nameKey(row.roommate));
    used.add(key);
    if (mate && !used.has(nameKey(mate.name))) {
      used.add(nameKey(mate.name));
      // occupant_rate (overrides.json): συμμετοχή διαμένοντα ανά βραδιά σε δίκλινο ΕΜΣτΕ — η ΕΜΣτΕ πληρώνει το υπόλοιπο
      const occupant = [row, mate].reduce((n, x) => n + (Number(x.occupant_rate) || 0), 0);
      rooms.push({ kind: 'shared', names: [row.name, mate.name], occupant, hosted: HOSTED_ROOM_RATE - occupant, note: row.room_note || mate.room_note || '' });
    } else if (category === 'shared') {
      rooms.push({ kind: 'shared', names: [row.name], occupant: 0, hosted: HOSTED_ROOM_RATE, note: row.room_note || 'διαθέσιμη 2η κλίνη' });
    } else if (category === 'special') {
      // hosted_rate (overrides.json): ειδική ρύθμιση που χρεώνεται η ΕΜΣτΕ (€/βραδιά προς το ξενοδοχείο)
      rooms.push({ kind: 'special', names: [row.name], occupant: 0, hosted: Number(row.hosted_rate) || 0, note: row.room_note || row.price_label || 'ειδική ρύθμιση' });
    } else {
      const spouse = /συζυγ/.test(plain(row.room)) || /συζυγ/.test(plain(row.comments));
      rooms.push({ kind: 'paid', names: [row.name], occupant: ROOM_RATE, hosted: ROOM_RATE, note: [spouse ? 'με τη σύζυγο' : '', row.room_note || ''].filter(Boolean).join(' · ') });
    }
  }
  for (const room of rooms) {
    const stays = room.names.map(name => stayOf(byKey.get(nameKey(name)) || {}));
    room.checkIn = Math.min(...stays.map(x => x.checkIn));
    room.checkOut = Math.max(...stays.map(x => x.checkOut));
    room.nights = room.checkOut - room.checkIn;
  }
  const order = { shared: 0, paid: 1, special: 2 };
  rooms.sort((a, b) => order[a.kind] - order[b.kind] || a.names[0].localeCompare(b.names[0], 'el'));
  const sum = key => rooms.reduce((total, room) => total + room[key], 0);
  const totals = {
    rooms: rooms.length,
    people: rooms.reduce((n, room) => n + room.names.length, 0),
    shared: rooms.filter(room => room.kind === 'shared').length,
    paid: rooms.filter(room => room.kind === 'paid').length,
    special: rooms.filter(room => room.kind === 'special').length,
    hosted: sum('hosted'),
    occupants: sum('occupant'),
    nights: rooms.reduce((n, room) => n + room.nights, 0),
    hostedStay: rooms.reduce((n, room) => n + room.hosted * room.nights, 0),
    occupantsStay: rooms.reduce((n, room) => n + room.occupant * room.nights, 0),
  };
  totals.total = totals.hosted + totals.occupants;
  totals.totalStay = totals.hostedStay + totals.occupantsStay;
  return { rooms, totals };
}
