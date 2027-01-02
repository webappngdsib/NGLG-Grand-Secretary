# Πλήρεις έλεγχοι της εφαρμογής: κάθε ενότητα, αποθήκευση στο GitHub (προσομοίωση), ταυτόχρονες αλλαγές,
# μεταφορά δεδομένων από την παλιά εφαρμογή, σύνδεσμοι portal, κινητά.
import base64
import gzip
import io
import json
import re
import subprocess
from datetime import date, timedelta
from pathlib import Path

import pytest
from playwright.sync_api import expect

from mock_github import MockGitHub

ROOT = Path(__file__).resolve().parents[1]
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNkYPjPwMDAxMDAwMDAAAAOGQEDqv3yVwAAAABJRU5ErkJggg==')


def set_lodges(app, lodges):
    # πίνακας «Στοές του μέλους»: μία γραμμή ανά «ΟΝΟΜΑ | ΑΡΙΘΜΟΣ | ΚΑΤΑΣΤΑΣΗ [| ΙΔΙΟΤΗΤΑ | ΣΥΝΔΡΟΜΗ]»
    for i, line in enumerate(x for x in lodges.split('\n') if x.strip()):
        p = [x.strip() for x in line.split('|')] + [''] * 5
        rows = app.page.locator('#mlrows .ml-lodge')
        if rows.count() <= i:
            app.page.click('[data-act=addlodge]')
        r = rows.nth(i)
        r.locator('[data-k=name]').fill(p[0])  # πρώτα το όνομα: ο αριθμός (στην αλλαγή) το συμπληρώνει από τον κατάλογο
        r.locator('[data-k=number]').fill(p[1])
        r.locator('[data-k=status]').fill(p[2])
        if p[3]:
            r.locator('[data-k=capacity]').select_option(p[3])
        if p[4]:
            r.locator('[data-k=fee_rank]').select_option(p[4])


def add_member(app, surname='Παπαδόπουλος', first='Γεώργιος', email='g@example.com', mobile='6944123456', lodges='ΠΑΡΘΕΝΩΝ | 3 | 1. ΤΑΚΤΙΚΟ'):
    app.go('/members/new').fill(surname=surname, first_name=first, email=email, mobile=mobile)
    set_lodges(app, lodges)
    app.click('💾 Αποθήκευση')
    app.wait_saved()


# Σταθεροί παραλήπτες κάθε νέας επιστολής (Ρυθμίσεις): οι έλεγχοι παραληπτών του προτύπου τους αφαιρούν
DEF_TO = {'athens.secretary@nglgreece.gr', 'piraeus.secretary@nglgreece.gr', 'ionian.secretary@nglgreece.gr', 'nglgr.prov.cent.north@gmail.com', 'secretary.pr.pwg.nglgreece@gmail.com'}
def rcpt_main(app):
    return ', '.join(e for e in app.page.input_value('[name=recipient_email]').split(', ') if e and e not in DEF_TO)



def preview_text(app):
    """Κείμενο της προεπισκόπησης αποστολής μαζί με τις τιμές των επεξεργάσιμων πεδίων (Προς/Κοιν./Bcc/Θέμα/Κείμενο)."""
    return app.page.inner_text('.send-preview') + ' ' + ' '.join(app.page.eval_on_selector_all('.send-preview .ms-input', 'xs => xs.map(x => x.value)'))

def test_every_page_opens(app):
    app.connect_local().go('/system')
    app.page.wait_for_selector('text=Έλεγχος σελίδων')
    assert 'Όλες οι' in app.text() and 'σελίδες ανοίγουν σωστά' in app.text(), app.text()


def test_letters_protocol_and_print(app):
    app.connect_local()
    app.go('/letters/new')
    app.pick('#rcptPick', 'Αθην')
    app.fill(subject='Δοκιμαστική επιστολή', body='Αγαπητοί Αδελφοί,\nwww.nglgreece.gr')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    t = app.text()
    assert 'Αρ. Πρωτ.: 20545' in t and '20.545' not in t and 'ΕπΜΓρ. Επαρχιακής Μεγάλης Στοάς Αθηνών' in t
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('.paper .body')).textAlign") == 'justify'
    assert app.page.locator('.paper a[href="https://www.nglgreece.gr"]').count() == 1
    href = app.page.locator('a:has-text("Άνοιγμα στο Gmail"), a:has-text("Αποστολή με Email")').first.get_attribute('href')
    assert 'authuser=info%40nglgreece.gr' in href and 'athens.secretary%40nglgreece.gr' in href  # όλες οι επιστολές από info@
    # νέα «πάνω σε» → επόμενος αριθμός πρωτοκόλλου
    app.go('/letters/new?copy_from=1')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/2')
    assert '20546' in app.text()
    # PDF (εκτύπωση): μόνο το έντυπο, μία σελίδα Α4
    app.page.emulate_media(media='print')
    pdf = app.page.pdf(format='A4', print_background=True)
    assert pdf[:4] == b'%PDF' and pdf.count(b'/Type /Page\n') + pdf.count(b'/Type /Page ') + pdf.count(b'/Type/Page') <= 2
    assert app.page.locator('.send-panel').is_hidden()
    app.page.emulate_media(media='screen')
    # αρχείο & αναζήτηση
    app.go('/letters?q=δοκιμαστικη')
    assert '2 επιστολές' in app.text()


def test_letter_lodge_numbers_popup(app):
    # «ℹ ΣΤΟΕΣ ΑΡ» στη Νέα Επιστολή: μόνο ενεργές Στοές, ταξινόμηση κατά αριθμό, αναζήτηση, αντιγραφή — η φόρμα δεν αλλάζει
    app.page.context.grant_permissions(['clipboard-read', 'clipboard-write'])
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => {
      const l7 = tx.find('lodges', (l) => String(l.number) === '8'); tx.update('lodges', l7.id, { status: 'Σε αργία' }); }); }""")
    app.go('/letters/new').fill(subject='Θέμα που γράφτηκε', body='Κείμενο που γράφτηκε')
    app.page.fill('[name=recipient_name]', 'Παραλήπτης Χ')
    app.page.click('#lodgeNosBtn')
    app.page.wait_for_selector('dialog.lodgenos[open]')
    lines = app.page.locator('.lodgenos .ln-line').all_inner_texts()
    assert "ΑΤΛΑΣ υπ.'αριθμ 118" in lines and "ΠΑΛΑΙΩΝ ΠΑΤΡΩΝ ΓΕΡΜΑΝΟΣ υπ.'αριθμ 1" == lines[0]
    nums = [l.rsplit(' ', 1)[1] for l in lines]
    ints = [int(n) for n in nums if n.isdigit()]
    assert ints == sorted(ints) and all(n.isdigit() for n in nums[:len(ints)])
    assert not any(n in ('8', '52', '62', '88', '109') for n in nums)  # σε αργία / ανενεργές
    assert len(lines) == 83 - 1
    # αναζήτηση: όνομα (χωρίς τόνους/πεζά) και αριθμός
    app.page.fill('.lodgenos .ln-q', 'ατλας')
    assert app.page.locator('.lodgenos .ln-list li:visible').all_inner_texts()[0].startswith("ΑΤΛΑΣ υπ.'αριθμ 118")
    assert app.page.locator('.lodgenos .ln-list li:visible').count() == 1
    app.page.fill('.lodgenos .ln-q', '118')
    assert app.page.locator('.lodgenos .ln-list li:visible').count() == 1
    # αντιγραφή μίας γραμμής
    app.page.locator('.lodgenos .ln-list li:visible button').first.click()
    app.page.wait_for_selector('.lodgenos .ln-ok.ok:has-text("Αντιγράφηκε")')
    assert app.page.evaluate('() => navigator.clipboard.readText()') == "ΑΤΛΑΣ υπ.'αριθμ 118"
    # αντιγραφή όλων: ολόκληρη η λίστα, μία ανά γραμμή (και με ενεργή αναζήτηση)
    app.page.click('.lodgenos [data-ln=all]')
    app.page.wait_for_selector('.lodgenos .ln-ok.ok:has-text("82 Στοές")')
    assert app.page.evaluate('() => navigator.clipboard.readText()') == '\n'.join(lines)
    app.page.click('.lodgenos [data-ln=close]')
    app.page.wait_for_selector('dialog.lodgenos', state='detached')
    assert app.page.input_value('[name=subject]') == 'Θέμα που γράφτηκε' and app.page.input_value('[name=body]') == 'Κείμενο που γράφτηκε'
    assert app.page.input_value('[name=recipient_name]') == 'Παραλήπτης Χ'
    assert app.page.url.endswith('#/letters/new')
    # κινητό: το παράθυρο χωρά στην οθόνη, χωρίς οριζόντια κύλιση
    app.page.set_viewport_size({'width': 375, 'height': 700})
    app.page.click('#lodgeNosBtn')
    app.page.wait_for_selector('dialog.lodgenos[open]')
    box = app.page.locator('dialog.lodgenos').bounding_box()
    assert box['x'] >= 0 and box['x'] + box['width'] <= 375 and box['height'] <= 700
    assert app.page.evaluate("() => { const l = document.querySelector('.lodgenos .ln-list'); return l.scrollWidth <= l.clientWidth + 1; }")
    app.page.keyboard.press('Escape')
    app.page.wait_for_selector('dialog.lodgenos', state='detached')
    assert app.page.input_value('[name=subject]') == 'Θέμα που γράφτηκε'


def test_letter_edit_lodge_numbers_button(app):
    # «ℹ ΣΤΟΕΣ ΑΡ» και στην Επεξεργασία επιστολής (πορτοκαλί κουμπί)· τα στοιχεία της φόρμας μένουν ίδια
    app.connect_local()
    app.go('/letters/new').fill(subject='Αρχικό θέμα', body='Αρχικό κείμενο').click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    app.go('/letters/1/edit')
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('#lodgeNosBtn')).backgroundColor") == 'rgb(242, 140, 27)'
    app.page.fill('[name=subject]', 'Αλλαγμένο θέμα')
    app.page.click('#lodgeNosBtn')
    app.page.wait_for_selector('dialog.lodgenos[open]')
    assert "ΑΤΛΑΣ υπ.'αριθμ 118" in app.page.locator('.lodgenos .ln-line').all_inner_texts()
    app.page.click('.lodgenos [data-ln=close]')
    app.page.wait_for_selector('dialog.lodgenos', state='detached')
    assert app.page.input_value('[name=subject]') == 'Αλλαγμένο θέμα' and app.page.input_value('[name=body]') == 'Αρχικό κείμενο'
    assert app.page.url.endswith('#/letters/1/edit')


def test_letter_page_mode_a4(app):
    # «📄 Σελιδοποίηση εγγράφου»: μακρύ κείμενο → Συνεχόμενο (ένα φύλλο, σμίκρυνση) ή Σελιδοποίηση Α4 (σελίδες) σε οθόνη, εκτύπωση, PDF
    app.connect_local()
    long = '\n\n'.join(f'Παράγραφος {i}: ' + 'Αγαπητοί Αδελφοί, η Μεγάλη Γραμματεία σας ενημερώνει για τις εργασίες. ' * 6 for i in range(1, 19))
    app.go('/letters/new').fill(subject='Μακροσκελής επιστολή', body=long)
    app.click('👁 Προεπισκόπηση')
    app.page.wait_for_selector('.pm-note:has-text("ξεπερνά τη μία σελίδα")')
    app.page.click('#lf label:has([name=page_mode][value=a4])')
    app.page.wait_for_selector('#pv .paper.paged .sheet')
    app.page.wait_for_selector('.pm-note:has-text("Σελιδοποίηση Α4")')
    assert app.page.locator('#pv .sheet').count() >= 2
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    app.page.wait_for_selector('.print-area .paper.paged .sheet')
    import json as _j
    n = app.page.locator('.print-area .sheet').count()
    assert n >= 2 and app.page.locator('.print-area .sheet').last.locator('.sigrow').count() == 1
    assert f'Σελίδα {n} από {n}' in app.text('.print-area') and 'Αρ. Πρωτ. 20545' in app.text('.print-area')
    # κάθε φύλλο χωρά: τίποτα δεν κόβεται
    assert app.page.evaluate("() => [...document.querySelectorAll('.sheet-in')].every((b) => b.scrollHeight <= b.clientHeight + 1)")
    full = re.sub(r'\s+', ' ', app.page.evaluate("() => [...document.querySelectorAll('.print-area .sheet .body')].map((b) => b.textContent).join(' ')"))
    assert 'Παράγραφος 1:' in full and 'Παράγραφος 18:' in full and full.count('Αγαπητοί Αδελφοί') == 18 * 6
    # εκτύπωση: όσες σελίδες και τα φύλλα
    app.page.emulate_media(media='print')
    pdf = app.page.pdf(format='A4', print_background=True)
    app.page.emulate_media(media='screen')
    pages = pdf.count(b'/Type /Page\n') + pdf.count(b'/Type /Page ') + pdf.count(b'/Type/Page\n') + pdf.count(b'/Type/Page/') + pdf.count(b'/Type /Page/')
    assert pages == n, (pages, n)
    # PDF για Drive / email: μία σελίδα ανά φύλλο
    cnt = app.page.evaluate("""async () => { const { paperPdf } = await import('./core/pdf.js');
      const b = await paperPdf(document.querySelector('.print-area .paper'), { title: 't' });
      const t = new TextDecoder('latin1').decode(new Uint8Array(await b.arrayBuffer())); return (t.match(/\\/Type\\s*\\/Page[^s]/g) || []).length; }""")
    assert cnt == n, (cnt, n)
    assert _j.loads(app.page.evaluate("() => localStorage.length >= 0 ? '1' : '0'")) == 1
    # επιστροφή σε Συνεχόμενο από την οθόνη αποστολής → ένα φύλλο
    app.page.click('.pm-view label:has([name=page_mode][value=continuous])')
    app.page.wait_for_selector('.print-area .paper:not(.paged)')
    app.wait_saved()
    assert app.page.locator('.print-area .sheet').count() == 0
    app.page.wait_for_selector('.pm-note:has-text("ξεπερνά τη μία σελίδα")')
    assert not app.errors, app.errors


def test_decree_epeteirida_and_members(app):
    app.connect_local()
    add_member(app)
    assert 'Βρέθηκε 1 μέλος' in app.text()
    app.go('/letters/new').fill(subject='Πρώτη', body='x').click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    app.go('/decrees/new')
    assert '513/' in app.text()
    app.fill(matter='διορισμού Μεγάλων Αξιωματικών')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.pick('.registry-search', 'Παπαδ')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/1')
    t = app.text()  # κάθε Διάταγμα παίρνει αριθμό πρωτοκόλλου με την έκδοση (ενιαίο πρωτόκολλο με τις Επιστολές)
    assert 'υπ’ αριθμ. 513/' in t and 'Αρ. Πρωτ.: 20546' in t and 'και με αριθμ. πρωτ. 20546' in app.text('.dec-no')
    app.click('✅ Έτοιμο: απόδοση αρ. πρωτοκόλλου')
    app.page.wait_for_selector('text=Το Διάταγμα είναι έτοιμο')
    assert 'Αρ. Πρωτ.: 20546' in app.text()
    body = app.text('.decbody')
    assert app.page.locator('.decbody [aria-label="ΔΙΟΡΙΖΟΜΕΝ"]').count() >= 1  # «ΔΙΟΡΙΖΟΜΕΝ» ως καλλιγραφική εικόνα
    for s in ['ΜΕΓΑΝ ΓΡΑΜΜΑΤΕΑ', 'τον Λίαν Σεβάσμιον Αδελφόν', 'Γεώργιον Παπαδόπουλον', 'λαβόντες υπ’ όψιν τας διατάξεις του Κανόνος 22']:
        assert s in body, s
    app.go('/epeteirida')
    assert 'Μέγας Γραμματεύς' in app.text() and '513/' in app.text()
    assert app.page.locator('tbody tr').first.locator('td').nth(2).inner_text() == '23'  # τάξη προβαδίσματος
    pr = app.page.evaluate("async () => { const m = await import('./modules/decree-catalog.js'); return [m.PRECEDENCE.length, m.PRECEDENCE[22], m.precedenceOf('Μέγας Γραμματεύς'), m.precedenceOf('Πρώην Μέγας Γραμματεύς'), m.precedenceOf('Μέγας Θησαυροφύλαξ'), m.precedenceOf('Μέγας Στεγαστής'), m.precedenceOf('Πρώην Μέγας Στεγαστής')]; }")
    assert pr == [67, 'Μέγας Γραμματεύς', 23, 24, 29, 66, 67]
    # ΕΥΑΡΕΣΤΟΥΜΕΘΑ: σταθερό κείμενο, χωρίς Επετηρίδα
    app.go('/decrees/new?action=service_award')
    assert 'Τάξις και προβάδισμα των μελών' in app.text()
    app.pick('.registry-search', 'Παπαδ')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/2')
    assert 'υπ’ αριθ. 514/' in app.text() and 'την Τάξιν του Μεγάλου Διδασκάλου' in app.text('.decbody')
    # αναζήτηση μέλους ανά κινητό και Στοά
    app.go('/members?field=mobile&q=6944 123')
    assert 'Βρέθηκε 1 μέλος' in app.text()
    app.go('/members?field=lodge&q=3')
    assert 'Βρέθηκε 1 μέλος' in app.text()


def test_lodges_provinces_directory(app):
    app.connect_local()
    app.go('/provinces/edit/1').fill(secretary_name='Κωνσταντίνος Καρμάλης', secretary_email='gs.ath@example.com', master_name='Γεώργιος Αθηναίος', master_email='gm.ath@example.com')
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    app.go('/lodges/edit/3').fill(provincial='ΕπΜΣτ. Αθηνών', email='parthenon@example.com', ritual='Emulation', meeting_place='Ερεσού 38')
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    app.go('/directory')
    t = app.text()
    for s in ['Κωνσταντίνος Καρμάλης', 'gs.ath@example.com', 'gm.ath@example.com', 'parthenon@example.com', 'Emulation']:
        assert s in t, s
    # «Επιστολή προς…» από τον Κατάλογο
    app.page.locator('a[href*="to_email=gm.ath%40example.com"]').first.click()
    app.page.wait_for_selector('#lf')
    assert app.page.input_value('[name=recipient_email]') == 'gm.ath@example.com'+', athens.secretary@nglgreece.gr, piraeus.secretary@nglgreece.gr, ionian.secretary@nglgreece.gr, nglgr.prov.cent.north@gmail.com, secretary.pr.pwg.nglgreece@gmail.com'  # + σταθεροί παραλήπτες νέας επιστολής
    # Excel Στοών
    app.go('/lodges')
    with app.page.expect_download() as d:
        app.click('⬇ Excel')
    assert d.value.suggested_filename == 'EMSTE_SYMBOLIKES_STOES.xlsx'
    # διπλός αριθμός Στοάς απορρίπτεται
    app.go('/lodges/new').fill(number='3', name='ΔΟΚΙΜΗ')
    app.click('💾 Αποθήκευση')
    app.page.wait_for_selector('.toast.error')
    assert 'Υπάρχει ήδη Στοά με αριθμό 3' in app.text('#toasts')
    app.errors.clear()


def test_visits_reps_and_mails(app):
    app.connect_local()
    # χωρίς τον Πίνακα Εγκαταστάσεων 2026–2027, ώστε να ελεγχθεί μία μόνο επίσκεψη
    app.page.evaluate("async () => { const m = await import('./core/store.js'); await m.db.save('x', (tx) => tx.replace('visits', [])); }")
    app.go('/lodges/edit/3').fill(provincial='ΕπΜΣτ. Αθηνών', meeting_place='Τεκτονικόν Μέγαρον Αθηνών')
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    app.go('/reps/new').fill(name='Ιωάννης', surname='Εκπρόσωπος', office='Μέγας Καγκελάριος', email='rep@example.com')
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    d = (date.today() + timedelta(days=10)).strftime('%d/%m/%Y')
    app.go('/visits/import').fill(text=f'Σάββατο {d} Σ.Σ. Παρθενών Υπ\' Αρ 3\nάκυρη γραμμή')
    app.click('Εισαγωγή')
    app.page.wait_for_selector('.toast.error')
    app.errors.clear()
    app.go('/visits')
    assert 'Τεκτονικόν Μέγαρον Αθηνών' in app.text() and 'Χωρίς εκπρόσωπο' in app.text()
    app.page.locator('.vlodge a').first.click()
    app.page.wait_for_selector('#vf')
    rid = app.page.locator('[name=rep_id] option', has_text='Εκπρόσωπος').first.get_attribute('value')
    app.page.select_option('[name=rep_id]', rid)
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    app.go('/visits')
    app.click('✉ Μόνο εκπρόσωπος')
    app.page.wait_for_selector('#cf')
    assert app.page.input_value('[name=to]') == 'rep@example.com'
    assert 'Λίαν Σεβάσμιε Αδελφέ' in app.page.input_value('[name=body]')
    with app.page.expect_download() as dl:
        app.click('📅 Λήψη')
    assert dl.value.suggested_filename == 'egkatastasi-3.ics'
    app.click('✓ Σημείωση ως σταλμένο')
    app.page.wait_for_url('**/#/visits')
    assert 'Εκπρόσωπος ενημερώθηκε' in app.text()
    app.go('/visits/publish?prov=' + 'ΕπΜΣτ. Αθηνών')
    assert 'athens.secretary@nglgreece.gr' in app.text()
    app.click('Email προς Επαρχιακό Γραμματέα')
    app.page.wait_for_selector('#cf')
    assert 'Λίαν Σεβάσμιος Αδ. Ιωάννης Εκπρόσωπος' in app.page.input_value('[name=body]')
    app.go('/visits/report')
    assert 'Πρόγραμμα Επισκέψεων στις Στοές' in app.text()


def test_namedays_greetings(app):
    app.connect_local()
    add_member(app, surname='Εορτάζων', first='Νικόλαος', email='nik@example.com')
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => { tx.setting('gm_email', 'gm@example.com'); tx.setting('greet_cc_rules', 'piraeus.secretary@nglgreece.gr => extra@example.com\\npiraeus.secretary@nglgreece.gr => cc: vis@example.com\\nnone@example.com => never@example.com'); }); }")
    app.go('/namedays/calendar?q=νικολαος')
    assert 'Νικόλαος' in app.text()
    y = date.today().year
    app.go(f'/namedays?frm={y}-01-01&to={y}-12-31')
    assert 'Εορτάζων' in app.text()
    app.page.locator('input[name=k]').first.check()
    app.click('✉ Ευχές στους επιλεγμένους')
    app.page.wait_for_selector('#gBody')
    sample = app.text('#sample')
    assert 'ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ' in sample and 'Αγαπημένε μου Νικόλαε,' in sample and 'Νικόλαος Εορτάζων' in sample
    MG = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου']
    t = date.today()
    assert f'Αθήνα, {t.day} {MG[t.month - 1]} {t.year}' in sample and 'για την ονομαστική σου εορτή. Χρόνια πολλά!' in sample and '{' not in sample and '[b]' not in sample
    # Α΄ πρόσωπο: ο Μέγας Διδάσκαλος απευθύνεται ο ίδιος στον εορτάζοντα και υπογράφει (όχι «σας μεταφέρω τις ευχές του…» από τον Μ. Γραμματέα)
    assert 'σου στέλνω τις πιο θερμές μου ευχές' in sample and 'Σου εύχομαι από καρδιάς' in sample and 'στο έργο σου' in sample and ' σας ' not in sample.split('Αγαπημένε')[1] and 'Σας μεταφέρω' not in sample and 'Εύχεται' not in sample and 'Σκιαδόπουλος' not in sample
    assert sample.rstrip().endswith('Μέγας Διδάσκαλος') and 'Με αδελφική αγάπη,' in sample and 'Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ' in sample
    assert 'Ευχές του Μεγάλου Διδασκάλου για την ονομαστική σου εορτή' in app.page.input_value('#gSubj')
    assert app.page.locator('#sample b', has_text='Σεβτ. Αδ. Ιωάννης Μπενετάτος').count() == 1 and app.page.locator('.richbar').count() == 1
    # όπου ίσχυε το προηγούμενο αρχικό κείμενο μπαίνει το νέο· ένα προσαρμοσμένο κείμενο δεν πειράζεται
    mig = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = db.migrations.find((x) => x.id === 'greet-first-name-vocative-2026-12');
      const run = async (body) => { let out; await db.save('x', async (tx) => { tx.setting('greet_body', body); await m.fn(tx); out = tx.setting('greet_body'); }); return out; };
      const prev = 'Προς: {Τίτλος} {Όνομα} {Επώνυμο}\\n\\nΑθήνα, {Σήμερα}\\n\\nΑγαπητέ {Προσφώνηση},\\n\\n{Αναφορά Εορτής}\\n\\nΣας μεταφέρω, με ιδιαίτερη χαρά, τις θερμότερες ευχές του [b]Σεβτ. Αδ. Ιωάννη Μπενετάτου[/b], Μεγάλου Διδασκάλου της Εθνικής Μεγάλης Στοάς της Ελλάδος, για την ονομαστική σας εορτή της {Ημερομηνία Εορτής}.\\n\\nΕύχεται από καρδιάς υγεία, χαρά, οικογενειακή ευτυχία και κάθε καλό στη ζωή και στο έργο σας.\\n\\nΜε αφοσίωση και εκτίμηση,\\n\\nΠσεβ. Αδ. Δημήτριος Σκιαδόπουλος\\nΜέγας Γραμματεύς';
      const a = await run(prev), b = await run('Δικό μου κείμενο {Σήμερα}'); await run(a); return [a.includes('Αγαπημένε μου {Κλητική},') && a.includes('σου στέλνω τις πιο θερμές μου ευχές') && a.endsWith('Μέγας Διδάσκαλος'), b]; }""")
    assert mig == [True, 'Δικό μου κείμενο {Σήμερα}'], mig
    # Επετηρίδα: υπερισχύει στον τίτλο/προσφώνηση και στη γραφή του ονόματος
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.surname === 'Εορτάζων');"
                      " await db.save('x', (tx) => tx.insert('epeteirida', { member_id: m.id, honorific: 'Πανσεβάσμιος', full_name: 'ΕΟΡΤΑΖΩΝ Νικόλαος' })); }")
    app.go('/namedays')
    app.go('/namedays/greet')
    app.page.wait_for_selector('#gBody')
    sample = app.text('#sample')
    assert 'Πσεβ. Αδ. Νικόλαος ΕΟΡΤΑΖΩΝ' in sample and 'Αγαπημένε μου Νικόλαε,' in sample, sample[:300]
    acc = app.page.evaluate("async () => { const m = await import('./modules/namedays.js'); return [m.accentName('Λουκας'), m.accentName('ΛΟΥΚΑΣ'), m.accentName('Ιωαννης-Γεωργιος'), m.accentName('Δομεστιχος'), m.accentName('Αγαπητος')]; }")
    assert acc == ['Λουκάς', 'ΛΟΥΚΑΣ', 'Ιωάννης-Γεώργιος', 'Δομεστιχος', 'Αγαπητός'], acc
    nd = app.page.evaluate("async () => (await import('./core/store.js')).db.all('namedays').find((x) => x.name_key === 'αγαπητοσ').name")
    assert nd == 'Αγαπητός', nd  # το εορτολόγιο με τόνους
    # προεπισκόπηση + άμεση αποστολή από info@ (Gmail API) με την πλακέτα
    assert 'Από: info@nglgreece.gr' in sample and 'Προς: nik@example.com' in sample and 'Κοιν.: gm@example.com, vis@example.com' in sample and 'Bcc: piraeus.secretary@nglgreece.gr, extra@example.com' in sample and 'never@example.com' not in sample
    subj = app.page.locator('#sample').inner_text()
    assert 'Θέμα: Πσεβ. Αδ. Νικόλαος ΕΟΡΤΑΖΩΝ - Ευχές του Μεγάλου Διδασκάλου για την ονομαστική σου εορτή' in subj, subj[:300]
    app.page.click('[data-act=preview]')
    app.page.wait_for_selector('.gprev-box')
    assert 'όπως θα φτάσει στον Νικόλαος' in app.page.inner_text('.gprev-bar') and 'Ιωάννης Μπενετάτος' in app.page.inner_text('.gprev-box')
    app.page.click('.gprev [data-x]')
    assert app.page.locator('.gprev').count() == 0
    sent = []

    def gmail(route, request):
        if request.url.endswith('/profile'):
            return route.fulfill(json={'emailAddress': 'info@nglgreece.gr'})
        sent.append(json.loads(request.post_data or '{}'))
        return route.fulfill(json={'id': 'm-1'})
    app.page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_FAKE, content_type='text/javascript'))
    app.page.route('https://gmail.googleapis.com/**', gmail)
    app.page.on('dialog', lambda d: d.accept())
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => tx.setting('google_client_id', 'test.apps.googleusercontent.com')); }")
    app.page.click('[data-act=send]')
    app.page.wait_for_selector('.send-preview')  # προεπισκόπηση πριν την αποστολή
    assert 'info@nglgreece.gr' in preview_text(app) and 'nik@example.com' in preview_text(app)
    app.page.click('.send-preview [data-yes]')
    app.page.wait_for_selector('text=Στάλθηκε και καταχωρίστηκε', timeout=30000)
    raw = sent[0]['raw']
    mime = base64.urlsafe_b64decode(raw + '=' * (-len(raw) % 4)).decode()
    html = base64.b64decode(mime.split('Content-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0].replace('\r\n', '')).decode()
    assert 'From: info@nglgreece.gr' in mime and 'To: nik@example.com' in mime and 'Cc: gm@example.com, vis@example.com' in mime and 'Bcc: piraeus.secretary@nglgreece.gr, extra@example.com' in mime and 'ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ' in html and 'Ιωάννης Μπενετάτος</b>' in html and 'Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ' in html and html.count('cid:') == 2 and 'cid:nglg-greet-emblem' in html and 'Content-ID: <nglg-greet-emblem>' in mime and 'cid:nglg-gm-signature' in html and 'Content-ID: <nglg-gm-signature>' in mime and 'data-dfile' not in html
    app.wait_saved()
    app.go(f'/namedays?frm={y}-01-01&to={y}-12-31')
    assert '✓ Ευχές' in app.text()
    app.go('/namedays/report')
    assert 'ΕΟΡΤΑΖΩΝ Νικόλαος' in app.text()  # όπως στην Επετηρίδα


def test_projects_with_files(app, tmp_path):
    app.connect_local()
    app.go('/projects/new').fill(title='Ίδρυση Σ.Σ. «Δοκιμή»')
    app.click('Δημιουργία')
    app.page.wait_for_url('**/#/projects/1')
    img = tmp_path / 'foto.png'
    img.write_bytes(PNG)
    app.page.set_input_files('#filesIn', str(img))
    app.click('+ Φωτογραφίες / PDF')
    app.page.wait_for_selector('text=Ανέβηκαν 1 αρχεία')
    app.page.wait_for_function("() => [...document.querySelectorAll('img[data-file]')].some(i => i.src.startsWith('blob:') && i.naturalWidth === 2)")
    bad = tmp_path / 'kako.exe'
    bad.write_bytes(b'MZ....')
    app.page.set_input_files('#filesIn', str(bad))
    app.click('+ Φωτογραφίες / PDF')
    app.page.wait_for_selector('.toast.error')
    app.errors.clear()
    app.page.fill('#logf [name=text]', 'Συνάντηση ιδρυτικών μελών')
    app.page.locator('#logf button').click()
    app.page.wait_for_selector('text=Συνάντηση ιδρυτικών μελών')
    app.click('Διαγραφή')
    app.page.wait_for_url('**/#/projects')
    assert 'Δεν υπάρχουν ακόμη πρότζεκτ' in app.text()


def test_settings_and_database(app):
    app.connect_local()
    app.go('/settings').fill(mail_from_general='λάθος')
    app.click('💾 Αποθήκευση ρυθμίσεων')
    app.page.wait_for_selector('.toast.error')
    app.errors.clear()
    app.go('/settings').fill(closing='Με εγκάρδιους αδελφικούς χαιρετισμούς,', protocol_start='30000')
    app.click('💾 Αποθήκευση ρυθμίσεων')
    app.wait_saved()
    app.go('/letters/new').fill(subject='Θέμα', body='Κείμενο')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    assert 'Αρ. Πρωτ.: 30000' in app.text() and 'Με εγκάρδιους αδελφικούς χαιρετισμούς,' in app.text()
    app.go('/database/protocol')
    assert '30000\tΕπιστολή' in app.text()
    app.go('/database/lodges?q=paix')
    assert 'LA PAIX' in app.text()
    app.go('/database/lodges/3').fill(notes='σημείωση από τη Βάση')
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    app.go('/lodges/edit/3')
    assert app.page.input_value('[name=notes]') == 'σημείωση από τη Βάση'


def old_backup():
    # Αντίγραφο της παλιάς εφαρμογής (Render): μορφή nglg-backup/1
    t = lambda cols, rows: {'columns': cols, 'rows': rows}
    data = {'format': 'nglg-backup/1', 'tables': {
        'settings': t(['key', 'value'], [['closing', 'Με αδελφικούς χαιρετισμούς,'], ['drive_refresh_token', 'SECRET'], ['greet_bcc_self', 'me@example.com']]),
        'users': t(['email', 'role'], [['x@example.com', 'admin']]),
        'member_registry': t(['id', 'registry_no', 'surname', 'first_name', 'email', 'mobile', 'active'], [[7, 1001, 'Παλαιός', 'Αθανάσιος', 'old@example.com', '6900000000', 1]]),
        'member_lodges': t(['id', 'member_id', 'seq', 'lodge_name', 'lodge_number', 'member_status'], [[1, 7, 1, 'ΑΚΡΟΠΟΛΙΣ', '2', '1. ΤΑΚΤΙΚΟ']]),
        'letters': t(['id', 'protocol_seq', 'protocol_year', 'protocol_no', 'letter_date', 'subject', 'body', 'recipient_name', 'recipient_email', 'status', 'signer'],
                     [[5, 20600, 2026, '20.600_26_Επιστολή_Παλιά', '2026-09-01', 'Παλιά', 'Κείμενο', '', '', 'ready', 'dimitrios']]),
        'projects': t(['id', 'title', 'ptype', 'status', 'cover_file'], [[1, 'Παλιό πρότζεκτ', 'lodge', 'active', None]]),
        'project_files': t(['id', 'project_id', 'kind', 'name', 'stored_name', 'content_type', 'size'], [[1, 1, 'image', 'foto.png', 'abc.png', 'image/png', len(PNG)]]),
        'project_blobs': t(['stored_name', 'data'], [['abc.png', {'$b64': base64.b64encode(PNG).decode()}]]),
    }}
    return gzip.compress(json.dumps(data, ensure_ascii=False).encode())


def test_import_old_backup_and_visits_payload(app, tmp_path):
    app.connect_local()
    f = tmp_path / 'nglg-backup-2026-10-06.json.gz'
    f.write_bytes(old_backup())
    app.go('/database/backup')
    app.page.set_input_files('[name=file]', str(f))
    app.page.locator('#imf button').click()
    app.page.wait_for_selector('text=Η μεταφορά ολοκληρώθηκε')
    assert '1 αρχεία πρότζεκτ' in app.text()
    app.go('/letters/new').fill(subject='Μετά τη μεταφορά', body='x')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_selector('.paper')
    assert 'Αρ. Πρωτ.: 20601' in app.text()  # η αρίθμηση συνεχίζει από τα παλιά
    app.go('/members?field=all&q=Παλαιός')
    assert 'Βρέθηκε 1 μέλος' in app.text() and 'ΑΚΡΟΠΟΛΙΣ' in app.text()
    app.go('/projects/1')
    app.page.wait_for_function("() => [...document.querySelectorAll('img[data-file]')].some(i => i.naturalWidth === 2)")
    has_secret = app.page.evaluate("async () => { const m = await import('./core/store.js'); return JSON.stringify(m.db.settings).includes('SECRET'); }")
    assert not has_secret
    # «Επιστολές Γραμματείας» (nglg-lodge-visits/1)
    p = tmp_path / 'episkepseis.json'
    p.write_text(json.dumps({'format': 'nglg-lodge-visits/1', 'provinces': [{'short': 'ΕπΜΣτ. Αθηνών', 'secretaryName': 'Κωνσταντίνος Ι. Καρμάλης'}],
                             'reps': [{'ext_id': 'r1', 'name': 'Πέτρος', 'surname': 'Αντιπρόσωπος', 'email': 'p@example.com'}],
                             'visits': [{'ext_id': 'v1', 'date': (date.today() + timedelta(days=5)).isoformat(), 'lodge': 'ΑΚΡΟΠΟΛΙΣ', 'number': '2', 'repId': 'r1'}]}, ensure_ascii=False), encoding='utf-8')
    app.go('/database/backup')
    app.page.set_input_files('[name=file]', str(p))
    app.page.locator('#imf button').click()
    app.page.wait_for_selector('text=Επισκέψεις: 1 νέες')
    app.go('/visits')
    assert 'ΑΚΡΟΠΟΛΙΣ' in app.text() and 'Αντιπρόσωπος' in app.text()
    app.go('/directory')
    assert 'Κωνσταντίνος Ι. Καρμάλης' in app.text()


def connect_github(app, gh, token='good-token'):
    app.page.route('https://api.github.com/**', gh.handle)
    app.page.goto(app.base)
    app.page.fill('[name=repo]', 'webappngdsib/nglg-grammateia-data')
    app.page.fill('[name=token]', token)
    app.page.locator('#ghForm button').click()


def test_moved_data_repo_old_name_maps_to_new(app):
    # το αποθετήριο δεδομένων μεταφέρθηκε: παλιό όνομα (αποθηκευμένο/πρόσκληση) → webappngdsib
    gh, urls = MockGitHub(), []
    def h(route, request):
        urls.append(request.url)
        return gh.handle(route, request)
    app.page.route('https://api.github.com/**', h)
    app.page.goto(app.base)
    app.page.fill('[name=repo]', 'NGLG-GSEC/nglg-grammateia-data')
    app.page.fill('[name=token]', 'good-token')
    app.page.locator('#ghForm button').click()
    app.page.wait_for_function("() => (localStorage.getItem('nglg-connection')||'').includes('token')")
    repo_urls = [u for u in urls if '/repos/' in u]
    assert repo_urls and all('/repos/webappngdsib/nglg-grammateia-data' in u for u in repo_urls), repo_urls


def test_github_storage_and_concurrent_edits(app):
    gh = MockGitHub()
    connect_github(app, gh)
    app.page.wait_for_selector('.dash')
    assert gh.files()['README.md'].startswith('# Δεδομένα'.encode())
    assert len(gh.read_json('data/lodges.json')) == 87 and 'data/settings.json' in gh.files()
    app.go('/letters/new').fill(subject='Από τον Δημήτρη', body='x')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    letters = gh.read_json('data/letters.json')
    assert letters[0]['protocol_no'] == '20545' and any(c['message'].startswith('Νέα Επιστολή') for c in gh.commits.values())  # (μπορεί να ακολουθούν αυτόματες ενημερώσεις)
    # Ο Νικόλαος (άλλη συσκευή) καταχωρίζει επιστολή στο μεταξύ
    other = letters + [{**letters[0], 'id': 2, 'protocol_seq': 20546, 'protocol_no': '20546', 'subject': 'Από τον Νικόλαο'}]
    gh.external_commit('data/letters.json', '[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False) for r in other) + '\n]\n')
    app.go('/letters/new').fill(subject='Δεύτερη του Δημήτρη', body='y')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/3')
    nos = [l['protocol_no'][:7] for l in gh.read_json('data/letters.json')]
    assert nos == ['20545', '20546', '20547'], nos  # χωρίς διπλό αριθμό, χωρίς απώλεια της αλλαγής του άλλου
    # ξαναφόρτωση: τα δεδομένα έρχονται από το GitHub
    app.page.reload()
    app.page.wait_for_selector('main h1')
    app.go('/letters')
    assert 'Από τον Νικόλαο' in app.text() and 'Δεύτερη του Δημήτρη' in app.text()
    # αρχείο πρότζεκτ → files/projects/… στο αποθετήριο
    app.go('/projects/new').fill(title='Π')
    app.click('Δημιουργία')
    app.page.wait_for_url('**/#/projects/1')
    app.page.set_input_files('#filesIn', files=[{'name': 'a.png', 'mimeType': 'image/png', 'buffer': PNG}])
    app.click('+ Φωτογραφίες / PDF')
    app.page.wait_for_selector('text=Ανέβηκαν 1 αρχεία')
    assert any(p.startswith('files/projects/') and v == PNG for p, v in gh.files().items())


def test_github_errors(app):
    connect_github(app, MockGitHub(), token='wrong')
    app.page.wait_for_selector('text=δεν είναι έγκυρος')
    app.errors.clear()
    connect_github(app, MockGitHub(private=False))
    app.page.wait_for_selector('text=είναι δημόσιο')
    app.errors.clear()
    # αποθετήριο που δεν φαίνεται: διάγνωση λογαριασμού και οδηγίες εισόδου από αυτή τη συσκευή
    connect_github(app, MockGitHub(visible=False, login='dskiad-gh'))
    app.page.wait_for_selector('text=Πώς να μπείτε από αυτή τη συσκευή')
    t = app.text()
    assert 'λογαριασμό GitHub «dskiad-gh»' in t and 'Πρόσκληση χρήστη' in t and 'Να μένω συνδεδεμένος' in t, t
    assert app.page.locator('a[href*="personal-access-tokens/new"][href*="target_name=webappngdsib"]').count() == 1
    app.errors.clear()
    connect_github(app, MockGitHub(visible=False, login='webappngdsib', token='github_pat_x'), token='github_pat_x')
    app.page.wait_for_selector('text=δεν του δόθηκε πρόσβαση')
    app.errors.clear()
    connect_github(app, MockGitHub(visible=False, scopes='read:user'))
    app.page.wait_for_selector('text=δεν έχει το δικαίωμα «repo»')
    app.errors.clear()


def test_portal_and_old_links(browser, base_url):
    ctx = browser.new_context()
    page = ctx.new_page()
    page.goto(base_url + '#/portal')  # η Πύλη ανοίγει και χωρίς σύνδεση
    page.wait_for_selector('text=Πύλη Μεγάλης Γραμματείας')
    for s in ['Ψηφιακό Έντυπο Διατάγματος', 'Τεκτονικές Ομιλίες', 'Φόρμες εγγραφής', 'Bear Bell Ritual', 'Μέγας Καγκελάριος', 'ΣΓΥ · Ροή Συνεδρίασης & Αναφορά Μεγάλου Γραμματέως']:
        assert page.get_by_text(s).count(), s
    assert (ROOT / 'diatagma' / 'index.html').exists() and page.locator('a[href="diatagma/"]').count()
    gc = page.locator('a.portal-card[href="grand-communication-2026/"]')  # Μεγάλη Σύνοδος 19/12/2026, σε νέα καρτέλα
    assert gc.count() == 1 and gc.get_attribute('target') == '_blank'
    page.goto(base_url + 'grand-communication-2026/')  # Επίσημο Πρόγραμμα Φιλοξενίας, 5 γλώσσες
    assert '19 Δεκεμβρίου 2026' in page.locator('main.card').inner_text()
    page.goto(base_url + 'grand-communication-2026/#en')
    page.wait_for_function("document.documentElement.lang === 'en'")
    assert 'Official Hospitality Programme' in page.title() and 'Saturday 19 December 2026' in page.locator('main.card').inner_text()
    page.goto(base_url + 'app/#/letters')  # παλιοί σύνδεσμοι …/app/#/… → κεντρική διεύθυνση
    page.wait_for_url(base_url + '#/connect')
    assert page.url.startswith(base_url + '#/')
    ctx.close()


@pytest.mark.parametrize('path', ['/', '/letters/new', '/decrees/new', '/members', '/directory', '/visits', '/namedays', '/projects', '/database', '/settings', '/members/new', '/members/diplomas', '/visits/decisions', '/declarations', '/epeteirida/pinakas', '/templates', '/lodge-portal'])
def test_mobile_no_horizontal_scroll(browser, base_url, path):
    ctx = browser.new_context(viewport={'width': 390, 'height': 800})
    page = ctx.new_page()
    page.goto(base_url)
    page.get_by_text('Δοκιμή σε αυτή τη συσκευή').click()
    page.wait_for_selector('.dash')
    page.goto(base_url + '#' + path)
    page.wait_for_selector('main h1')
    page.wait_for_timeout(200)
    assert page.evaluate('document.documentElement.scrollWidth') <= 390, path
    ctx.close()


@pytest.mark.parametrize('fmt', ['env', 'env_quoted', 'json_object', 'json_list'])
def test_import_member_registry_from_render_env(app, tmp_path, fmt):
    # Render → Environment → Export (.env): το Μητρώο στις μεταβλητές MEMBER_REGISTRY_SEED_000…, μαζί με άσχετους κωδικούς
    members = {'members': [
        {'registry_no': 1201, 'surname': 'Σπόρος', 'first_name': 'Αλέξανδρος', 'email': 'a@example.com', 'mobile': '6900000001', 'active': True,
         'lodges': [{'seq': 1, 'name': 'ΠΑΡΘΕΝΩΝ', 'number': '3', 'status': '1. ΤΑΚΤΙΚΟ'}]},
        {'registry_no': 1202, 'surname': 'Δεύτερος', 'first_name': 'Βασίλειος', 'email': '', 'mobile': '', 'active': True, 'lodges': []}]}
    b64 = base64.b64encode(gzip.compress(json.dumps(members, ensure_ascii=False).encode())).decode()
    parts = [b64[i:i + 40] for i in range(0, len(b64), 40)]
    secrets = {'APP_SECRET': 'topsecret', 'SMTP_PASSWORD': 'also secret'}
    seeds = {f'MEMBER_REGISTRY_SEED_{i:03d}': p for i, p in enumerate(parts)}
    if fmt == 'env':
        body = ''.join(f'{k}={v}\n' for k, v in {**secrets, **seeds}.items())
    elif fmt == 'env_quoted':
        body = ''.join(f'{k}="{v}"\n' for k, v in {**secrets, **seeds}.items())
    elif fmt == 'json_object':
        body = json.dumps({**secrets, **seeds}).replace('/', '\\/')  # μορφή με «\/» όπως σε κάποιες εξαγωγές
    else:
        body = json.dumps([{'key': k, 'value': v} for k, v in {**secrets, **seeds}.items()], indent=2)
    f = tmp_path / ('nglg-letter-manager.' + ('json' if fmt.startswith('json') else 'env'))
    f.write_text(body)
    app.connect_local().go('/database/backup')
    app.page.set_input_files('[name=file]', str(f))
    app.page.locator('#imf button').click()
    app.page.wait_for_selector('text=Μητρώο Μελών από την παλιά εφαρμογή')
    assert '2 εγγραφές (2 νέες' in app.text()
    app.go('/members?field=lodge&q=3')
    assert 'Σπόρος' in app.text()
    stored = app.page.evaluate("async () => { const m = await import('./core/store.js'); return JSON.stringify([m.db.tables, m.db.settings]); }")
    assert 'topsecret' not in stored and 'also secret' not in stored


def test_render_env_with_lost_character_is_repaired(app, tmp_path):
    # Το Render «έχασε» έναν χαρακτήρα (+) σε ένα τμήμα: η εφαρμογή τον βρίσκει και τον επισκευάζει (έλεγχος CRC του gzip)
    import random
    random.seed(7)
    people = [{'registry_no': 2000 + i, 'surname': f'Μέλος{i}', 'first_name': 'Γεώργιος', 'email': f'm{i}@example.com', 'mobile': f'69{random.randint(10**7, 10**8 - 1)}',
               'active': True, 'lodges': [{'seq': 1, 'name': 'ΠΑΡΘΕΝΩΝ', 'number': '3', 'status': '1. ΤΑΚΤΙΚΟ'}]} for i in range(60)]
    b64 = base64.b64encode(gzip.compress(json.dumps({'members': people}, ensure_ascii=False).encode())).decode()
    size = 300
    parts = [b64[i:i + size] for i in range(0, len(b64), size)]
    k = next(i for i, p in enumerate(parts[:-1]) if '+' in p)
    pos = parts[k].index('+')
    parts[k] = parts[k][:pos] + parts[k][pos + 1:]
    f = tmp_path / 'render.env'
    f.write_text('SMTP_PASSWORD=topsecret\n' + ''.join(f'MEMBER_REGISTRY_SEED_{i:03d}={p}\n' for i, p in enumerate(parts)))
    app.connect_local().go('/database/backup')
    app.page.set_input_files('[name=file]', str(f))
    app.page.locator('#imf button').click()
    app.page.wait_for_selector('text=Επισκευάστηκε αυτόματα', timeout=120000)
    assert '60 εγγραφές (60 νέες' in app.text()


def test_official_lodges_applied_to_existing_database(app):
    # Υπάρχουσα βάση με τον παλιό κατάλογο Στοών: η αναβάθμιση ενημερώνει τα επίσημα στοιχεία και προσθέτει όσες λείπουν,
    # χωρίς να αγγίζει email/Σεβάσμιο που είχαν ήδη συμπληρωθεί.
    gh = MockGitHub()
    gh.ref = gh.put_commit(gh.put_tree({}), [], 'init')
    old = [{'id': 3, 'number': '31', 'name': 'x', 'ritual': 'Schroder', 'status': 'Ενεργή'}, {'id': 1, 'number': '2', 'name': 'ΑΚΡΟΠΟΛΙΣ', 'provincial': '', 'orient': '', 'email': 'akropolis@example.com', 'master': 'Σεβάσμιος Α', 'status': 'Ενεργή'},
           {'id': 2, 'number': '73', 'name': 'ΑΧΙΛΛΕΥΣ Ο ΜΥΡΜΙΔΩΝ', 'provincial': '', 'status': 'Ενεργή'}]
    gh.external_commit('data/lodges.json', json.dumps(old, ensure_ascii=False))
    gh.external_commit('data/settings.json', json.dumps({'closing': 'x'}))
    connect_github(app, gh)
    app.page.wait_for_selector('.dash')
    lodges = {l['number']: l for l in gh.read_json('data/lodges.json')}
    assert len(lodges) == 88  # 87 επίσημες (μαζί η 118 ΑΤΛΑΣ) + η 73 που υπήρχε ήδη
    assert lodges['31']['ritual'] == 'Emulation'
    a = lodges['2']
    assert a['provincial'] == 'ΕπΜΣτ. Αθηνών' and a['orient'] == 'Αθηνών' and a['kind'] == 'Κανονική' and a['ritual'] == 'Emulation'
    assert a['email'] == 'akropolis@example.com' and a['master'] == 'Σεβάσμιος Α'
    assert a['full_title'] == 'ΣΣτ. 2 Ακρόπολις υπό την Σκ. της ΕπΜΣτ. Αθηνών'
    assert lodges['52']['status'] == 'Ανενεργή' and lodges['117']['kind'] == 'Ειδική' and lodges['Φ']['orient'] == 'Κερκύρας'
    assert lodges['117']['provincial'] == 'ΕπΜΣτ. Ιονίων Νήσων'  # εντολή ΜΓρ 6/12/2026 (αρχικά Αθηνών κατά τον πίνακα)
    assert lodges['118']['name'] == 'ΑΤΛΑΣ' and lodges['118']['orient'] == 'Πειραιώς' and lodges['118']['founded_on'] == '2026-11-02' and lodges['118']['provincial'] == 'ΕπΜΣτ. Πειραιώς & Νήσων Αρχ. Αιγαίου'
    assert 'lodges-official-2026-10' in gh.read_json('data/settings.json')['_migrations']
    app.page.wait_for_timeout(3000)  # η πρώτη δημοσίευση των δημόσιων αρχείων (1,5″ μετά το άνοιγμα) να έχει τελειώσει
    n = len(gh.commits)
    app.page.reload()
    app.page.wait_for_selector('.dash')
    assert len(gh.commits) == n  # δεν ξανατρέχει


def test_paste_member_registry_and_deregistered_no_contact(app):
    # Επικόλληση από το Excel-πηγή: διαγραμμένος (απαγορεύεται η επικοινωνία) μόνο με ΔΙΑΓΡΑΦΕΝ σε ΟΛΕΣ τις Στοές του· διαγραφή από μία Στοά δεν αρκεί
    head = ['Member_ID', 'Surname', 'First_Name', 'Name_Has_Variants', 'All_Surname_Variants', 'All_FirstName_Variants', 'Email', 'Multiple_Emails', 'Mobile',
            'Multiple_Mobiles', 'Degree', 'Number_of_Lodges', 'All_Deregistered (ΔΙΑΓΡΑΦΕΝ)']
    for j in range(1, 7):
        head += [f'Lodge_{j}', f'Number_{j}', f'Status_{j}']
    head.append('Additional_Lodges (beyond 6)')

    def row(rid, sn, fn, email, dereg, lodges):
        r = [rid, sn, fn, 'ΟΧΙ', sn, fn, email, 'ΟΧΙ', '6900000' + rid, 'ΟΧΙ', 'Διδάσκαλος', str(len(lodges)), dereg]
        for j in range(6):
            r += list(lodges[j]) if j < len(lodges) else ['', '', '']
        return r + ['']
    rows = [head,
            row('901', 'Ενεργόπουλος', 'Γεώργιος', 'act@example.com', 'ΟΧΙ', [('ΠΑΡΘΕΝΩΝ', '3', '1. ΤΑΚΤΙΚΟ'), ('ΠΛΑΤΩΝ 1990', '', '1. ΤΑΚΤΙΚΟ')]),
            row('902', 'Διαγραμμένος', 'Γεώργιος', 'gone@example.com', 'ΝΑΙ', [('ΠΑΡΘΕΝΩΝ', '3', '5. ΔΙΑΓΡΑΦΕΝ')]),
            row('903', 'Πρώτοδιαγραφείς', 'Γεώργιος', 'first@example.com', 'ΟΧΙ', [('LA ΡAIX', '', '5. ΔΙΑΓΡΑΦΕΝ'), ('ΑΚΡΟΠΟΛΙΣ  2010', '', '1. ΤΑΚΤΙΚΟ')])]
    app.connect_local().go('/members')
    app.page.locator('details.fold summary').click()
    app.page.fill('[name=paste]', '\n'.join('\t'.join(r) for r in rows))
    app.page.check('#imp [name=mode][value=replace]')
    with app.page.expect_download():
        app.page.locator('#imp button').click()
    app.page.wait_for_selector('text=Γενική αντικατάσταση ολοκληρώθηκε')
    assert '3 εγγραφές' in app.text('body') and '1 διαγραμμένα μέλη' in app.text('body')
    ms = app.page.evaluate("async () => { const m = await import('./core/store.js'); return [m.db.all('member_registry'), m.db.all('member_lodges')]; }")
    by = {m['surname']: m for m in ms[0]}
    assert by['Ενεργόπουλος']['no_contact'] == 0 and by['Ενεργόπουλος']['active'] == 1
    assert by['Διαγραμμένος']['no_contact'] == 1 and by['Διαγραμμένος']['active'] == 0
    assert by['Πρώτοδιαγραφείς']['no_contact'] == 0 and by['Πρώτοδιαγραφείς']['active'] == 1  # ενεργός στην ΑΚΡΟΠΟΛΙΣ
    nums = sorted(l['lodge_number'] for l in ms[1])
    assert nums == ['103', '104', '3', '3', '95']
    assert app.page.locator('.pill.bad').count() == 1
    # δεν εμφανίζονται ως παραλήπτες επιστολών, ούτε στα μέλη για διατάγματα / εκπροσώπους
    found = app.page.evaluate("async () => { const p = await import('./core/pickers.js'); return [p.contactItems('Γεώργιος').map((x) => x.label), p.memberItems('Γεώργιος').map((x) => x.label)]; }")
    import re as _re  # οι λίστες δείχνουν και την Προσφώνηση της Επετηρίδας (π.χ. «Σεβ. Αδ. …»)
    assert sorted(_re.sub(r'^.*Αδ\. ', '', x) for x in found[1]) == ['Ενεργόπουλος Γεώργιος', 'Πρώτοδιαγραφείς Γεώργιος'] and 'Διαγραμμένος Γεώργιος' not in found[0]
    # η καρτέλα του μέλους δείχνει την απαγόρευση και δεν έχει κουμπί επιστολής
    app.go(f"/members/{by['Διαγραμμένος']['id']}")
    assert 'απαγορεύεται κάθε επικοινωνία' in app.text() and app.page.locator('a:has-text("✉ Επιστολή")').count() == 0
    # ευχές: δεν εμφανίζεται στους εορτάζοντες
    cel = app.page.evaluate("async () => { const n = await import('./modules/namedays.js'); return JSON.stringify(n.celebrants('2026-01-01', '2026-12-31')); }")
    assert 'Διαγραμμένος' not in cel


def test_existing_deregistered_members_marked_once(app):
    gh = MockGitHub()
    gh.ref = gh.put_commit(gh.put_tree({}), [], 'init')
    gh.external_commit('data/member_registry.json', json.dumps([
        {'id': 1, 'surname': 'Α', 'first_name': 'Β', 'email': 'a@example.com', 'active': 1, 'deregistered_note': ''},
        {'id': 2, 'surname': 'Γ', 'first_name': 'Δ', 'email': 'g@example.com', 'active': 0, 'deregistered_note': 'ΔΙΑΓΡΑΦΕΝ από όλες τις Στοές'},
        {'id': 3, 'surname': 'Ε', 'first_name': 'Ζ', 'email': 'e@example.com', 'active': 1, 'deregistered_note': ''}], ensure_ascii=False))
    gh.external_commit('data/member_lodges.json', json.dumps([
        {'id': 1, 'member_id': 3, 'seq': 1, 'lodge_name': 'ΠΑΡΘΕΝΩΝ', 'lodge_number': '3', 'member_status': '5. ΔΙΑΓΡΑΦΕΝ'},
        {'id': 2, 'member_id': 3, 'seq': 2, 'lodge_name': 'ΠΛΑΤΩΝ', 'lodge_number': '70', 'member_status': '1. ΤΑΚΤΙΚΟ'},
        {'id': 3, 'member_id': 1, 'seq': 1, 'lodge_name': 'ΠΑΡΘΕΝΩΝ', 'lodge_number': '3', 'member_status': '1. ΤΑΚΤΙΚΟ'},
        {'id': 4, 'member_id': 1, 'seq': 2, 'lodge_name': 'ΠΛΑΤΩΝ', 'lodge_number': '70', 'member_status': '5. ΔΙΑΓΡΑΦΕΝ'}], ensure_ascii=False))
    gh.external_commit('data/settings.json', json.dumps({'closing': 'x'}))
    connect_github(app, gh)
    app.page.wait_for_selector('.dash')
    ms = {m['id']: m for m in gh.read_json('data/member_registry.json')}
    assert not ms[1].get('no_contact') and ms[1]['active'] == 1
    assert ms[2]['no_contact'] == 1  # ΔΙΑΓΡΑΦΕΝ από όλες τις Στοές
    assert ms[3]['no_contact'] == 0 and ms[3]['active'] == 1  # διαγραφή μόνο από την 1η Στοά — μέλος ακόμη στην άλλη


def test_official_provinces_applied_and_lodges_counted(app):
    gh = MockGitHub()
    gh.ref = gh.put_commit(gh.put_tree({}), [], 'init')
    gh.external_commit('data/grand_lodges.json', json.dumps([
        {'id': 1, 'short': 'ΕπΜΣτ. Αθηνών', 'full_title': 'παλιό', 'email': 'old@example.com', 'addressee': 'x', 'kind': 'Επαρχιακή', 'master_name': 'Α. Διδάσκαλος', 'sort_order': 10, 'active': 1},
        {'id': 2, 'short': 'ΠΜΣτ.  Κύπρου', 'full_title': '', 'email': '', 'kind': 'Επαρχιακή', 'sort_order': 60, 'active': 1}], ensure_ascii=False))
    gh.external_commit('data/settings.json', json.dumps({'closing': 'x'}))
    connect_github(app, gh)
    app.page.wait_for_selector('.dash')
    ps = {p['short']: p for p in gh.read_json('data/grand_lodges.json')}
    assert len(ps) == 7
    a = ps['ΕπΜΣτ. Αθηνών']
    assert a['email'] == 'athens.secretary@nglgreece.gr' and a['full_title'] == 'Επαρχιακή Μεγάλη Στοά Αθηνών' and a['master_name'] == 'Α. Διδάσκαλος'
    c = ps['ΠΜΣτ. Κύπρου']
    assert c['kind'] == 'Περιφερειακή' and c['email'] == 'dglcyprus@nglgreece.gr' and c['addressee'].startswith('ΠερΜΓρ.')
    assert ps['ΕΜΣτΕ Α.Ε. & Α.Τ.']['email'] == 'grand.secretary@nglgreece.gr'
    app.go('/provinces')
    rows = app.page.locator('tr', has_text='ΕπΜΣτ. Αθηνών').first.inner_text()
    assert '36' in rows  # η 117 ΣΠΥΡΟΣ ΣΑΜΑΡΑΣ μεταφέρθηκε στην ΕπΜΣτ. Ιονίων Νήσων (6/12/2026)


def test_lodge_rituals_and_masters_pasted(app):
    # Σκωτικό τυπικό σε 19 Στοές (Φ: Σκωτικό 1700), Emulation στις υπόλοιπες· Σεβάσμιος + κινητό με επικόλληση
    app.connect_local().go('/lodges')
    rit = app.page.evaluate("async () => { const m = await import('./core/store.js'); return Object.fromEntries(m.db.all('lodges').map((l) => [l.number, l.ritual])); }")
    scot = '28 58 89 95 96 97 98 99 101 102 103 104 105 106 108 111 113 115 Φ'.split()
    assert sorted(n for n, r in rit.items() if r.startswith('ΣΚΩΤΙΚΟ')) == sorted(scot)
    assert rit['Φ'] == 'ΣΚΩΤΙΚΟ 1700' and rit['58'] == 'ΣΚΩΤΙΚΟ Frenche 1785'
    assert all(r == 'Emulation' for n, r in rit.items() if n not in scot)
    paste = 'ΝΟ\tΣΤΟΑ\tΕΔΡΑ\tΕΙΔΟΣ\tΤΥΠΙΚΟ\tΟνομα\tΕπώνυμο\tΚιν\n' \
            '95\tLA ΡAIX\tΚέρκυρα\tΓΑΛΛΟΦΩΝΗ\tΣΚΩΤΙΚΟ Frenche 1785\tΔΟΚΙΜΟΣ\tΣΕΒΑΣΜΙΟΣ\t6900000095\n' \
            '28\tΚΑΜΕΙΡΟΣ\tΡόδος\tKANONIKH\tΣΚΩΤΙΚΟ\tΆλλος\tΔοκιμαστικός\t6900000028\n'
    app.page.locator('details.fold summary').click()
    app.page.fill('#imp [name=paste]', paste)
    app.page.locator('#imp button').click()
    app.page.wait_for_selector('text=Εισαγωγή ολοκληρώθηκε')
    ls = app.page.evaluate("async () => { const m = await import('./core/store.js'); return Object.fromEntries(m.db.all('lodges').map((l) => [l.number, l])); }")
    assert ls['95']['master'] == 'ΔΟΚΙΜΟΣ ΣΕΒΑΣΜΙΟΣ' and ls['95']['master_mobile'] == '6900000095' and ls['95']['name'] == 'LA PAIX'
    assert ls['95']['orient'] == 'Κερκύρας' and ls['95']['kind'] == 'Γαλλόφωνη'
    assert ls['28']['master'] == 'Άλλος Δοκιμαστικός' and ls['28']['kind'] == 'Κανονική' and ls['28']['email'] == ''
    assert 'ΔΟΚΙΜΟΣ ΣΕΒΑΣΜΙΟΣ' in app.text() and '6900000095' in app.text()
    # Επίσημα email Στοών (στήλες «Email address · Στοά · αριθμός»)· «0 ΦΟΙΝΙΞ» → Στοά «Φ»· κενό email δεν σβήνει
    app.page.locator('details.fold summary').click()
    app.page.fill('#imp [name=paste]', 'Email address\tΣτοά  \tαριθμός \nphoenix@example.com\tΦΟΙΝΙΞ\t0\nakro@example.com\tΑΚΡΟΠΟΛΙΣ\t2\n\tΚΑΜΕΙΡΟΣ\t28\n')
    app.page.locator('#imp button').click()
    for _ in range(100):  # η δεύτερη εισαγωγή: αναμονή από τα ίδια τα δεδομένα
        if app.page.evaluate("async () => (await import('./core/store.js')).db.all('lodges').some((l) => l.email === 'phoenix@example.com')"):
            break
        app.page.wait_for_timeout(100)
    ls = app.page.evaluate("async () => { const m = await import('./core/store.js'); return Object.fromEntries(m.db.all('lodges').map((l) => [l.number, l])); }")
    assert ls['Φ']['email'] == 'phoenix@example.com' and ls['2']['email'] == 'akro@example.com' and ls['28']['email'] == '' and '0' not in ls and ls['Φ']['name'] == 'ΦΟΙΝΙΞ ΚΕΡΚΥΡΑΣ'


def test_epeteirida_import_of_grand_officers(app):
    app.connect_local()
    add_member(app, surname='Δοκιμόπουλος', first='Κωνσταντίνος', email='k@example.com', mobile='6900000001')
    add_member(app, surname='Πρότυπος', first='Νικόλαος', email='n@example.com', mobile='6900000002')
    paste = ('Ονοματεπώνυμο\tΒαθμός Μεγ. Αξιωματικού\tΔιάταγμα διορισμού\tΈτος\tΕν Ενεργεία Αξίωματικοί\n'
             "Δοκιμόπουλος Κω/νος\tΠρΒ'Μεπ\t475\t2025\tΑν.Μεγ.Τελετάρχης 502/2026\n"
             'Πρότυπος Νικόλαος \tΕπΜΔ Πειραιώς\t419\t2024\t\n'
             'Άγνωστος Τεστ\tΠρΑΜΔιακ\t?\t2018\tΜετέστη στην Αιώνια Ανατολή 24/06/2026\n'
             'Test Person\tΑΓΝΩΣΤΟ\t\t\t\n')
    app.go('/epeteirida')
    app.page.locator('details.fold summary', has_text='Εισαγωγή καταλόγου').click()
    app.page.fill('#epimp [name=paste]', paste)
    app.page.locator('#epimp button').click()
    app.page.wait_for_selector('text=Επετηρίδα: 4 Μεγάλοι Αξιωματικοί')
    body = app.text('body')
    assert '5 εγγραφές' in body and '2 συνδέθηκαν' in body and 'Test Person: ΑΓΝΩΣΤΟ' in body
    recs = app.page.evaluate("async () => { const m = await import('./core/store.js'); return m.db.all('member_degrees_offices'); }")
    by = {(r['full_name'], r['office']): r for r in recs}
    a = by[('Δοκιμόπουλος Κω/νος', 'Πρώην Δεύτερος Μέγας Επόπτης')]
    assert a['member_id'] and a['decree_no'] == 475 and a['decree_year'] == 2025
    c = by[('Δοκιμόπουλος Κω/νος', 'Αναπληρωτής Μέγας Τελετάρχης')]
    assert c['is_current'] == 1 and c['decree_no'] == 502 and c['decree_year'] == 2026
    p = by[('Πρότυπος Νικόλαος', 'Επαρχιακός Μέγας Διδάσκαλος')]
    assert p['member_id'] and 'Πειραιώς' in p['notes']
    u = by[('Άγνωστος Τεστ', 'Πρώην Πρώτος Μέγας Διάκονος')]
    assert u['member_id'] is None and u['decree_no'] is None and 'Μετέστη' in u['notes']
    app.go('/epeteirida?cur=1')
    assert 'Αναπληρωτής Μέγας Τελετάρχης' in app.text('.tablecard') and 'Πρώην Δεύτερος' not in app.text('.tablecard')
    app.go('/epeteirida?sort=prec')
    assert app.page.locator('tbody tr').first.locator('td').nth(3).inner_text() == 'Επαρχιακός Μέγας Διδάσκαλος'
    # νέα εισαγωγή αντικαθιστά την προηγούμενη
    app.go('/epeteirida')
    app.page.locator('details.fold summary', has_text='Εισαγωγή καταλόγου').click()
    app.page.fill('#epimp [name=paste]', "Πρότυπος Νικόλαος\tΠρΜΞιφ\t414\t2024\t\n")
    app.page.locator('#epimp button').click()
    app.page.wait_for_selector('text=Επετηρίδα: 1 Μεγάλοι Αξιωματικοί')
    recs = app.page.evaluate("async () => { const m = await import('./core/store.js'); return m.db.all('member_degrees_offices'); }")
    assert [r['office'] for r in recs] == ['Πρώην Μέγας Ξιφοφόρος']


def test_installations_pasted_as_table(app):
    app.connect_local().go('/visits/import')
    y = date.today().year + 1
    paste = (f'ΝΟ\tΣΤΟΑ\tΕΔΡΑ\tΗμερ.Εγκ\tΝέος ΣΔ\n3\tΠΑΡΘΕΝΩΝ\tΑθήνα\t17/10/{y}\tΔοκιμαστής Α.\n'
             f'95\tLA ΡAIX\tΚέρκυρα\t24.10.{y}\t\n28\tΚΑΜΕΙΡΟΣ\tΡόδος\t\t\n')
    app.page.fill('[name=text]', paste)
    app.page.locator('#imf button').click()
    app.page.wait_for_selector('text=Προστέθηκαν 2 Εγκαταστάσεις')
    assert '1 Στοές χωρίς ημερομηνία' in app.text('body')
    vs = app.page.evaluate("async () => { const m = await import('./core/store.js'); return m.db.all('visits'); }")
    by = {v['lodge_number']: v for v in vs}
    assert by['3']['visit_date'] == f'{y}-10-17' and 'Δοκιμαστής Α.' in by['3']['notes'] and by['3']['province'] == 'ΕπΜΣτ. Πειραιώς & Νήσων Αρχ. Αιγαίου'
    assert by['95']['lodge'] == 'LA PAIX' and by['95']['visit_date'] == f'{y}-10-24'
    # ξανά η ίδια επικόλληση: δεν διπλασιάζεται
    app.go('/visits/import')
    app.page.fill('[name=text]', paste)
    app.page.locator('#imf button').click()
    app.page.wait_for_selector('text=Προστέθηκαν 0 Εγκαταστάσεις, 2 υπήρχαν ήδη')


def test_installations_table_2026_2027_loaded(app, tmp_path):
    app.connect_local()
    vs = app.page.evaluate("async () => { const m = await import('./core/store.js'); return m.db.all('visits'); }")
    assert len(vs) == 74
    by = {(v['lodge_number'], v['visit_date']): v for v in vs}
    assert by[('32', '2026-10-17')]['location'] == 'Τεκτονικό Μέγαρο Ιωαννίνων' and by[('32', '2026-10-17')]['province'] == 'ΕπΜΣτ. Πελοποννήσου & Δυτικής Ελλάδας'
    assert by[('Φ', '2027-06-26')]['lodge'] == 'ΦΟΙΝΙΞ ΚΕΡΚΥΡΑΣ' and '04/10/2027' in by[('Φ', '2027-06-26')]['notes']
    assert by[('3', '2026-10-07')]['lodge'] == 'ΠΑΡΘΕΝΩΝ'
    # το ίδιο αρχείο Excel από τη σελίδα «Επικόλληση λίστας»: δεν διπλασιάζεται
    import openpyxl
    from datetime import datetime
    wb = openpyxl.Workbook(); ws = wb.active
    ws.append(['Εγκαταστάσεις Σεβασμίων Διδασκάλων']); ws.append([])
    ws.append(['Επαρχία', 'Στοά', 'Αριθμός', 'Ημερομηνία εγκατάστασης', 'Σημειώσεις'])
    ws.append(['Αθηνών', 'Λόγος', 89, datetime(2026, 10, 13, 12), None])
    ws.append(['Αθηνών', 'Ηλιοτρόπιο', 8, datetime(2027, 10, 6, 12), 'Τεκτονικό Μέγαρο Αθηνών.'])
    ws.append(['Αθηνών', 'Ευρώπη', 108, None, 'Δεν έχει δοθεί ημερομηνία.'])
    f = tmp_path / 'egk.xlsx'; wb.save(f)
    app.go('/visits/import')
    app.page.set_input_files('[name=file]', str(f))
    app.page.locator('#imf button').click()
    app.page.wait_for_selector('text=Προστέθηκαν 1 Εγκαταστάσεις, 1 υπήρχαν ήδη')
    vs = app.page.evaluate("async () => { const m = await import('./core/store.js'); return m.db.all('visits'); }")
    new = [v for v in vs if v['visit_date'] == '2027-10-06'][0]
    assert new['lodge_number'] == '8' and new['location'] == 'Τεκτονικό Μέγαρο Αθηνών'


def test_namedays_calendar_completed(app):
    app.connect_local()
    app.page.wait_for_timeout(1500)  # ο ΜΔ (Εκπρόσωπος) μπαίνει στο Μητρώο· εδώ μετράμε μόνο τα μέλη της δοκιμής
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => { tx.replace('reps', []); tx.replace('member_registry', []); tx.replace('member_lodges', []); }); }")
    for sn, fn in [('Πρώτος', 'Σέργιος'), ('Δεύτερος', 'Κώστας'), ('Τρίτος', 'Τάσος'), ('Τέταρτος', 'Ξενόφερτος')]:
        add_member(app, surname=sn, first=fn, email=f'{sn}@example.com', mobile='')
    y = date.today().year
    app.go(f'/namedays?frm={y}-10-07&to={y}-10-14')
    t = app.text()
    assert 'Πρώτος' in t and 'Μητρώο: 4 ενεργά μέλη · 3 με γνωστή ονομαστική εορτή' in t and 'Ξενόφερτος 1' in t
    cel = app.page.evaluate(f"async () => {{ const n = await import('./modules/namedays.js'); return JSON.stringify(n.celebrants('{y}-01-01', '{y}-12-31')); }}")
    assert 'Δεύτερος' in cel and 'Τρίτος' in cel  # Κωνσταντίνου (21/5) και Πάσχα


def test_letter_word_and_digital_form(app, tmp_path):
    import zipfile
    app.connect_local()
    app.go('/letters/new').fill(recipient_name='ΕπΜΓρ. Δοκιμής', recipient_email='test@example.com', subject='Δοκιμή Word', body='Αγαπητοί Αδελφοί,\n\nΠρώτη παράγραφος.\n\nΔεύτερη & <τελευταία>.')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    with app.page.expect_download() as dl:
        app.click('⬇ Word (επεξεργασία)')
    f = tmp_path / 'l.docx'
    dl.value.save_as(f)
    assert dl.value.suggested_filename.endswith('Δοκιμή Word.docx')
    z = zipfile.ZipFile(f)
    doc = z.read('word/document.xml').decode()
    assert 'Πρώτη παράγραφος.' in doc and 'Δεύτερη &amp; &lt;τελευταία&gt;.' in doc and 'Θέμα: Δοκιμή Word' in doc and 'Προς: ΕπΜΓρ. Δοκιμής' in doc
    assert 'word/media/image1.png' in z.namelist() and 'word/media/image2.png' in z.namelist()  # θυρεός, υπογραφή
    import xml.dom.minidom
    for n in z.namelist():
        if n.endswith('.xml') or n.endswith('.rels'):
            xml.dom.minidom.parseString(z.read(n))
    # Ψηφιακό Έντυπο με τα στοιχεία της επιστολής
    app.click('🖋 Ψηφιακό Έντυπο')
    app.page.wait_for_url('**/diatagma/')
    app.page.wait_for_function("() => document.getElementById('subject').value === 'Δοκιμή Word'")
    assert app.page.input_value('#doctype') == 'ΕΠΙΣΤΟΛΗ' and app.page.input_value('#mailto') == 'test@example.com'
    assert 'Πρώτη παράγραφος.' in app.page.input_value('#p1') and app.page.input_value('#num') == '20545'
    with app.page.expect_download() as dl2:
        app.page.click('#bWord')
    assert dl2.value.suggested_filename == 'ΕΠΙΣΤΟΛΗ - Δοκιμή Word.docx'
    app.page.evaluate("() => { window.open = (u) => { window.__opened = u; return null; }; }")
    app.page.click('#bMail')
    u = app.page.evaluate('() => window.__opened')
    assert 'authuser=grand.secretary%40nglgreece.gr' in u and 'test%40example.com' in u and 'su=%CE%95%CE%A0' in u
    app.page.click('#bToApp')
    app.page.wait_for_url('**/#/letters/new*')
    app.page.wait_for_selector('#lf')
    assert app.page.input_value('[name=subject]') == 'Δοκιμή Word' and app.page.input_value('[name=recipient_email]') == 'test@example.com'+', athens.secretary@nglgreece.gr, piraeus.secretary@nglgreece.gr, ionian.secretary@nglgreece.gr, nglgr.prov.cent.north@gmail.com, secretary.pr.pwg.nglgreece@gmail.com'
    app.errors.clear()


def test_grand_officers_as_representatives_assigned_per_installation(app):
    app.connect_local()
    paste = ('Ονοματεπώνυμο\tΒαθμός Μεγ. Αξιωματικού\tΔιάταγμα διορισμού\tΈτος\tΕν ενεργεία αξίωμα 2026\n'
             'Δοκιμάκος Κωνσταντίνος\tMΣημ\t474\t2025\tΜέγας Σημαιοφόρος 502/2026\n'
             "Τεστάκης Άγγελος\tΠρΒ'ΜΕπ\t475\t2025\tΑν.Μεγ.Τελετάρχης 502/2026\n"
             'Πρότυπος Δημήτριος\tΜεγ Α\'Επ\t502\t2026\tΑ\' Μέγας Επόπτης 502/2026\n'
             'Υπόδειγμα Στυλιανός\tΠρΜΔ\t\t2014\tΠρΣΓΥ 502/2026\n')
    app.go('/reps/import')
    app.page.fill('[name=text]', paste)
    app.page.locator('#rif button').click()
    app.page.wait_for_selector('text=Εκπρόσωποι: 4 νέοι')
    reps = app.page.evaluate("async () => { const m = await import('./core/store.js'); return m.db.all('reps'); }")
    by = {r['surname']: r for r in reps}
    assert by['Μπενετάτος']['office'] == 'Μέγας Διδάσκαλος'  # ο ΜΔ προστίθεται αυτόματα
    assert by['Τεστάκης']['office'] == 'Αναπληρωτής Μέγας Τελετάρχης · Πρώην Δεύτερος Μέγας Επόπτης' and by['Τεστάκης']['year'] == '2026'
    assert by['Υπόδειγμα']['office'].startswith('Πρόεδρος του Συμβουλίου Γενικών Υποθέσεων')
    # ξανά: ενημέρωση, όχι διπλοεγγραφές
    app.go('/reps/import')
    app.page.fill('[name=text]', paste)
    app.page.locator('#rif button').click()
    app.page.wait_for_selector('text=Εκπρόσωποι: 0 νέοι, 4 ενημερώθηκαν')
    # σε κάθε Εγκατάσταση: ΜΔ πρώτος, μετά κατά προβάδισμα
    app.go('/visits')
    sel = app.page.locator('.vrepsel').first
    labels = sel.locator('option').all_inner_texts()
    assert labels[1].startswith('ΟΥΔΕΙΣ')  # ο ΜΔ δεν έστειλε κανέναν: πάνω από τον ΜΔ
    assert labels[2].startswith('Μπενετάτος Ιωάννης — Μέγας Διδάσκαλος · Σεβτ.')
    assert labels[3].startswith('Υπόδειγμα Στυλιανός — Πρόεδρος του Συμβουλίου Γενικών Υποθέσεων · Πρώην Μέγας Διδάσκαλος · Σεβτ.')  # Πρώην ΜΔ: 3ος στην τάξη προβαδίσματος
    assert labels[4].startswith('Πρότυπος Δημήτριος — Πρώτος Μέγας Επόπτης · Πσεβ.') and labels[5].startswith('Τεστάκης Άγγελος — Αναπληρωτής Μέγας Τελετάρχης · Πρώην Δεύτερος Μέγας Επόπτης · Πσεβ.')
    vid = sel.get_attribute('data-id')
    sel.select_option(label=labels[2])
    app.page.wait_for_selector('text=Ορίστηκε: Σεβασμιώτατος Αδ. Μπενετάτος')
    v = app.page.evaluate(f"async () => {{ const m = await import('./core/store.js'); return m.db.get('visits', {vid}); }}")
    assert v['rep_id'] == by['Μπενετάτος']['id']


def test_visit_letter_and_email_to_province_and_grand_master(app):
    app.connect_local()
    app.page.evaluate("async () => { const m = await import('./core/store.js'); await m.db.save('x', (tx) => tx.setting('gm_email', 'gm@example.com')); }")
    app.page.evaluate("async () => { const m = await import('./core/store.js'); await m.db.save('x', (tx) => tx.replace('visits', [])); }")
    app.go('/reps/new').fill(name='Ιωάννης', surname='Εκπρόσωπος', office='Μέγας Καγκελάριος', email='rep@example.com')
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    d = (date.today() + timedelta(days=20)).isoformat()
    app.go('/visits/new')
    app.page.fill('[name=visit_date]', d)
    app.page.fill('#vLodge', '32 · ΔΙΩΝΗ')
    app.page.dispatch_event('#vLodge', 'input')
    # γκρι πρόταση τόπου → πραγματικό κείμενο με Tab
    app.page.focus('#vLoc')
    app.page.keyboard.press('Tab')
    assert app.page.input_value('#vLoc') == 'Τεκτονικόν Μέγαρον Ιωαννίνων'
    app.page.focus('[name=notes]')
    app.page.keyboard.press('Tab')
    assert app.page.input_value('[name=notes]') == ''  # χωρίς πρόταση, μένει κενό
    rid = app.page.locator('[name=rep_id] option', has_text='Εκπρόσωπος').first.get_attribute('value')
    app.page.select_option('[name=rep_id]', rid)
    app.click('✉ Email προς Στοά')
    app.page.wait_for_selector('#cf')
    # Εκπροσώπηση: Προς η Στοά (χωρίς email εδώ: η Επαρχιακή Μ. Γραμματεία να τη διαβιβάσει)· Κοιν. Εκπρόσωπος και ΜΔ
    assert app.page.input_value('[name=to]') == 'secretary.pr.pwg.nglgreece@gmail.com'
    assert app.page.input_value('[name=cc]') == 'rep@example.com, gm@example.com'
    assert app.page.input_value('[name=body]').startswith('Αγαπητέ Αδ. Γραμματεύ,\nΚοιν.: Επαρχιακή Μεγάλη Γραμματεία Πελοποννήσου και Δυτικής Ελλάδας\n\nΚατ’ εντολήν')  # Κοιν. κάτω από την προσφώνηση
    body = app.page.input_value('[name=body]')
    assert body.startswith('Αγαπητέ Αδ. Γραμματεύ,') and 'Στοάς ΔΙΩΝΗ υπ’ αρ. 32,' in body and 'ο εκπρόσωπος του Μεγάλου Διδασκάλου της Εθνικής Μεγάλης Στοάς της Ελλάδος, Λίαν Σεβάσμιος Αδ. Ιωάννης Εκπρόσωπος, Μέγας Καγκελάριος.' in body, body
    assert 'Κανόνα 123' in body and 'Κανόνα 144' in body and '{' not in body and 'την την' not in body
    assert 'Αγαπητέ Αδελφέ ΕπΜΓρ' not in body and 'Κοινοποιείται στον' not in body
    assert app.page.input_value('[name=subject]').startswith('Εκπροσώπηση ΜΔ εις την Στοάν «ΔΙΩΝΗ» υπ’ αριθμ. 32 ')
    vs = app.page.evaluate("async () => { const m = await import('./core/store.js'); return m.db.all('visits'); }")
    assert len(vs) == 1 and vs[0]['rep_id'] == int(rid) and vs[0]['location'] == 'Τεκτονικόν Μέγαρον Ιωαννίνων'
    app.go(f"/visits/edit/{vs[0]['id']}")
    app.click('📄 Επιστολή (αρ. πρωτοκόλλου)')
    app.page.wait_for_selector('#lf')
    em = app.page.input_value('[name=recipient_email]') + ', ' + app.page.input_value('[name=cc_email]')
    assert 'gm@example.com' in em and 'rep@example.com' in em and 'athens.secretary' not in em
    assert app.page.input_value('[name=recipient_name]').startswith('τον Γραμματέα της Στοάς «ΔΙΩΝΗ»')
    assert app.page.input_value('[name=cc_name]') == 'Επαρχιακή Μεγάλη Γραμματεία Πελοποννήσου και Δυτικής Ελλάδας'
    app.click('👁 Προεπισκόπηση')
    assert 'Κοιν.: Επαρχιακή Μεγάλη Γραμματεία Πελοποννήσου και Δυτικής Ελλάδας' in app.text('#pv .paper')
    assert 'Εκπροσώπηση του Μεγάλου Διδασκάλου' in app.page.locator('#tplSel option:checked').inner_text()
    assert 'Λίαν Σεβάσμιος Αδ. Ιωάννης Εκπρόσωπος' in app.page.input_value('[name=body]')
    assert app.page.input_value('[name=closing]') == 'Με αφοσίωση και εκτίμηση,'


def test_province_summary_and_lodges_without_installation_date(app):
    app.connect_local()
    app.go('/visits')
    t = app.text()
    # Πίνακας 2026–2027: 74 Εγκαταστάσεις, 2 πριν από τον Σεπτέμβριο 2026 → 72 Στοές με ημερομηνία στο τεκτονικό έτος
    opts = app.page.locator('[name=prov] option').all_inner_texts()
    assert any(o.startswith('ΕπΜΣτ. Αθηνών — ') and 'δήλωσαν' in o for o in opts)
    assert 'Σύνοψη Επαρχιών' in t and 'Στοές χωρίς ημερομηνία (' in t
    s = app.page.evaluate("async () => { const m = await import('./modules/visits.js'); return m.provinceSummary(m.masonicYear('2026-10-07')); }")
    tot = sum(o['total'] for o in s); dec = sum(o['declared'] for o in s)
    assert tot == 83 and dec == 73  # 87 Στοές − 4 ανενεργές
    ath = [o for o in s if o['prov'] == 'ΕπΜΣτ. Αθηνών'][0]
    assert {l['number'] for l in ath['missing']} >= {'17', '108', '105'}
    app.click('⚠ Στοές χωρίς ημερομηνία')
    app.page.wait_for_url('**/#/visits/missing*')
    assert 'ΑΝΑΓΕΝΝΗΣΙΣ' in app.text() and 'Τεκτονικό έτος 2026–2027' in app.text()
    app.page.select_option('#mProv', 'ΕπΜΣτ. Αθηνών')
    app.page.wait_for_url('**prov=*')
    assert all('Αθηνών' in h for h in app.page.locator('main h2').all_inner_texts())
    app.page.locator('a:has-text("+ Ημερομηνία")').first.click()
    app.page.wait_for_selector('#vf')
    assert app.page.input_value('#vNo')


def test_installation_69_moved_to_2027_in_existing_database(app):
    gh = MockGitHub()
    gh.ref = gh.put_commit(gh.put_tree({}), [], 'init')
    gh.external_commit('data/visits.json', json.dumps([{'id': 1, 'visit_date': '2026-01-04', 'lodge': 'ΑΝΤΙΠΛΟΙΑΡΧΟΣ ΒΛΑΧΑΚΟΣ', 'lodge_number': '69', 'location': '', 'province': '', 'rep_id': None, 'notes': 'Η ημερομηνία δόθηκε ως 04/01/26.'}], ensure_ascii=False))
    gh.external_commit('data/settings.json', json.dumps({'closing': 'x'}))
    connect_github(app, gh)
    app.page.wait_for_selector('.dash')
    vs = [v for v in gh.read_json('data/visits.json') if v['lodge_number'] == '69']
    assert [(v['visit_date'], v['notes']) for v in vs] == [('2027-01-04', '')]


def test_namedays_empty_range_explains(app):
    app.connect_local()
    add_member(app, surname='Εορτάζων', first='Δημήτριος', email='d@example.com', mobile='')
    y = date.today().year
    app.go(f'/namedays?frm={y}-10-07&to={y}-10-21')
    t = app.text()
    assert 'Κανένα ενεργό μέλος' in t and 'Λουκάς (18/10)' in t and 'Σέργιος (07/10)' in t
    assert 'Επόμενοι εορτάζοντες' not in t and 'Δημήτριος (1)' not in t  # αυστηρά μόνο το διάστημα


def test_namedays_strict_range_and_live_filter(app):
    # Εορτολόγιο: μόνο οι εορτάζοντες του διαστήματος Από–Έως· αλλαγή ημερομηνίας → η λίστα ενημερώνεται αμέσως
    app.connect_local()
    add_member(app, surname='Εορτάζων', first='Δημήτριος', email='d@example.com', mobile='')
    add_member(app, surname='Λουκάδης', first='Λουκάς', email='l@example.com', mobile='6944000099')
    y = date.today().year
    app.go(f'/namedays?frm={y}-10-18&to={y}-10-18')
    t = app.text('main')
    assert 'Λουκάδης' in t and 'Εορτάζων' not in t, t
    assert 'από' in app.text('.ndrange') and '18/10' in app.text('.ndrange')
    app.page.fill('#flt [name=frm]', f'{y}-10-26')
    app.page.fill('#flt [name=to]', f'{y}-10-26')
    app.page.dispatch_event('#flt [name=to]', 'change')
    app.page.wait_for_function("location.hash.includes('to=%d-10-26')" % y)
    app.page.wait_for_selector('text=Εορτάζων')
    t = app.text('main')
    assert 'Εορτάζων' in t and 'Λουκάδης' not in t, t
    app.go('/namedays')  # χωρίς ημερομηνίες: μόνο σήμερα
    assert app.page.input_value('#flt [name=frm]') == app.page.input_value('#flt [name=to]')


def test_namedays_greet_pick_unsent_and_fold(app):
    # Ευχές: κουμπί «Μόνο όσοι δεν έχουν λάβει ευχές» + χωρίς οριζόντια κύλιση σε Samsung Fold (κλειστό/ανοιχτό)
    app.connect_local()
    add_member(app, surname='Πρώτος', first='Νικόλαος', email='n1@example.com', mobile='', lodges='ΠΑΡΘΕΝΩΝ | 3 | 1. ΤΑΚΤΙΚΟ\nΑΡΜΟΝΙΑ | 7 | 1. ΤΑΚΤΙΚΟ')
    add_member(app, surname='Δεύτερος', first='Νικόλαος', email='n2@example.com', mobile='')
    y = date.today().year
    app.go(f'/namedays?frm={y}-12-06&to={y}-12-06')
    cell = app.page.locator('tr', has_text='Πρώτος').locator('.ndlodge')  # μόνο η κύρια Στοά, οι άλλες ως «+1» (tooltip)
    assert 'ΠΑΡΘΕΝΩΝ 3' in cell.inner_text() and '+1' in cell.inner_text() and 'ΑΡΜΟΝΙΑ' not in cell.inner_text(), cell.inner_text()
    assert 'ΑΡΜΟΝΙΑ 7' in cell.get_attribute('title')
    for cb in app.page.locator('input[name=k]').all():
        cb.check()
    app.click('✉ Ευχές στους επιλεγμένους')
    app.page.wait_for_selector('#gBody')
    app.page.wait_for_selector('.gsel')
    app.page.evaluate("() => { const c = document.querySelector('.gsel'); c.dataset.sent = '1'; }")  # σαν να στάλθηκε ήδη
    app.page.locator('.gsel').nth(1).uncheck()
    app.page.click('[data-act=pickUnsent]')
    st = app.page.evaluate("() => [...document.querySelectorAll('.gsel')].map((c) => [!!c.dataset.sent, c.checked])")
    assert st and all(chk == (not sent) for sent, chk in st), st
    for w in (374, 884):
        app.page.set_viewport_size({'width': w, 'height': 900})
        ov = app.page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        assert ov <= 1, (w, ov)


def test_member_death_cross(app):
    # ✝ Εκδημία: κουμπί στο μέλος → ανενεργό, Στοές «9. ΜΕΤΕΣΘΕΝ ΕΙΣ ΑΙ. ΑΝ.», μαύρος σταυρός δίπλα στο όνομα
    app.connect_local()
    add_member(app, surname='Εκδημήσας', first='Ιωάννης', email='e@example.com', lodges='ΠΑΡΘΕΝΩΝ | 3 | 1. ΤΑΚΤΙΚΟ\nΑΡΜΟΝΙΑ | 7 | 4. ΥΙΟΘΕΤΗΜΕΝΟ')
    mid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((m) => m.surname === 'Εκδημήσας').id")
    app.page.evaluate(f"async () => {{ const {{db}} = await import('./core/store.js'); await db.save('x', (tx) => tx.insert('epeteirida', {{ aa: 990, active: 1, title: 'Μέγας Οργανιστής', full_name: 'Εκδημήσας Ιωάννης', current: 'Μέγας Οργανιστής 502/2026', member_id: {mid} }})); }}")
    app.go(f'/members/{mid}')
    app.page.fill('#deathDate', '2026-12-05')
    app.page.click('[data-act=death]')
    app.page.wait_for_selector('.deadcard')
    assert '05/12/2026' in app.text('.deadcard') and app.page.locator('h1 .dead').inner_text() == '✝'
    st = app.page.evaluate(f"async () => {{ const {{db}} = await import('./core/store.js'); const m = db.get('member_registry', {mid}); return [m.active, m.death_date, m.deregistered_note, db.all('member_lodges').filter((l) => l.member_id === {mid}).map((l) => l.member_status)]; }}")
    assert st == [0, '2026-12-05', 'ΜΕΤΕΣΘΕΝ ΕΙΣ ΑΙ. ΑΝ.', ['9. ΜΕΤΕΣΘΕΝ ΕΙΣ ΑΙ. ΑΝ.', '9. ΜΕΤΕΣΘΕΝ ΕΙΣ ΑΙ. ΑΝ.']], st
    assert app.page.locator('[data-act=death]').count() == 0
    app.go('/members?q=Εκδημήσας&field=surname')
    row = app.page.locator('tr', has_text='Εκδημήσας')
    assert row.locator('.dead').count() == 1 and '✝ Μετέστη 05/12/2026' in row.inner_text()
    # Επετηρίδα: «✝ Μετέστη» στο εν ενεργεία αξίωμα, σταυρός δίπλα στο όνομα, εκτός των εν ενεργεία Μεγάλων Αξιωματικών
    ep = app.page.evaluate(f"async () => {{ const {{db}} = await import('./core/store.js'); const G = await import('./modules/grand-stewards.js'); const e = db.all('epeteirida').find((r) => r.member_id === {mid}); return [e.active, e.current, G.isActiveOfficer(e)]; }}")
    assert ep == [0, 'Μέγας Οργανιστής 502/2026 · ✝ Μετέστη 05/12/2026', False], ep
    app.go('/epeteirida/pinakas')
    app.page.wait_for_selector('#epg tr.deadrow', state='attached')


def test_lodge_closed_status_is_inactive(app):
    # «Κλειστή» Στοά: επιλογή στην κατάσταση και εκτός των ενεργών Στοών (λίστες, Πύλη, Αρχείο)
    app.connect_local()
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const L = await import('./modules/lodges.js');
      await db.save('x', (tx) => { tx.insert('lodges', { number: '973', name: 'ΔΟΚΙΜΗ ΚΛΕΙΣΤΗ', status: 'Κλειστή' }); tx.insert('lodges', { number: '974', name: 'ΔΟΚΙΜΗ ΕΝΕΡΓΗ', status: 'Ενεργή' }); });
      const act = L.lodgesAll(true).map((l) => l.number); return [L.LODGE_STATUSES.includes('Κλειστή'), act.includes('973'), act.includes('974')]; }""")
    assert r == [True, False, True], r


def test_registry_issues_page(app):
    # ⚠ Ασυμβατότητες: χωρίς Στοά πλήρους συνδρομής (μαζική διόρθωση = η 1η Στοά Τακτικού μέλους, οι άλλες 2η …), Ειδική Στοά μόνο Υιοθετημένοι
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('lodges', { number: '916', name: 'ΕΙΔΙΚΗ ΔΟΚΙΜΗ', kind: 'Ειδική', status: 'Ενεργή' }); tx.insert('lodges', { number: '917', name: 'ΚΑΝΟΝΙΚΗ ΔΟΚΙΜΗ', kind: 'Κανονική', status: 'Ενεργή' }); }); }""")
    add_member(app, surname='Μητρικός', first='Νικόλαος', email='a@example.com', lodges='ΚΑΝΟΝΙΚΗ ΔΟΚΙΜΗ | 917 | 1. ΤΑΚΤΙΚΟ')
    add_member(app, surname='Ορφανός', first='Γεώργιος', email='b@example.com', lodges='ΚΑΝΟΝΙΚΗ ΔΟΚΙΜΗ | 917 | 4. ΥΙΟΘΕΤΗΜΕΝΟ')
    # (η φόρμα δεν δέχεται πια «Τακτικό» σε Ειδική Στοά — παλιά εγγραφή, κατευθείαν στη βάση)
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { const m = tx.insert('member_registry', { surname: 'Ειδικός', first_name: 'Πέτρος', email: 'c@example.com', degree: 'Διδάσκαλος', active: 1 }).id;
        tx.insert('member_lodges', { member_id: m, seq: 1, lodge_name: 'ΚΑΝΟΝΙΚΗ ΔΟΚΙΜΗ', lodge_number: '917', member_status: '1. ΤΑΚΤΙΚΟ' });
        tx.insert('member_lodges', { member_id: m, seq: 2, lodge_name: 'ΕΙΔΙΚΗ ΔΟΚΙΜΗ', lodge_number: '916', member_status: '1. ΤΑΚΤΙΚΟ' }); }); }""")
    app.go('/members/issues?t=special')
    assert 'Ειδικός' in app.text('table') and 'ΕΙΔΙΚΗ ΔΟΚΙΜΗ 916' in app.text('table')
    app.go('/members/issues?t=nofull')
    t = app.text('table')
    assert 'Μητρικός' in t and '= ΚΑΝΟΝΙΚΗ ΔΟΚΙΜΗ 917, όπου είναι Τακτικό μέλος' in t and 'Ορφανός' in t and 'Δεν είναι «1. ΤΑΚΤΙΚΟ»' in t, t
    app.page.click('[data-act=autofull]')
    app.page.wait_for_selector('text=Ορίστηκε η Στοά πλήρους συνδρομής')
    assert 'Μητρικός' not in app.text('table') and 'Ειδικός' not in app.text('table') and 'Ορφανός' in app.text('table')
    fr = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.surname === 'Ειδικός');
      return db.all('member_lodges').filter((l) => l.member_id === m.id).map((l) => [l.lodge_number, l.fee_rank]).sort(); }""")
    assert fr == [['916', 2], ['917', 1]], fr
    app.go('/members')
    assert app.page.locator('a[href="#/members/issues"]').count() == 1


def test_decree_live_preview(app):
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    pv = lambda: app.page.locator('#dprev').inner_text()
    app.page.wait_for_function("() => document.querySelector('#dprev .paper')")
    assert 'ΔΙΑΤΑΓΜΑ' in pv() and '513/' in pv() and 'ενασκούντες τας εκ του Αξιώματος Ημών απορρεούσας εξουσίας,' in pv()  # νέο προοίμιο (χωρίς «περί»)
    assert app.page.input_value('[name=matter]') == 'Διορισμού Μεγάλων Αξιωματικών'  # το «Περί» μένει στο θέμα/αρχείο
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.page.wait_for_function("() => document.querySelector('#dprev').innerText.includes('ΜΕΓΑΝ ΓΡΑΜΜΑΤΕΑ')")
    app.pick('.registry-search', 'Παπαδ')
    app.page.wait_for_function("() => document.querySelector('#dprev').innerText.includes('Παπαδόπουλον')")
    assert 'Κανόνος 22' in pv()
    app.page.select_option('#dAction', 'service_award')
    app.page.wait_for_function("() => !!document.querySelector('#dprev .evarest img')")  # καλλιγραφική εικόνα
    assert 'υπ’ αριθ. 513/' in pv()


def test_visit_candidates_from_epeteirida(app):
    app.connect_local()
    paste = ('Ονοματεπώνυμο\tΒαθμός Μεγ. Αξιωματικού\tΔιάταγμα διορισμού\tΈτος\tΕν Ενεργεία Αξίωματικοί\n'
             'Υποψήφιος Νικόλαος\tΠρΜΞιφ\t414\t2024\tΜέγας Ευχέτης 502/2026\n'
             "Παλαιός Γεώργιος\tΠρΑ'ΜΕπ\t362\t2021\t\n")
    app.go('/epeteirida')
    app.page.locator('details.fold summary', has_text='Εισαγωγή καταλόγου').click()
    app.page.fill('#epimp [name=paste]', paste)
    app.page.locator('#epimp button').click()
    app.page.wait_for_selector('text=Επετηρίδα: 2 Μεγάλοι Αξιωματικοί')
    app.go('/visits')
    sel = app.page.locator('.vrepsel').first
    groups = sel.locator('optgroup').evaluate_all('gs => gs.map(g => [g.label, [...g.children].map(o => o.textContent)])')
    labels = dict((g, o) for g, o in groups)
    assert labels['Μέγας Διδάσκαλος'][0].startswith('Μπενετάτος Ιωάννης — Μέγας Διδάσκαλος')
    assert labels['Εν ενεργεία Μεγάλοι Αξιωματικοί'][0].startswith('Υποψήφιος Νικόλαος — Μέγας Ευχέτης · Πρώην Μέγας Ξιφοφόρος · ΛΣεβ. · 2026')
    assert labels['Πρώην Μεγάλοι Αξιωματικοί'][0].startswith('Παλαιός Γεώργιος — Πρώην Πρώτος Μέγας Επόπτης · Πσεβ. · 2021')
    vid = sel.get_attribute('data-id')
    sel.select_option(label=labels['Εν ενεργεία Μεγάλοι Αξιωματικοί'][0])
    app.page.wait_for_selector('text=Ορίστηκε: Λίαν Σεβάσμιος Αδ. Υποψήφιος')
    st = app.page.evaluate(f"async () => {{ const m = await import('./core/store.js'); return [m.db.get('visits', {vid}), m.db.all('reps')]; }}")
    v, reps = st
    r = [x for x in reps if x['surname'] == 'Υποψήφιος'][0]
    assert v['rep_id'] == r['id'] and r['office'].startswith('Μέγας Ευχέτης') and 'Πρώην Μέγας Ξιφοφόρος' in r['office']
    # μετά την καταχώριση εμφανίζεται μία φορά (ως εκπρόσωπος, όχι ξανά από την Επετηρίδα)
    app.go('/visits')
    texts = app.page.locator('.vrepsel').first.locator('option').all_inner_texts()
    assert sum('Υποψήφιος' in t for t in texts) == 1


def test_epeteirida_excel_file_and_active_officers_list(app, tmp_path):
    import openpyxl
    app.connect_local()
    add_member(app, surname='Δοκιμαστής', first='Ανδρέας', email='a@example.com', mobile='6900000011')
    # αρχείο Excel όπως το «Επετηρίδα 2026»: πρώτο φύλλο συγκεντρωτικό, φύλλο «Πηγή» με τα στοιχεία
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Τάξις και προβάδισμα'; ws.append(['ΕΠΕΤΗΡΙΔΑ'])
    src = wb.create_sheet('Πηγή')
    src.append(['Ονοματεπώνυμο', 'Βαθμός Μεγ. Αξιωματικού', 'Διάταγμα διορισμού', 'Έτος', 'Εν ενεργεία αξίωμα', 'Μεταβολή'])
    src.append(['Δοκιμαστής Ανδρέας', 'ΠρΜΞιφ', '414', '2024', 'Μέγας Γραμματεύ 502/2026', None])
    src.append(['Παλαιός Ηλίας', "ΠρΑ'ΜΕπ", '362', '2021', None, None])
    f = tmp_path / 'ep.xlsx'; wb.save(f)
    app.go('/epeteirida')
    app.page.locator('details.fold summary', has_text='Εισαγωγή καταλόγου').click()
    app.page.set_input_files('#epimp [name=file]', str(f))
    app.page.locator('#epimp button').click()
    app.page.wait_for_selector('text=Επετηρίδα: 2 Μεγάλοι Αξιωματικοί')
    # κατάλογος εν ενεργεία (νεότερος): ο Δοκιμαστής είναι πλέον Επαρχιακός ΜΔ Πειραιώς, Πσεβ.
    active = ('Τάξις\tΑξίωμα\tΒαθμός / Τίτλος\tΟνοματεπώνυμο\tΔιάταγμα\n1\tΜέγας Διδάσκαλος\tΣεβτ\tΜπενετάτος Ιωάννης\t2024\n'
              '9\tΕπαρχιακός Μ.Δ. Πειραιώς\tΠσεβ\tΔοκιμαστής Ανδρέας\t511/2026\n51\tΔεύτερος Μέγας Διάκονος\tΣεβ\tΝέος Πέτρος\t502/2026\n')
    app.go('/epeteirida')
    app.page.locator('details.fold summary', has_text='Εισαγωγή καταλόγου').click()
    app.page.fill('#epimp [name=paste]', active)
    app.page.locator('#epimp button').click()
    app.page.wait_for_selector('text=Εν ενεργεία Μεγάλοι Αξιωματικοί: 3')
    t = app.text('.tablecard')
    assert 'Επαρχιακός Μέγας Διδάσκαλος' in t and 'Δεύτερος Μέγας Διάκονος' in t and 'Μέγας Γραμματεύς' not in t  # μόνο ο νέος κατάλογος
    reps = {r['surname']: r for r in app.page.evaluate("async () => (await import('./core/store.js')).db.all('reps')")}
    assert reps['Δοκιμαστής']['office'] == 'Επαρχιακός Μέγας Διδάσκαλος' and reps['Δοκιμαστής']['rep_rank'] == 'Πανσεβάσμιος Αδ.' and reps['Δοκιμαστής']['member_id']
    assert reps['Νέος']['office'] == 'Δεύτερος Μέγας Διάκονος' and reps['Νέος']['rep_rank'] == 'Σεβάσμιος Αδ.'
    assert len([r for r in reps.values() if r['surname'] == 'Μπενετάτος']) == 1
    # στις Εγκαταστάσεις: ο Παλαιός (μόνο Επετηρίδα) εμφανίζεται στους Πρώην
    app.go('/visits')
    groups = dict(app.page.locator('.vrepsel').first.locator('optgroup').evaluate_all('gs => gs.map(g => [g.label, [...g.children].map(o => o.textContent)])'))
    assert any('Δοκιμαστής' in o for o in groups['Εν ενεργεία Μεγάλοι Αξιωματικοί'])
    assert any('Παλαιός Ηλίας' in o for o in groups['Πρώην Μεγάλοι Αξιωματικοί'])
    # νέος κατάλογος χωρίς τον Νέο → γίνεται «Πρώην»
    app.go('/epeteirida')
    app.page.locator('details.fold summary', has_text='Εισαγωγή καταλόγου').click()
    app.page.fill('#epimp [name=paste]', '\n'.join(active.split('\n')[:3]))
    app.page.locator('#epimp button').click()
    app.page.wait_for_selector('text=Εν ενεργεία Μεγάλοι Αξιωματικοί: 2')
    reps = {r['surname']: r for r in app.page.evaluate("async () => (await import('./core/store.js')).db.all('reps')")}
    assert reps['Νέος']['office'] == 'Πρώην Δεύτερος Μέγας Διάκονος'


def test_visit_card_email_and_letter_buttons(app):
    app.connect_local()
    app.page.evaluate("async () => { const m = await import('./core/store.js'); await m.db.save('x', (tx) => { tx.replace('visits', []); tx.setting('gm_email', 'gm@example.com'); }); }")
    app.go('/reps/new').fill(name='Πέτρος', surname='Αντιπρόσωπος', office='Μέγας Ευχέτης', email='rep2@example.com')
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    rid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('reps').find((r) => r.surname === 'Αντιπρόσωπος').id")
    d = (date.today() + timedelta(days=15)).isoformat()
    app.page.evaluate(f"async () => {{ const m = await import('./core/store.js'); await m.db.save('x', (tx) => tx.insert('visits', {{ visit_date: '{d}', lodge: 'ΔΙΩΝΗ', lodge_number: '32', location: '', province: 'ΕπΜΣτ. Πελοποννήσου & Δυτικής Ελλάδας', rep_id: {rid}, notes: '' }})); }}")
    app.go('/visits')
    app.page.locator('.vcard a:has-text("📄 Επιστολή")').first.click()
    app.page.wait_for_selector('#lf')
    em = app.page.input_value('[name=recipient_email]') + ', ' + app.page.input_value('[name=cc_email]')
    assert 'secretary.pr.pwg.nglgreece@gmail.com' in em and 'rep2@example.com' in em and 'athens.secretary' not in em
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    assert 'Αντιπρόσωπος' in app.text() and '20545' in app.text()
    app.go('/visits')
    app.page.locator('.vcard a:has-text("✉ Email προς Στοά (Εκπροσώπηση)")').first.click()
    app.page.wait_for_selector('#cf')
    app.click('✓ Σημείωση ως σταλμένο')
    app.page.wait_for_url('**/#/visits')
    assert 'Εκπρόσωπος ενημερώθηκε' in app.text() and 'ΕπΜΓρ. ενημερώθηκε' in app.text()


def test_single_member_pool_identify_merge_and_relink(app):
    # Μία δεξαμενή: οι λίστες δείχνουν στο μέλος· διπλές εγγραφές ενοποιούνται· τα στοιχεία διαβάζονται από το Μητρώο
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('seed', (tx) => {
        const a = tx.insert('member_registry', { registry_no: 80, surname: 'Διπλός', first_name: 'Αναστάσιος', email: 'a1@example.com', mobile: '', active: 1 });
        const b = tx.insert('member_registry', { registry_no: 81, surname: 'Διπλος', first_name: 'Αναστάσιος', email: 'a2@example.com', mobile: '6900000080', active: 1 });
        tx.insert('member_registry', { registry_no: 82, surname: 'ΔΙΠΛΟΣ', first_name: 'ΑΝΑΣΤΑΣΙΟΣ', email: '', mobile: '', active: 1 });
        tx.insert('member_registry', { registry_no: 90, surname: 'Συνώνυμος', first_name: 'Γεώργιος', email: 's1@example.com', mobile: '6911111111', active: 1 });
        tx.insert('member_registry', { registry_no: 91, surname: 'Συνώνυμος', first_name: 'Γεώργιος', email: 's2@example.com', mobile: '6922222222', active: 1 });
        tx.insert('member_lodges', { member_id: a.id, seq: 1, lodge_name: 'ΠΑΡΘΕΝΩΝ', lodge_number: '3', member_status: '1. ΤΑΚΤΙΚΟ' });
        tx.insert('member_lodges', { member_id: b.id, seq: 1, lodge_name: 'ΠΛΑΤΩΝ', lodge_number: '70', member_status: '1. ΤΑΚΤΙΚΟ' });
        tx.insert('reps', { name: 'Αναστάσιος', surname: 'Διπλός', office: 'Μέγας Ευχέτης', year: '2026', email: 'a2@example.com', mobile: '6900000080', rep_rank: '', member_id: null, notes: 'Άλλα email: a1@example.com', ext_id: '' });
        tx.insert('reps', { name: 'Γεώργιος', surname: 'Συνώνυμος', office: 'Μέγας Σημαιοφόρος', year: '2026', email: '', mobile: '', rep_rank: '', member_id: null, notes: '', ext_id: '' });
      }); }""")
    r = app.page.evaluate("""async () => { const P = await import('./core/people.js'), M = await import('./modules/members.js'), {db} = await import('./core/store.js');
      const main = P.identify({ full_name: 'Διπλός Αναστάσιος' }), syn = P.identify({ full_name: 'Συνώνυμος Γεώργιος' }), syn2 = P.identify({ full_name: 'Συνώνυμος Γεώργιος', mobile: '6922 222222' });
      const p = P.person(main);
      let n; await db.save('relink', (tx) => { n = M.relinkToPool(tx); });
      return { main, syn, syn2, regOfMain: db.get('member_registry', main).registry_no, emails: p.emails, lodges: p.lodges.map((l) => l.lodge_number).sort(), n, reps: db.all('reps') }; }""")
    assert r['regOfMain'] == 81  # η πληρέστερη εγγραφή (email + κινητό)
    assert sorted(r['emails']) == ['a1@example.com', 'a2@example.com'] and r['lodges'] == ['3', '70']
    assert r['syn'] is None and r['syn2'] is not None  # συνώνυμοι: μόνο με κινητό/email
    rep = [x for x in r['reps'] if x['surname'] in ('Διπλός', 'Διπλος')][0]
    assert rep['member_id'] == r['main'] and rep['email'] == '' and rep['mobile'] == '' and 'Άλλα email' not in rep['notes']
    # η επικοινωνία του εκπροσώπου έρχεται από το Μητρώο
    app.go('/reps')
    assert 'a2@example.com' in app.text() and '6900000080' in app.text()
    # σελίδα διπλών: 1 σίγουρη ομάδα (3 εγγραφές), 1 προς έλεγχο (συνώνυμοι)
    app.go('/members/duplicates')
    t = app.text()
    assert 'Σχεδόν σίγουρα το ίδιο πρόσωπο (1)' in t and 'διαφορετικό κινητό — ελέγξτε (1)' in t
    with app.page.expect_download():
        app.page.locator('[data-act=mergeAll]').click()
    app.page.wait_for_selector('text=Συγχωνεύθηκαν 2 διπλές εγγραφές σε 1 πρόσωπα')
    st = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); return { ms: db.all('member_registry').filter((m) => /διπλ/i.test(m.surname.normalize('NFD').replace(/[\\u0300-\\u036f]/g, ''))), ls: db.all('member_lodges'), reps: db.all('reps') }; }""")
    assert len(st['ms']) == 1
    m = st['ms'][0]
    assert m['registry_no'] == 81 and 'a1@example.com' in m['other_emails'] and 'Αρ. Μητρώου M80' in m['merged_from'] and m['surname_variants'] == ''  # ίδιο όνομα με άλλους τόνους δεν είναι παραλλαγή
    assert sorted(l['lodge_number'] for l in st['ls'] if l['member_id'] == m['id']) == ['3', '70']
    assert [x for x in st['reps'] if x['surname'] in ('Διπλός', 'Διπλος')][0]['member_id'] == m['id']
    app.go(f"/members/{m['id']}")
    assert 'Εκπρόσωπος ΜΔ: Μέγας Ευχέτης' in app.text() and 'Συγχωνεύθηκαν: Αρ. Μητρώου M80' in app.text()


def test_grand_master_official_visit_letter_and_email(app):
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []); tx.setting('gm_email', 'gm@example.com');
        const l = tx.find('lodges', (x) => x.number === '32'); tx.update('lodges', l.id, { secretary_email: 'dioni.secretary@example.com', secretary: 'Αδ. Γραμματέας Δοκιμής' });
        const gm = tx.find('reps', (r) => r.office === 'Μέγας Διδάσκαλος');
        tx.insert('visits', { visit_date: '2027-10-16', lodge: 'ΔΙΩΝΗ', lodge_number: '32', location: '', province: 'ΕπΜΣτ. Πελοποννήσου & Δυτικής Ελλάδας', rep_id: gm.id, notes: 'Ώρα 19:30' }); }); }""")
    app.go('/visits')
    assert 'Επίσημη επίσκεψη ΜΔ' in app.text()
    app.page.locator('.vcard a:has-text("✉ Email προς Στοά (Επίσημη Επίσκεψη)")').first.click()
    app.page.wait_for_selector('#cf')
    assert app.page.input_value('[name=to]') == 'dioni.secretary@example.com'
    assert app.page.input_value('[name=cc]') == 'secretary.pr.pwg.nglgreece@gmail.com, gm@example.com'
    assert app.page.input_value('[name=subject]') == 'Επίσημη Επίσκεψη ΜΔ εις την Στοάν «ΔΙΩΝΗ» υπ’ αριθμ. 32 το Σάββατο, 16 Οκτωβρίου 2027'
    body = app.page.input_value('[name=body]')
    for s in ['Αγαπητέ Αδ. Γραμματεύ,', 'εργασίες της Στοάς «ΔΙΩΝΗ» υπ’ αρ. 32, το Σάββατο, 16 Οκτωβρίου 2027, και ώρα συμφώνως με την πρόσκλησή σας, θα παραστεί επισήμως ο Μέγας Διδάσκαλος',
              'Σεβασμιώτατος Αδ. Ιωάννης Μπενετάτος.', 'Κανόνα 122', 'Κανόνα 144', 'Παρακαλούμε για την επιβεβαίωση λήψεως της παρούσης.', 'Κατ’ εντολήν του Μεγάλου Διδασκάλου,\nΜε αφοσίωση και εκτίμηση,', 'Πσεβ. Αδ. Δημήτριος Σκιαδόπουλος Πρ.Α΄ΜΕπ., ΤΜΔ\nΜέγας Γραμματεύς']:
        assert s in body, s
    assert 'εκπροσωπ' not in body.lower() and '{' not in body
    app.go('/visits')
    app.page.locator('.vcard a:has-text("📄 Επιστολή")').first.click()
    app.page.wait_for_selector('#lf')
    assert app.page.input_value('[name=recipient_name]') == 'τον Γραμματέα της Στοάς «ΔΙΩΝΗ» υπ’ αριθ. 32, Αδ. Γραμματέας Δοκιμής'
    assert 'Κατ’ εντολήν του Μεγάλου Διδασκάλου,' in app.page.input_value('[name=body]') and 'Μέγας Γραμματεύς' not in app.page.input_value('[name=body]')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    paper = app.text('.paper')
    assert 'Με αφοσίωση και εκτίμηση,' in paper and 'Με αδελφικούς χαιρετισμούς' not in paper and 'Πσεβ. Αδ. Δημήτριος Σκιαδόπουλος' in paper and 'Μέγας Γραμματεύς' in paper


def test_smart_template_gm_visit_filled_from_database(app):
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []); tx.setting('gm_email', 'gm@example.com');
        const l = tx.find('lodges', (x) => x.number === '32'); tx.update('lodges', l.id, { secretary_email: 'dioni.secretary@example.com', secretary: '' });
        tx.insert('visits', { visit_date: '2099-03-17', lodge: 'ΔΙΩΝΗ', lodge_number: '32', location: '', province: 'ΕπΜΣτ. Πελοποννήσου & Δυτικής Ελλάδας', rep_id: null, notes: '' }); }); }""")
    tpl = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); return db.all('letter_templates').filter((t) => t.key === 'gm-visit'); }""")
    assert len(tpl) == 1 and '{Στοά}' in tpl[0]['body'] and '{ημερομηνία}' in tpl[0]['body'] and tpl[0]['name'] == 'Επίσημη επίσκεψη του Μεγάλου Διδασκάλου'
    app.go('/templates')
    assert '⚙ από τη βάση' in app.text()
    app.go('/letters/new')
    assert app.page.locator('#fillBox').is_hidden()
    app.page.select_option('#tplSel', str(tpl[0]['id']))
    assert app.page.locator('#fillBox').is_visible()
    assert '{Στοά}' in app.page.input_value('[name=body]')  # ακόμη χωρίς στοιχεία
    # από Επίσκεψη
    app.page.select_option('#fillVisit', label='17/03/2099 — «ΔΙΩΝΗ» αρ. 32')
    body = app.page.input_value('[name=body]')
    assert 'της Στοάς «ΔΙΩΝΗ» υπ’ αρ. 32, την Τρίτη, 17 Μαρτίου 2099, και ώρα' in body and '{' not in body, body
    assert app.page.input_value('[name=subject]') == 'Επίσημη Επίσκεψη ΜΔ εις την Στοάν «ΔΙΩΝΗ» υπ’ αριθμ. 32 την Τρίτη, 17 Μαρτίου 2099'
    assert app.page.input_value('[name=recipient_email]') == 'dioni.secretary@example.com'
    assert app.page.input_value('[name=cc_email]') == 'secretary.pr.pwg.nglgreece@gmail.com, gm@example.com'
    assert app.page.input_value('[name=cc_name]') == 'Επαρχιακή Μεγάλη Γραμματεία Πελοποννήσου και Δυτικής Ελλάδας'
    assert app.page.input_value('[name=recipient_name]') == 'τον Γραμματέα της Στοάς «ΔΙΩΝΗ» υπ’ αριθ. 32'
    assert app.page.input_value('[name=closing]') == 'Με αφοσίωση και εκτίμηση,' and app.page.input_value('[name=category]') == 'ΕΠΙΣΚΕΨΗ'
    # από Στοά + ημερομηνία (Σάββατο → «το Σάββατο»)
    app.page.fill('#fillLodge', '1 · ΠΑΛΑΙΩΝ ΠΑΤΡΩΝ ΓΕΡΜΑΝΟΣ')
    app.page.dispatch_event('#fillLodge', 'change')
    app.page.fill('#fillDate', '2099-03-21')
    app.page.dispatch_event('#fillDate', 'change')
    body = app.page.input_value('[name=body]')
    assert '«ΠΑΛΑΙΩΝ ΠΑΤΡΩΝ ΓΕΡΜΑΝΟΣ» υπ’ αρ. 1, το Σάββατο, 21 Μαρτίου 2099,' in body, body
    assert app.page.input_value('#fillVisit') == ''
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/*')
    assert 'ΕΠΙΣΚΕΨΗ' in app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); return db.all('letters').at(-1).category; }""")


def test_invite_link_login_with_email_and_password(app, browser, base_url):
    gh = MockGitHub()
    connect_github(app, gh)
    app.page.wait_for_selector('.dash')
    app.go('/settings')
    app.page.fill('#invForm [name=email]', 'User@Example.com')
    app.page.fill('#invForm [name=password]', 'Dokimi-2026x')
    app.page.fill('#invForm [name=password2]', 'Dokimi-2026x')
    app.page.locator('#invForm button').click()
    app.page.wait_for_selector('#invLink', timeout=20000)
    link = app.page.input_value('#invLink')
    assert '#/login?invite=' in link and 'good-token' not in link
    app.page.wait_for_selector('#invQr svg')  # QR για το κινητό
    assert app.page.locator('#invOut a.wa-btn[href^="https://wa.me/?text="]').count() == 1
    # ο χρήστης σε δική του συσκευή
    ctx = browser.new_context()
    p = ctx.new_page()
    errs = []
    p.on('pageerror', lambda e: errs.append(str(e)))
    p.route('https://api.github.com/**', gh.handle)
    p.goto(link.replace(link.split('#')[0], base_url))
    p.wait_for_selector('#lgForm')
    assert p.input_value('[name=email]') == 'user@example.com'
    p.fill('[name=password]', 'λάθος-κωδικός1')
    p.locator('#lgForm button').click()
    p.wait_for_selector('text=Λάθος email ή κωδικός', timeout=20000)
    p.fill('[name=password]', 'Dokimi-2026x')
    p.locator('#lgForm button').click()
    p.wait_for_selector('.dash', timeout=20000)
    stored = p.evaluate('() => JSON.stringify(localStorage)')
    assert 'good-token' not in stored  # το κλειδί μένει μόνο κλειδωμένο στη συσκευή
    p.reload()
    p.wait_for_selector('.dash', timeout=20000)  # ίδια συνεδρία
    # νέα καρτέλα/άνοιγμα browser: ζητά ξανά email + κωδικό
    p2 = ctx.new_page()
    p2.route('https://api.github.com/**', gh.handle)
    p2.goto(base_url + '#/members')
    p2.wait_for_selector('#lgForm')
    assert not errs, errs
    ctx.close()
    # «Να μένω συνδεδεμένος» (π.χ. προσωπικό προφίλ Chrome): πλήρης πρόσβαση χωρίς κωδικό στα επόμενα ανοίγματα
    ctx2 = browser.new_context()
    q = ctx2.new_page()
    q.route('https://api.github.com/**', gh.handle)
    q.goto(link.replace(link.split('#')[0], base_url))
    q.wait_for_selector('#lgForm')
    q.fill('[name=password]', 'Dokimi-2026x')
    q.check('[name=remember]')
    q.locator('#lgForm button').click()
    q.wait_for_selector('.dash', timeout=20000)
    q2 = ctx2.new_page()
    q2.route('https://api.github.com/**', gh.handle)
    q2.goto(base_url + '#/members')
    q2.wait_for_selector('h1:has-text("Μητρώο")', timeout=20000)
    assert q2.locator('#lgForm').count() == 0
    ctx2.close()


GSI_FAKE = """window.google = { accounts: { oauth2: { initTokenClient: (o) => ({ requestAccessToken: () => setTimeout(() => o.callback({ access_token: 'g-token', expires_in: 3600 }), 10) }) } } };"""


def test_letter_and_decree_saved_to_drive_word_and_pdf(app):
    uploads = []

    def gapi(route, request):
        if request.method == 'GET':
            return route.fulfill(json={'files': []})
        body = request.post_data_buffer or b''
        name = re.search(rb'"name":"([^"]+)"', body).group(1).decode()
        uploads.append({'name': name, 'auth': request.headers.get('authorization'), 'pdf': b'%PDF' in body, 'docx': b'PK' in body, 'parents': b'1kKR7v86jjs5QJE9-K5uUebvS6nZd9J03' in body})
        return route.fulfill(json={'id': f'f{len(uploads)}', 'webViewLink': f'https://drive.google.com/file/d/f{len(uploads)}/view'})
    app.page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_FAKE, content_type='text/javascript'))
    app.page.route('https://www.googleapis.com/**', gapi)
    app.connect_local()
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => tx.setting('google_client_id', 'test.apps.googleusercontent.com')); }")
    add_member(app)
    app.go('/letters/new').fill(recipient_name='ΕπΜΓρ. Δοκιμής', recipient_email='t@example.com', subject='Πρόσκληση σε σύσκεψη', body='Κείμενο.')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    assert '20545' in app.text() and '«20545 - ΕΠΙΣΤΟΛΗ Πρόσκληση σε σύσκεψη»' in app.text()
    app.page.locator('[data-act=drive]').click()
    app.page.wait_for_selector('text=✓ Στο Drive', timeout=30000)
    assert [u['name'] for u in uploads] == ['20545 - ΕΠΙΣΤΟΛΗ Πρόσκληση σε σύσκεψη.pdf']  # μόνο PDF, όχι Word
    assert all(u['auth'] == 'Bearer g-token' and u['parents'] for u in uploads) and uploads[0]['pdf']
    # Διάταγμα: ίδιο πρωτόκολλο, κατηγορία ΔΙΑΤΑΓΜΑ
    app.go('/decrees/new')
    app.fill(matter='διορισμού Μεγάλων Αξιωματικών')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.pick('.registry-search', 'Παπαδ')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/1')
    app.click('✅ Έτοιμο: απόδοση αρ. πρωτοκόλλου')
    app.page.wait_for_selector('text=πήρε αριθμό πρωτοκόλλου')
    app.page.locator('[data-act=drive]').click()
    app.page.wait_for_selector('text=✓ Στο Drive', timeout=30000)
    y = date.today().year
    assert len(uploads) == 2 and uploads[1]['name'].startswith('20546 - ΔΙΑΤΑΓΜΑ 513') and uploads[1]['name'].endswith('.pdf') and uploads[1]['pdf']
    # όνομα αρχείου: Αδελφός + Αξίωμα με κεφαλαία (όχι το «Περί»)
    assert 'ΠΑΠΑΔ' in uploads[1]['name'] and uploads[1]['name'].endswith(' ΜΕΓΑΣ ΓΡΑΜΜΑΤΕΥΣ.pdf') and 'διορισμού' not in uploads[1]['name'], uploads[1]['name']
    # Αρχείο Επιστολών: και τα Διατάγματα (ενιαίο πρωτόκολλο), με μπλε, ταξινομημένα κατά αρ. πρωτ.
    app.go('/letters')
    rows = app.page.locator('.tablecard tr:not(.stack-head)')
    assert rows.count() == 2 and '20546' in rows.nth(0).inner_text() and 'ΔΙΑΤΑΓΜΑ' in rows.nth(0).inner_text() and '20545' in rows.nth(1).inner_text()
    assert rows.nth(0).locator('td').first.evaluate('e => getComputedStyle(e).color') == 'rgb(23, 71, 166)'
    assert rows.nth(1).locator('td').first.evaluate('e => getComputedStyle(e).color') != 'rgb(23, 71, 166)'
    assert rows.nth(0).locator('a[href="#/decrees/1"]').count() == 1 and '1 διατάγματα' in app.text()
    # Βιβλίο Πρωτοκόλλου: τα Διατάγματα με μπλε
    app.go('/database/protocol')
    rows = app.page.locator('.tablecard tr:not(.stack-head)')
    assert 'ΔΙΑΤΑΓΜΑ' in rows.nth(0).inner_text() and rows.nth(0).locator('td').first.evaluate('e => getComputedStyle(e).color') == 'rgb(23, 71, 166)'
    assert rows.nth(1).locator('td').first.evaluate('e => getComputedStyle(e).color') != 'rgb(23, 71, 166)'
    # Επιστολή από Επίσκεψη → κατηγορία ΕΠΙΣΚΕΨΗ
    app.go('/visits')
    rid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('reps')[0].id")
    vid = app.page.evaluate("async (t) => (await import('./core/store.js')).db.all('visits').find((v) => v.visit_date >= t).id", date.today().isoformat())
    app.page.evaluate(f"async () => {{ const {{db}} = await import('./core/store.js'); await db.save('x', (tx) => tx.update('visits', {vid}, {{ rep_id: {rid} }})); }}")
    app.go('/visits')
    app.page.locator('.vcard a:has-text("📄 Επιστολή")').first.click()
    app.page.wait_for_selector('#lf')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/2')
    assert '20547' in app.text() and '«20547 - ΕΠΙΣΚΕΨΗ ' in app.text()


def test_letter_recipient_gets_member_title(app):
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => {
        const a = tx.insert('member_registry', { surname: 'Τιτλοδοκιμάκης', first_name: 'Αριστείδης', email: 'aris@example.com', active: 1 });
        tx.insert('member_degrees_offices', { member_id: a.id, full_name: 'Τιτλοδοκιμάκης Αριστείδης', office: 'Πρώην Μέγας Ξιφήρης', honorific: 'Πσεβ. Αδ.', decree_year: 2019 });
        tx.insert('member_registry', { surname: 'Απλοδοκιμάκης', first_name: 'Βασίλειος', email: 'vas@example.com', active: 1 }); }); }""")
    app.go('/letters/new')
    app.pick('#rcptPick', 'Τιτλοδοκιμ')
    assert app.page.input_value('[name=recipient_name]') == 'Πσεβ. Αδ. Αριστείδης Τιτλοδοκιμάκης'
    assert rcpt_main(app) == 'aris@example.com'
    app.pick('#rcptPick', 'Απλοδοκιμ')
    assert app.page.input_value('[name=recipient_name]') == 'Αδ. Βασίλειος Απλοδοκιμάκης'


def test_long_letter_prints_on_one_page(app):
    app.connect_local()
    long_body = '\n\n'.join(f'Παράγραφος {i}. ' + 'Κείμενο δοκιμής για μεγάλη επιστολή που ξεπερνά τη σελίδα. ' * 6 for i in range(1, 16))
    app.page.evaluate("""async (b) => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => tx.insert('letters', { protocol_seq: 20999, protocol_no: '20999', letter_date: '2026-10-08', subject: 'Μεγάλη', body: b, status: 'draft', signer: 'dimitrios' })); }""", long_body)
    lid = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('letters').at(-1).id; }")
    app.go(f'/letters/{lid}')
    app.page.wait_for_function("() => document.querySelector('.print-area .paper')?.dataset.fit")
    fit = float(app.page.evaluate("() => document.querySelector('.print-area .paper').dataset.fit"))
    assert 0.3 < fit < 1, fit
    app.page.emulate_media(media='print')
    app.page.evaluate("() => dispatchEvent(new Event('beforeprint'))")  # όπως ο browser πριν την εκτύπωση
    pdf = app.page.pdf(format='A4', print_background=True)
    assert pdf.count(b'/Type /Page\n') + pdf.count(b'/Type /Page ') + pdf.count(b'/Type/Page') + pdf.count(b'/Type /Page/') == 1, pdf.count(b'/Page')
    # από κινητό: ίδια μία σελίδα
    app.page.emulate_media(media='screen')
    app.page.set_viewport_size({'width': 390, 'height': 800})
    app.page.reload()
    app.page.wait_for_selector('.print-area .paper')
    app.page.wait_for_timeout(300)
    app.page.emulate_media(media='print')
    app.page.evaluate("() => dispatchEvent(new Event('beforeprint'))")
    pdf = app.page.pdf(format='A4', print_background=True)
    assert pdf.count(b'/Type /Page\n') + pdf.count(b'/Type /Page ') + pdf.count(b'/Type/Page') == 1
    app.page.emulate_media(media='screen')
    app.page.set_viewport_size({'width': 1280, 'height': 900})
    # PDF για το Drive: μία σελίδα
    n = app.page.evaluate("""async () => { const {paperPdf} = await import('./core/pdf.js');
      const b = await paperPdf(document.querySelector('.print-area .paper')); const t = new TextDecoder('latin1').decode(await b.arrayBuffer());
      return (t.match(/\\/Type \\/Page[^s]/g) || []).length; }""")
    assert n == 1, n


def test_protocol_only_when_letter_is_ready(app):
    app.connect_local()
    app.go('/letters/new')
    app.fill(subject='Πρόχειρη Α', body='Κείμενο')
    app.click('💾 Αποθήκευση')
    app.page.wait_for_url('**/#/letters/1')
    assert 'θα δοθεί όταν οριστεί «Έτοιμη»' in app.text()
    app.go('/letters/new')
    app.fill(subject='Δεύτερη', body='Κείμενο')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/2')
    assert 'Αρ. Πρωτ.: 20545' in app.text()  # η πρόχειρη δεν δέσμευσε αριθμό
    app.go('/letters/1')
    app.click('✅ Έτοιμη: απόδοση αρ. πρωτοκόλλου')
    app.page.wait_for_selector('text=πήρε αριθμό πρωτοκόλλου')
    assert 'Αρ. Πρωτ.: 20546' in app.text()
    seqs = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('letters').map((l) => l.protocol_seq); }")
    assert seqs == [20546, 20545], seqs



def test_protocol_number_inside_letter_text(app):
    """Το {Αρ. Πρωτ.} και η {Ημερομηνία επιστολής} μέσα στο κείμενο συμπληρώνονται μόλις η επιστολή γίνει «Έτοιμη»."""
    app.connect_local()
    app.go('/letters/new')
    app.fill(subject='Υπενθύμιση', body='Ο αριθμός Πρωτοκόλλου {Αρ. Πρωτ.: } και η ημερομηνία {Ημερομηνία επιστολής} θα αναγραφούν.')
    app.click('💾 Αποθήκευση')
    app.page.wait_for_url('**/#/letters/1')
    body = app.page.inner_text('.paper .body')
    assert '{Αρ. Πρωτ.: }' in body and '{Ημερομηνία επιστολής}' in body, body
    app.click('✅ Έτοιμη: απόδοση αρ. πρωτοκόλλου')
    app.page.wait_for_selector('text=πήρε αριθμό πρωτοκόλλου')
    body = app.page.inner_text('.paper .body')
    today = app.page.evaluate("(() => { const d = new Date(); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear(); })()")
    assert 'Πρωτοκόλλου 20545 και η ημερομηνία ' + today + ' θα' in body, body


def test_ionian_letter_no_permanent_personal_cc(app):
    """Επιστολή προς ionian.secretary@nglgreece.gr: ΧΩΡΙΣ μόνιμη κοινοποίηση σε προσωπικό email (καταργήθηκε ο κανόνας)."""
    app.connect_local()
    app.go('/letters/new').fill(recipient_name='ΕπΜΓρ. Ιονίων Νήσων', recipient_email='ionian.secretary@nglgreece.gr', subject='Ιόνια', body='Κείμενο.')
    app.click('💾 Αποθήκευση')
    app.page.wait_for_url('**/#/letters/1')
    href = app.page.get_attribute('a.btn[href*="mail.google.com"]', 'href')
    assert 'rokashotels' not in href and 'to=ionian.secretary%40nglgreece.gr' in href, href
    assert 'rokashotels' not in app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return String(db.setting('letter_cc_rules') || ''); }")


def test_letter_sender_choice_and_preview_before_send(app):
    """Επιστολή: επιλογή λογαριασμού αποστολής (grand.secretary@ ή info@)· πριν την αποστολή προεπισκόπηση και επιβεβαίωση."""
    app.connect_local()
    sent, profile = [], {'emailAddress': 'grand.secretary@nglgreece.gr'}

    def gmail(route, request):
        if request.url.endswith('/profile'):
            return route.fulfill(json=profile)
        sent.append(json.loads(request.post_data or '{}'))
        return route.fulfill(json={'id': 'm-1'})
    app.page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_FAKE, content_type='text/javascript'))
    app.page.route('https://gmail.googleapis.com/**', gmail)
    tid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      return db.save('x', (tx) => { tx.setting('google_client_id', 'test.apps.googleusercontent.com'); tx.setting('mail_from_official', 'grand.secretary@nglgreece.gr'); // όλα από info@ — εδώ ρητά άλλος λογαριασμός για τη δοκιμή επιλογής
        return tx.insert('letter_templates', { name: 'Έγκριση Κανονισμού', active: 1, subject: 'Έγκριση Κανονισμού', body: 'Εγκρίνεται ο Κανονισμός.', mail_kind: 'general' }).id; }); }""")
    app.go(f'/templates/edit/{tid}')
    assert app.page.input_value('[name=mail_kind]') == 'general'
    app.go('/letters/new')
    app.page.select_option('#tplSel', str(tid))
    app.fill(recipient_name='Στοά', recipient_email='lodge@example.com')
    app.click('✅ Έτοιμη: Αποθήκευση & απόδοση αρ. πρωτοκόλλου')
    app.page.wait_for_url('**/#/letters/1')
    app.page.wait_for_selector('[data-ms=send]')
    # το πρότυπο ορίζει info@· αλλαγή σε grand.secretary@ για αυτή την επιστολή
    assert app.page.input_value('[data-ms=from]') == 'general' and 'info@nglgreece.gr' in app.page.inner_text('[data-ms=send]')
    app.page.select_option('[data-ms=from]', 'official')
    app.page.wait_for_function("document.querySelector('[data-ms=send]') && document.querySelector('[data-ms=send]').textContent.includes('grand.secretary@')")
    app.page.wait_for_function("import('./core/store.js').then((m) => m.db.get('letters', 1).mail_kind === 'official')")
    app.page.wait_for_selector('[data-ms=send]')
    assert 'grand.secretary@' in app.page.inner_text('[data-ms=send]')
    app.page.click('[data-ms=send]')
    app.page.wait_for_selector('.send-preview')
    pv = preview_text(app)
    assert 'grand.secretary@nglgreece.gr' in pv and 'lodge@example.com' in pv and 'Έγκριση Κανονισμού' in pv and '.pdf' in pv
    body = app.page.frame_locator('.send-preview-body').locator('body').inner_text()
    assert 'Εγκρίνεται ο Κανονισμός.' in body and 'Με αφοσίωση και εκτίμηση' in body, body  # με τον χαιρετισμό και την υπογραφή
    app.page.click('.send-preview [data-no]')  # Άκυρο → δεν στέλνεται τίποτα
    assert app.page.locator('.send-preview').count() == 0 and not sent
    # χειρόγραφο email στην Κοιν. και επαφή στο Bcc
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => tx.insert('contacts', { name: 'Σπυρίδων Ρόκας', emails: ['spiros@rokashotels.gr'], labels: [] })); }")
    app.page.fill('.ms-input[data-f=cc]', 'manual@example.com')
    app.pick('.ms-pick[data-pick=bcc]', 'Ρόκας')
    assert app.page.input_value('.ms-input[data-f=bcc]') == 'administration@nglgreece.gr, spiros@rokashotels.gr'  # + σταθερό Bcc κάθε επιστολής
    app.page.click('[data-ms=send]')
    assert 'manual@example.com' in preview_text(app) and 'spiros@rokashotels.gr' in preview_text(app)
    app.page.click('.send-preview [data-yes]')
    app.page.wait_for_selector('.ms-ok', timeout=30000)
    mime = base64.urlsafe_b64decode(sent[0]['raw'] + '=' * (-len(sent[0]['raw']) % 4)).decode()
    assert 'From: grand.secretary@nglgreece.gr' in mime and 'To: lodge@example.com' in mime and 'Cc: manual@example.com' in mime and 'Bcc: administration@nglgreece.gr, spiros@rokashotels.gr' in mime, mime[:600]


def test_protocol_field_in_subject_and_official_font(app):
    """{Αριθμός Πρωτοκόλλου} και στο θέμα· τα έντυπα με Noto Serif (αριθμοί στην ίδια γραμμή)."""
    app.connect_local()
    app.go('/letters/new').fill(subject='Έγκριση Κανονισμού με Αρ. Πρωτ. {Αριθμός Πρωτοκόλλου} για την Στοά', body='Κείμενο.')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    assert 'Θέμα: Έγκριση Κανονισμού με Αρ. Πρωτ. 20545 για την Στοά' in app.page.inner_text('.print-area .paper')
    assert 'Αρ. Πρωτ. 20545 για' in app.page.inner_text('.mailsheet')  # και στο θέμα του email
    app.page.evaluate("document.fonts.ready")
    ff = app.page.evaluate("getComputedStyle(document.querySelector('.print-area .paper')).fontFamily")
    assert ff.startswith('"Noto Serif"'), ff
    assert app.page.evaluate("document.fonts.check(\"16px 'Noto Serif'\", '20545 Αρ.')")
    app.go('/letters')
    assert 'Αρ. Πρωτ. 20545 για' in app.text()


def test_regulation_approval_stamp_and_pdf(app, tmp_path):
    """Έγκριση Εσωτερικού Κανονισμού: «ΕΙΔΙΚΟ ΣΗΜΑ» → ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ· δεύτερο PDF (Κανονισμός) στο email και στο Αρχείο."""
    app.connect_local()
    reg = tmp_path / 'Κανονισμός ΟΜΗΡΟΣ.pdf'
    import pypdf
    w = pypdf.PdfWriter(); w.add_blank_page(595, 842); w.add_blank_page(595, 842); w.add_blank_page(842, 595)
    buf = io.BytesIO(); w.write(buf); reg.write_bytes(buf.getvalue())
    sent = []

    def gmail(route, request):
        if request.url.endswith('/profile'):
            return route.fulfill(json={'emailAddress': 'info@nglgreece.gr'})
        sent.append(json.loads(request.post_data or '{}'))
        return route.fulfill(json={'id': 'm-1'})
    app.page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_FAKE, content_type='text/javascript'))
    app.page.route('https://gmail.googleapis.com/**', gmail)
    tid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      return db.save('x', (tx) => { tx.setting('google_client_id', 'test.apps.googleusercontent.com');
        return tx.insert('letter_templates', { name: 'Έγκριση Εσωτερικού Κανονισμού', active: 1, subject: 'Έγκριση Εσωτερικού Κανονισμού με Αρ. Πρωτ. {Αριθμός Πρωτοκόλλου}', body: 'Εγκρίνεται ο Κανονισμός με Αρ. Πρωτ. {Αρ. Πρωτ.}.' }).id; }); }""")
    app.go('/letters/new')
    assert app.page.locator('#protoBox').is_hidden()
    app.page.select_option('#tplSel', str(tid))
    # η επιλογή του προτύπου ανοίγει αμέσως το ΕΙΔΙΚΟ ΣΗΜΑ ΕΓΚΡΙΣΗΣ
    app.page.wait_for_selector('.approval-app canvas')
    app.page.click('.approval-app .gprev-bar [data-no]')
    app.page.wait_for_selector('.approval-app', state='detached')
    assert app.page.locator('[data-act=approvalStamp]').is_visible() and 'ΕΙΔΙΚΟ ΣΗΜΑ ΕΓΚΡΙΣΗΣ ΕΣΩΤ. ΚΑΝΟΝΙΣΜΟΥ' in app.page.inner_text('#protoBox')
    app.fill(recipient_name='Γραμματέα της Στοάς «ΟΜΗΡΟΣ» υπ’ αριθ. 59', recipient_email='omiros59@example.com')
    app.page.click('[data-act=approvalStamp]')
    app.page.wait_for_selector('.approval-app canvas')
    assert app.page.input_value('.approval-app [data-k=protocol]') == '20545' and app.page.input_value('.approval-app [data-k=lodge]') == '59'
    assert 'ΟΜΗΡΟΣ' in app.page.inner_text('.approval-detail')
    app.page.fill('.approval-app [data-k=search]', 'ΚΑΠΟΔΙΣΤΡ')
    assert app.page.locator('.approval-app [data-k=lodge] option').count() == 3  # κενή + η επιλεγμένη 59 + 92
    with app.page.expect_download() as dl:
        app.page.click('.approval-app [data-jpeg]')
    assert dl.value.suggested_filename.startswith('ΑρΠρωτοκόλλου_20545_') and Path(dl.value.path()).read_bytes()[:3] == b'\xff\xd8\xff'
    app.page.click('.approval-app [data-use]')
    app.page.wait_for_selector('#protoBox .proto-preview img.proto-img')
    assert app.page.input_value('[name=protocol_image]').startswith('data:image/png;base64,')
    app.page.fill('[name=reg_history]', '1η φορά ενεκρίθη υπό του Μεγάλου Διδασκάλου κατά τον μήνα Οκτώβριο του έτους 2024.')
    app.page.set_input_files('#regFile', str(reg))
    assert 'Κανονισμός ΟΜΗΡΟΣ.pdf' in app.page.inner_text('#protoBox .reg-name')
    app.click('✅ Έτοιμη: Αποθήκευση & απόδοση αρ. πρωτοκόλλου')
    app.page.wait_for_url('**/#/letters/1')
    l = app.page.evaluate("async () => (await import('./core/store.js')).db.get('letters', 1)")
    assert l['reg_name'] == 'Κανονισμός ΟΜΗΡΟΣ.pdf' and l['reg_file'].startswith('letters/kanonismos-1-') and l['protocol_image']
    # «Αποθήκευση»: η Στοά του σήματος φυλάσσεται, ο αριθμός πρωτοκόλλου μπαίνει παντού, τελικό PDF Κανονισμού
    assert l['reg_history'].startswith('1η φορά ενεκρίθη') and 'Σύντομο ιστορικό εγκρίσεων Εσωτερικού Κανονισμού' in app.page.inner_text('.print-area .reg-history')
    assert l['approval_lodge'] == '59' and '{' not in l['subject'] and '20545' in l['subject'] and '20545' in l['body']
    assert l['reg_final_file'] == 'letters/kanonismos-1-final.pdf' and l['reg_final_of'] == l['reg_file'] and l['reg_final_name'] == '20545 - ΕΓΚΕΚΡΙΜΕΝΟΣ - Κανονισμός ΟΜΗΡΟΣ.pdf'
    assert app.page.locator('.print-area .proto-img').count() == 1
    with app.page.expect_download() as dl:
        app.page.click('[data-act=regpdf]')
    assert dl.value.suggested_filename == '20545 - ΕΓΚΕΚΡΙΜΕΝΟΣ - Κανονισμός ΟΜΗΡΟΣ.pdf'
    fin = pypdf.PdfReader(dl.value.path())
    cover = len(fin.pages) - 3
    assert cover >= 1  # εξώφυλλο: η επιστολή έγκρισης (όλες οι σελίδες της)
    for pg in fin.pages[cover:]:  # κάθε σελίδα του Κανονισμού: η αρχική σελίδα (σμικρυμένη) + το ειδικό σήμα στο κάτω μέρος
        xo = pg['/Resources']['/XObject']
        assert sum(1 for k in xo if xo[k].get('/Subtype') == '/Image') == 1 and sum(1 for k in xo if xo[k].get('/Subtype') == '/Form') == 1
    assert [round(float(p.mediabox.width)) for p in fin.pages[cover:]] == [595, 595, 842]
    with app.page.expect_download() as dl:
        app.page.click('[data-act=regorig]')
    assert dl.value.suggested_filename == 'Κανονισμός ΟΜΗΡΟΣ.pdf' and len(pypdf.PdfReader(dl.value.path()).pages) == 3
    # «⬇ PDF / Εκτύπωση»: επιλογή εισαγωγικής επιστολής ή ολικού PDF (προεπιλογή: ολικό)
    assert app.page.input_value('[name=pdf_scope]') == 'full' and app.page.locator('[data-act=pdf]').count() == 0
    with app.page.expect_download() as dl:
        app.page.click('[data-act=pdfpick]')
    assert dl.value.suggested_filename == '20545 - ΕΓΚΕΚΡΙΜΕΝΟΣ - Κανονισμός ΟΜΗΡΟΣ.pdf' and len(pypdf.PdfReader(dl.value.path()).pages) == len(fin.pages)
    app.page.evaluate("() => { window.__printed = 0; window.print = () => { window.__printed++; }; }")
    app.page.select_option('[name=pdf_scope]', 'intro')
    app.page.click('[data-act=pdfpick]')
    app.page.wait_for_function('window.__printed === 1')
    # η ίδια επιλογή στη σελίδα προεπισκόπησης
    app.go('/letters/1/preview')
    assert app.page.input_value('[name=pdf_scope]') == 'full'
    with app.page.expect_download() as dl:
        app.page.click('[data-act=pdf]')
    assert dl.value.suggested_filename == '20545 - ΕΓΚΕΚΡΙΜΕΝΟΣ - Κανονισμός ΟΜΗΡΟΣ.pdf' and len(pypdf.PdfReader(dl.value.path()).pages) == len(fin.pages)
    app.page.select_option('[name=pdf_scope]', 'intro')
    with app.page.expect_download() as dl:
        app.page.click('[data-act=pdf]')
    assert len(pypdf.PdfReader(dl.value.path()).pages) == cover
    app.go('/letters/1')
    # «☁ Αποθήκευση στο Drive»: το ολικό PDF (εισαγωγική επιστολή + εγκεκριμένος Κανονισμός)
    uploads = []

    def gapi(route, request):
        if request.method == 'GET':
            return route.fulfill(json={'files': []})
        body = request.post_data_buffer or b''
        i = body.find(b'%PDF')
        uploads.append({'name': re.search(rb'"name":"([^"]+)"', body).group(1).decode(), 'pages': len(pypdf.PdfReader(io.BytesIO(body[i:body.rfind(b'%%EOF') + 5])).pages)})
        return route.fulfill(json={'id': 'f1', 'webViewLink': 'https://drive.google.com/file/d/f1/view'})
    app.page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_FAKE, content_type='text/javascript'))
    app.page.route('https://www.googleapis.com/**', gapi)
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => tx.setting('google_client_id', 'test.apps.googleusercontent.com')); }")
    app.go('/letters/1')
    assert 'Ολικό PDF (επιστολή + Κανονισμός)' in app.page.inner_text('.drivebox')
    app.page.locator('[data-act=drive]').click()
    app.page.wait_for_selector('text=✓ Στο Drive', timeout=30000)
    assert uploads == [{'name': '20545 - ΕΓΚΕΚΡΙΜΕΝΟΣ - Κανονισμός ΟΜΗΡΟΣ.pdf', 'pages': len(fin.pages)}]
    # email: το PDF της επιστολής και (επιλεγμένος) ο Κανονισμός
    app.page.wait_for_selector('[data-extra="0"]')
    assert app.page.is_checked('[data-extra="0"]')
    app.page.click('[data-ms=send]')
    assert 'Κανονισμός ΟΜΗΡΟΣ.pdf' in app.page.inner_text('.send-preview')
    app.page.click('.send-preview [data-yes]')
    app.page.wait_for_selector('.ms-ok', timeout=30000)
    mime = base64.urlsafe_b64decode(sent[0]['raw'] + '=' * (-len(sent[0]['raw']) % 4)).decode()
    assert mime.count('Content-Type: application/pdf') == 2 and 'Subject: =?UTF-8?B?' in mime
    # χωρίς τον Κανονισμό όταν δεν τον θέλω
    app.go('/letters/1'); app.page.wait_for_selector('[data-extra="0"]')
    app.page.uncheck('[data-extra="0"]')
    app.page.click('[data-ms=send]'); app.page.click('.send-preview [data-yes]')
    app.page.wait_for_selector('.ms-ok', timeout=30000)
    mime = base64.urlsafe_b64decode(sent[1]['raw'] + '=' * (-len(sent[1]['raw']) % 4)).decode()
    assert mime.count('Content-Type: application/pdf') == 1
    # Αρχείο Επιστολών: ο Κανονισμός μαζί με την επιστολή
    app.go('/letters')
    with app.page.expect_download() as dl:
        app.page.locator('tr', has_text='ΟΜΗΡΟΣ').locator('[data-act=regpdf]').click()
    assert dl.value.suggested_filename == '20545 - ΕΓΚΕΚΡΙΜΕΝΟΣ - Κανονισμός ΟΜΗΡΟΣ.pdf'


def test_protocol_suggested_or_manual(app):
    """Το «Έτοιμο» προτείνει τον επόμενο αριθμό πρωτοκόλλου· μπορεί να γραφτεί άλλος, και να αλλάξει αργότερα."""
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    assert app.page.input_value('[name=protocol_seq]') == '20545'  # προτείνεται ο επόμενος· ο χρήστης γράφει τον τελικό
    app.fill(matter='διορισμού Μεγάλων Αξιωματικών')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.pick('.registry-search', 'Παπαδ')
    app.page.fill('[name=protocol_seq]', '21000')
    app.page.wait_for_function("() => document.querySelector('#dprev .dec-no').innerText.includes('και με αριθμ. πρωτ. 21000')")
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/1')
    assert 'Αρ. Πρωτ.: 21000' in app.text()
    app.click('✅ Έτοιμο: απόδοση αρ. πρωτοκόλλου')
    app.page.wait_for_selector('text=Το Διάταγμα είναι έτοιμο')
    assert 'Αρ. Πρωτ.: 21000' in app.text()
    # η αρίθμηση συνεχίζει μετά τον χειροκίνητο αριθμό (ο προτεινόμενος γίνεται δεκτός με OK)
    app.page.evaluate("window.prompt = (m, d) => d")
    app.go('/letters/new').fill(subject='Επόμενη', body='x').click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    assert 'Αρ. Πρωτ.: 21001' in app.text()
    # αλλαγή αριθμού σε ήδη αριθμημένο Διάταγμα
    app.go('/decrees/1')
    app.page.evaluate("window.prompt = () => '20999'")
    app.click('✏ Αλλαγή αρ. πρωτοκόλλου')
    app.page.wait_for_selector('text=άλλαξε σε 20999')
    assert 'Αρ. Πρωτ.: 20999' in app.text()
    # ακύρωση: τίποτα δεν αλλάζει
    app.go('/letters/new').fill(subject='Ακυρωμένη', body='x')
    app.page.evaluate("window.prompt = () => null")
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_timeout(300)
    assert app.page.url.endswith('#/letters/new')
    # «Αποθήκευση» με Κατάσταση «Έτοιμη» ρωτά επίσης
    app.page.evaluate("window.prompt = () => '21500'")
    app.fill(status='ready').click('💾 Αποθήκευση')
    app.page.wait_for_url('**/#/letters/2')
    assert 'Αρ. Πρωτ.: 21500' in app.text()
    # επιστολή Επίσκεψης (PDF από τη σελίδα Επισκέψεων)
    vseq = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); window.prompt = () => '22000';
      const id = await db.save('v', (tx) => tx.insert('visits', { lodge: 'ΑΛΦΑ', lodge_number: '1', visit_date: '2026-11-01' }).id);
      return (await (await import('./modules/letters.js')).ensureVisitLetter(db.get('visits', id))).protocol_seq; }""")
    assert vseq == 22000
    seqs = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return [db.all('letters').map((l) => l.protocol_seq), db.all('decree_documents').map((d) => d.protocol_seq)]; }")
    assert seqs == [[21001, 21500, 22000], [20999]], seqs

def test_recipient_lodge_fills_template_subject(app):
    """Η Στοά που επιλέγεται στον «Παραλήπτη από τον Κατάλογο» συμπληρώνει τα {Στοά} / {Αρ. Στοάς} του θέματος."""
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { const l = tx.find('lodges', (x) => x.number === '32'); tx.update('lodges', l.id, { secretary_email: 'dioni.secretary@example.com' });
        tx.insert('letter_templates', { name: 'Θέμα Στοάς', active: 1, subject: 'Ενημέρωση — Στοά «{Στοά}» αρ. {Αρ. Στοάς}', body: 'Κείμενο προς τη Στοά {Στοά}.' }); }); }""")
    app.go('/letters/new')
    app.page.select_option('#tplSel', label=app.page.locator('#tplSel option', has_text='. Θέμα Στοάς').last.inner_text())
    app.pick('#rcptPick', 'ΔΙΩΝΗ')
    assert app.page.input_value('[name=subject]') == 'Ενημέρωση — Στοά «ΔΙΩΝΗ» αρ. 32'
    assert app.page.input_value('[name=body]') == 'Κείμενο προς τη Στοά ΔΙΩΝΗ.'
    assert rcpt_main(app) == 'dioni.secretary@example.com'


def test_letter_protocol_image_below_seal_centered(app, tmp_path):
    """Πρότυπο με {Αρ. Πρωτ.}: η νέα επιστολή ζητά «ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ», που μπαίνει κάτω από τη σφραγίδα, στο κέντρο, ~400×200."""
    import base64
    png = tmp_path / 'stamp.png'
    png.write_bytes(base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='))
    app.connect_local()
    ids = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      return db.save('x', (tx) => [tx.insert('letter_templates', { name: 'Έγκριση εντύπου', active: 1, subject: 'Έγκριση', body: 'Ο αριθμός Πρωτοκόλλου {Αρ. Πρωτ.: } θα αναγραφεί.' }).id,
        tx.insert('letter_templates', { name: 'Απλό', active: 1, subject: 'Απλό', body: 'Κείμενο.' }).id]); }""")
    app.go(f'/templates/edit/{ids[0]}')
    assert 'ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ: ζητείται στη νέα επιστολή' in app.text()
    app.go('/letters/new')
    assert app.page.locator('#protoBox').is_hidden()
    app.page.select_option('#tplSel', str(ids[1]))
    assert app.page.locator('#protoBox').is_hidden()
    app.page.once('dialog', lambda d: d.accept())
    app.page.select_option('#tplSel', str(ids[0]))
    assert app.page.locator('#protoBox').is_visible() and 'ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ' in app.page.inner_text('#protoBox')
    app.page.set_input_files('#protoImgFile', str(png))
    app.page.wait_for_selector('#protoBox .proto-preview img.proto-img')
    app.fill(recipient_name='Παραλήπτης')
    app.click('💾 Αποθήκευση')
    app.page.wait_for_url('**/#/letters/1')
    assert app.page.evaluate("async () => (await import('./core/store.js')).db.get('letters', 1).protocol_image").startswith('data:image/png;base64,')
    box = lambda sel: app.page.locator('.print-area .paper ' + sel).bounding_box()
    seal, proto, sign, paper = box('.seal-img'), box('.proto-img'), box('.sign'), box('')
    assert proto['y'] >= seal['y'] + seal['height'] and proto['y'] >= sign['y'] + sign['height']  # κάτω από σφραγίδα/υπογραφή, χωρίς επικάλυψη
    assert abs((proto['x'] + proto['width'] / 2) - (paper['x'] + paper['width'] / 2)) < 3  # στο κέντρο
    assert 380 <= proto['width'] <= 420 and 190 <= proto['height'] <= 210, proto
    # «Νέα πάνω σε αυτή» δεν παίρνει την εικόνα (κάθε έγκριση έχει τη δική της)· επιστολή χωρίς εικόνα: τίποτα δίπλα στη σφραγίδα
    app.go('/letters/new').fill(subject='Χωρίς', body='x').click('💾 Αποθήκευση')
    app.page.wait_for_url('**/#/letters/2')
    assert app.page.locator('.print-area .proto-img').count() == 0


def test_template_representative_field_and_day_article(app):
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []);
        const l = tx.find('lodges', (x) => x.number === '32'); tx.update('lodges', l.id, { secretary_email: 'dioni.secretary@example.com' });
        const r = tx.insert('reps', { surname: 'Νικολαΐδης', name: 'Αθανάσιος', office: 'Βοηθός Μέγας Διδάσκαλος', rep_rank: 'Πανσεβάσμιος Αδ.', email: 'rep@example.com' });
        tx.insert('visits', { visit_date: '2099-10-09', lodge: 'ΔΙΩΝΗ', lodge_number: '32', location: '', province: 'ΕπΜΣτ. Πελοποννήσου & Δυτικής Ελλάδας', rep_id: r.id, notes: '' });
        tx.insert('letter_templates', { name: 'Εκπροσώπηση', active: 1, body: 'Κατ’ εντολήν του Μεγάλου Διδασκάλου, κατά τις εργασίες της Στοάς {Στοά} υπ’ αρ. {Αρ. Στοάς}, την  {ημέρα}, {ημερομηνία}, θα παραστεί επισήμως ο εκπρόσωπος του Μεγάλου Διδασκάλου, {Εκπρόσωπος}.' }); }); }""")
    app.go('/templates/new')
    assert '{Εκπρόσωπος} = ο Εκπρόσωπος της Επίσκεψης' in app.text()
    app.go('/templates')
    assert app.page.locator('table th').first.inner_text().strip() == 'Αρ.'
    app.go('/letters/new')
    app.page.select_option('#tplSel', label=app.page.locator('#tplSel option', has_text='. Εκπροσώπηση').last.inner_text())
    # Στοά + ημερομηνία → βρίσκει την Επίσκεψη και τον Εκπρόσωπό της
    app.page.fill('#fillLodge', '32 · ΔΙΩΝΗ'); app.page.dispatch_event('#fillLodge', 'change')
    app.page.fill('#fillDate', '2099-10-09'); app.page.dispatch_event('#fillDate', 'change')
    body = app.page.input_value('[name=body]')
    assert 'υπ’ αρ. 32, την Παρασκευή, 9 Οκτωβρίου 2099, θα παραστεί' in body, body
    assert 'Μεγάλου Διδασκάλου, Πανσεβάσμιος Αδ. Αθανάσιος Νικολαΐδης, Βοηθός Μέγας Διδάσκαλος.' in body, body
    assert 'rep@example.com' in app.page.input_value('[name=recipient_email]')
    # η επιστολή από τη «Συμπλήρωση από τη βάση» συνδέεται με την Επίσκεψη
    vid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('visits').find((v) => v.lodge_number === '32').id")
    assert app.page.input_value('[name=visit_id]') == str(vid)
    app.page.fill('[name=subject]', 'Δοκιμή εκπροσώπησης')
    app.click('💾 Αποθήκευση')
    app.page.wait_for_url('**/#/letters/*')
    assert app.page.evaluate("async () => (await import('./core/store.js')).db.all('letters').at(-1).visit_id") == vid


def test_old_visit_letter_link_uses_representation_template(app):
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []);
        const r = tx.insert('reps', { surname: 'Νικολαΐδης', name: 'Αθανάσιος', office: 'Βοηθός Μέγας Διδάσκαλος', rep_rank: 'Πανσεβάσμιος Αδ.', email: 'rep@example.com' });
        tx.insert('visits', { visit_date: '2099-10-09', lodge: 'ΔΙΩΝΗ', lodge_number: '32', location: '', province: 'ΕπΜΣτ. Πελοποννήσου & Δυτικής Ελλάδας', rep_id: r.id, notes: '' }); }); }""")
    from urllib.parse import urlencode
    q = urlencode({'to_name': 'ΕπΜΓρ. · Χ', 'subject': 'Εκπροσώπηση ΜΔ — Εγκατάσταση Σεβασμίου Σ.Σ. «ΔΙΩΝΗ» Αρ. 32 — Παρασκευή 09/10/2099',
                   'body': 'Αγαπητέ Αδελφέ ΕπΜΓρ.,\n\nΣας γνωρίζουμε ότι … θα εκπροσωπήσουν οι κάτωθι Αδελφοί:\n\nΚοινοποιείται στον …', 'category': 'ΕΠΙΣΚΕΨΗ'})
    app.go('/letters/new?' + q)
    body = app.page.input_value('[name=body]')
    # ο Βοηθός ΜΔ: το κείμενο της Επίσημης Επίσκεψης του ΜΔ, με τον ίδιο στη θέση του ΜΔ
    assert body.startswith('Αγαπητέ Αδ. Γραμματεύ,') and 'ΕπΜΓρ' not in body and 'συμφώνως με την πρόσκλησή σας, θα παραστεί επισήμως ο Βοηθός Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος, Πανσεβάσμιος Αδ. Αθανάσιος Νικολαΐδης.' in body, body
    assert 'Κανόνα 122' in body and 'εκπρόσωπος' not in body and 'Μπενετάτος' not in body
    assert app.page.input_value('[name=subject]').startswith('Επίσημη Επίσκεψη Βοηθού ΜΔ εις την Στοάν «ΔΙΩΝΗ»')
    assert 'Επίσημη επίσκεψη του Μεγάλου Διδασκάλου' in app.page.locator('#tplSel option:checked').inner_text()
    # Προς: η Στοά · Κοιν.: η Επαρχιακή Μεγάλη Γραμματεία της (χωρίς τους σταθερούς παραλήπτες όλων των Επαρχιών)
    assert app.page.input_value('[name=cc_name]') == 'Επαρχιακή Μεγάλη Γραμματεία Πελοποννήσου και Δυτικής Ελλάδας'
    assert app.page.input_value('[name=recipient_name]').startswith('τον Γραμματέα της Στοάς «ΔΙΩΝΗ»')
    assert 'athens.secretary@nglgreece.gr' not in app.page.input_value('[name=recipient_email]') + app.page.input_value('[name=cc_email]')


def test_visit_email_gmail_draft_with_pdf_and_bcc(app):
    drafts = []

    def gmail(route, request):
        drafts.append({'auth': request.headers.get('authorization'), 'json': json.loads(request.post_data or '{}')})
        return route.fulfill(json={'id': 'r-1', 'message': {'id': 'abc123'}})
    app.page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_FAKE, content_type='text/javascript'))
    app.page.route('https://gmail.googleapis.com/**', gmail)
    app.page.context.route('https://mail.google.com/**', lambda r: r.fulfill(body='gmail', content_type='text/html'))
    app.page.on('dialog', lambda d: d.accept())
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []); tx.setting('gm_email', 'gm@example.com'); tx.setting('google_client_id', 'test.apps.googleusercontent.com');
        tx.setting('visit_bcc', 'Α Β <b1@example.com>, rep@example.com, b2@example.com');
        const r = tx.insert('reps', { surname: 'Νικολαΐδης', name: 'Αθανάσιος', office: 'Μέγας Καγκελάριος', rep_rank: 'Πανσεβάσμιος Αδ.', email: 'rep@example.com' });
        tx.insert('visits', { visit_date: '2099-10-09', lodge: 'ΔΙΩΝΗ', lodge_number: '32', location: '', province: 'ΕπΜΣτ. Πελοποννήσου & Δυτικής Ελλάδας', rep_id: r.id, notes: '' }); }); }""")
    app.go('/visits')
    app.page.locator('.vcard a:has-text("✉ Email προς Στοά (Εκπροσώπηση)")').first.click()
    app.page.wait_for_selector('.mailsheet .ms-head')
    assert app.page.input_value('[name=bcc]') == 'b1@example.com, b2@example.com'  # χωρίς τον εκπρόσωπο (ήδη σε Κοιν.)
    assert 'info@nglgreece.gr' in app.text('.mailsheet')
    with app.page.expect_popup() as pop:
        app.page.locator('[data-ms=go]').click()
    app.page.wait_for_selector('text=Πρόχειρα', timeout=30000)
    assert len(drafts) == 1 and drafts[0]['auth'] == 'Bearer g-token'
    raw = drafts[0]['json']['message']['raw']
    mime = base64.urlsafe_b64decode(raw + '=' * (-len(raw) % 4)).decode()
    assert 'From: info@nglgreece.gr' in mime and 'To: secretary.pr.pwg.nglgreece@gmail.com' in mime
    subj = mime.split('Subject: ')[1].split('\r\n')[0]
    assert subj.startswith('=?UTF-8?B?') and base64.b64decode(subj[10:-2]).decode().startswith('20545 - Εκπροσώπηση'), subj  # Αρ. Πρωτ. μπροστά στο θέμα
    assert 'Cc: rep@example.com, gm@example.com' in mime and 'Bcc: b1@example.com, b2@example.com' in mime
    txt = base64.b64decode(mime.split('Content-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0].replace('\r\n', '')).decode()
    assert 'Αγαπητέ Αδ. Γραμματεύ,\nΚοιν.: Επαρχιακή Μεγάλη Γραμματεία Πελοποννήσου και Δυτικής Ελλάδας\n' in txt, txt[:300]  # η κοινοποίηση φαίνεται στο κείμενο
    assert txt.startswith('ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ\nΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ\n\n') and txt.count('ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ') == 1, txt[:80]
    html = base64.b64decode(mime.split('Content-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0].replace('\r\n', '')).decode()
    assert 'src="cid:nglg-emblem"' in html and 'height:96px' in html and 'font-weight:bold;font-size:16px' in html and '>ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ<' in html and '>Μεγάλη Γραμματεία<' in html
    assert html.count('ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ') == 1 and 'Content-ID: <nglg-emblem>' in mime
    logo = mime.split('Content-ID: <nglg-emblem>')[1].split('\r\n\r\n', 1)[1].split('\r\n--')[0].replace('\r\n', '')
    assert base64.b64decode(logo)[:4] == b'\x89PNG'
    assert base64.b64decode(logo) == open('img/email_emblem.png', 'rb').read()  # από το info@: ο έγχρωμος θυρεός «ΕΓΩ ΕΙΜΙ Ο ΩΝ»
    assert 'Content-Type: application/pdf' in mime and "filename*=UTF-8''20545%20-%20%CE%95%CE%A0%CE%99%CE%A3%CE%9A%CE%95%CE%A8%CE%97" in mime
    pdf_b64 = mime.split("filename*=UTF-8''")[1].split('\r\n\r\n', 1)[1].split('\r\n--')[0].replace('\r\n', '')
    assert base64.b64decode(pdf_b64)[:4] == b'%PDF'
    pop.value.wait_for_url('**/mail.google.com/**')
    assert pop.value.url.startswith('https://mail.google.com/mail/u/info%40nglgreece.gr/#drafts?compose=abc123'), pop.value.url
    # η επιστολή της Επίσκεψης καταχωρίστηκε Έτοιμη με αρ. πρωτοκόλλου
    ls = app.page.evaluate("async () => (await import('./core/store.js')).db.all('letters')")
    assert len(ls) == 1 and ls[0]['status'] == 'ready' and ls[0]['protocol_seq'] == 20545 and ls[0]['visit_id']
    # στην προβολή της επιστολής: ίδια καρτέλα Gmail
    app.go(f"/letters/{ls[0]['id']}")
    app.page.wait_for_selector('.mailsheet .ms-head')
    assert 'b1@example.com' in app.page.input_value('.mailsheet .ms-input[data-f=bcc]')
    # άμεση αποστολή από info@: έλεγχος λογαριασμού, αποστολή, σημείωση «ενημερώθηκε»
    sent, profile = [], {'emailAddress': 'other@example.com'}

    def gmail2(route, request):
        if request.url.endswith('/profile'):
            return route.fulfill(json=profile)
        sent.append(json.loads(request.post_data or '{}'))
        return route.fulfill(json={'id': 'm-1'})
    app.page.unroute('https://gmail.googleapis.com/**')
    app.page.route('https://gmail.googleapis.com/**', gmail2)
    vid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('visits')[0].id")
    app.go(f'/visits/notify?ids={vid}&back=list')
    app.page.wait_for_selector('[data-ms=send]')
    assert 'Αποστολή τώρα από info@nglgreece.gr' in app.page.inner_text('[data-ms=send]')
    assert app.page.input_value('[name=subject]').startswith('20545 - Εκπροσώπηση ΜΔ εις την Στοάν «ΔΙΩΝΗ»')
    app.page.click('[data-ms=send]')
    app.page.click('.send-preview [data-yes]')
    app.page.wait_for_selector('.ms-state .warn', timeout=30000)
    assert 'other@example.com' in app.text('.ms-state') and not sent  # λάθος λογαριασμός → δεν στάλθηκε
    profile['emailAddress'] = 'info@nglgreece.gr'
    app.page.click('[data-ms=send]')
    app.page.click('.send-preview [data-yes]')
    app.page.wait_for_url('**/#/visits', timeout=30000)
    assert len(sent) == 1
    mime = base64.urlsafe_b64decode(sent[0]['raw'] + '=' * (-len(sent[0]['raw']) % 4)).decode()
    assert 'From: info@nglgreece.gr' in mime and 'Bcc: b1@example.com, b2@example.com' in mime and 'Content-Type: application/pdf' in mime
    v = app.page.evaluate("async () => (await import('./core/store.js')).db.all('visits')[0]")
    assert v.get('prov_notified_at') and v.get('rep_notified_at'), v


EP_TSV = '\n'.join([
    'Α/Α\tΕΝΕΡΓΟΣ\tΤίτλος αξιώματος κατά το Σύνταγμα\tΠροσφώνηση\tΟνοματεπώνυμο\tΑνώτατο αξίωμα / βαθμός\tΕΠΑΡΧΙΑ / ΣΤΟΑ Μ ΕΠΙΜ\tΑρ. διατάγματος ανώτατου αξιώματος\tΈτος ανώτατου βαθμού\tΤΜΔ\tΔΙΑΤΑΓΜΑ ΤΜΔ -ΕΤΟΣ\tΕν ενεργεία αξίωμα / διάταγμα',
    '1\tΝΑΙ\tΜέγας Ευχέτης\tΛίαν Σεβάσμιος\tΕπετηριδάκης Αλέξιος\tΜέγας Ευχέτης\t\t502\t2026\t\t\tΜέγας Ευχέτης 502/2026',
    '2\tΟΧΙ\tΠρώην Πρώτος Μέγας Επόπτης\tΠανσεβάσμιος\tΔοκιμαστής Βασίλειος\tΠρώην Πρώτος Μέγας Επόπτης\tΑΘΗΝΩΝ\t414\t2024\tΤΜΔ\t\t',
    '3\tΟΧΙ\tΠρώην Μέγας Ξιφοφόρος\tΛίαν Σεβάσμιος\tΆγνωστος Ξένος\tΠρώην Μέγας Ξιφοφόρος\t\t362\t2021\t\t\t',
])


def test_epeteirida_table_import_filters_edit_and_member(app):
    app.connect_local()
    mid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      return db.save('x', (tx) => { tx.insert('member_registry', { surname: 'Επετηριδάκης', first_name: 'Αλέξιος', active: 1 });
        return tx.insert('member_registry', { registry_no: 1777, surname: 'Δοκιμαστής', first_name: 'Βασίλειος', email: 'dok@example.com', active: 1 }).id; }); }""")
    app.go('/epeteirida/pinakas')
    app.page.locator('summary:has-text("Εισαγωγή / αντικατάσταση")').click()
    app.page.fill('#epimp2 [name=paste]', EP_TSV)
    app.page.locator('#epimp2 button').click()
    app.page.wait_for_selector('text=3 εγγραφές · 2 συνδέθηκαν')
    assert 'Εμφανίζονται 3 από 3 · 2 συνδεδεμένοι' in app.text('#epcount')
    # Αρ. Μητρώου από τον πίνακα μελών (στήλη, αναζήτηση)
    assert app.page.locator('tr:has-text("Δοκιμαστής") .c-regno').inner_text().strip() == 'M1777'
    app.page.fill('[data-f=q]', '1777')
    assert 'Εμφανίζονται 1 από 3' in app.text('#epcount')
    app.page.click('[data-act=reset]')
    assert 'Αρ. Μητρώου' in app.text('#epg thead')
    # δυναμικά φίλτρα: Ενεργός = ΝΑΙ, μετά αναζήτηση
    app.page.select_option('[data-s=active]', '1')
    assert 'Εμφανίζονται 1 από 3' in app.text('#epcount') and 'Επετηριδάκης' in app.text('#epg')
    app.page.click('[data-act=reset]')
    app.page.fill('[data-f=q]', '414')
    assert 'Εμφανίζονται 1 από 3' in app.text('#epcount') and 'Δοκιμαστής' in app.text('#epg')
    app.page.click('[data-act=reset]')
    app.page.select_option('[data-s=linked]', '0')
    assert 'Άγνωστος' in app.text('#epg') and 'Εμφανίζονται 1 από 3' in app.text('#epcount')
    app.page.click('[data-act=reset]')
    # επεξεργασία κελιού και αποθήκευση
    cell = app.page.locator('tr:has-text("Δοκιμαστής") [data-e=current]')
    cell.click(); cell.type('Μέγας Γραμματεύς 513/2026'); cell.press('Enter')
    assert app.page.locator('[data-act=save]').inner_text().strip() == '💾 Αποθήκευση αλλαγών (1)'
    app.page.click('[data-act=save]')
    app.page.wait_for_selector('text=Αποθηκεύτηκαν 1 αλλαγές')
    rows = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida')")
    r = [x for x in rows if x['full_name'] == 'Δοκιμαστής Βασίλειος'][0]
    assert r['current'] == 'Μέγας Γραμματεύς 513/2026' and r['member_id'] == mid and r['tmd'] == 1 and r['decree_no'] == 414
    # στο μέλος: ανώτατο αξίωμα και διάταγμα· στη λίστα του Μητρώου· τίτλος «Πσεβ. Αδ.»
    app.go(f'/members/{mid}')
    t = app.text('.ep-member')
    assert 'Πρώην Πρώτος Μέγας Επόπτης' in t and '414/2024' in t and 'Πανσεβάσμιος' in t
    app.go('/members?q=Δοκιμαστής&field=surname')
    assert 'Πρώην Πρώτος Μέγας Επόπτης — Διάταγμα 414/2024' in app.text()
    app.go('/letters/new')
    app.pick('#rcptPick', 'Δοκιμαστ')
    assert app.page.input_value('[name=recipient_name]') == 'Πσεβ. Αδ. Βασίλειος Δοκιμαστής'


def test_rep_title_from_epeteirida_and_rep_label(app):
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []);
        const m = tx.insert('member_registry', { surname: 'Χατζηδοκιμίου', first_name: 'Νικόλαος', email: 'nik@example.com', active: 1 });
        tx.insert('epeteirida', { aa: 1, active: 1, title: 'Αναπληρωτής Μέγας Γραμματεύς', honorific: 'Λίαν Σεβάσμιος', full_name: 'Χατζηδοκιμίου Νικόλαος', rank: 'Πρώην Μέγας Γραμματεύς', decree_no: 475, decree_year: 2025, member_id: m.id });
        const r = tx.insert('reps', { surname: 'Χατζηδοκιμίου', name: 'Νικόλαος', office: 'Αναπληρωτής Μέγας Γραμματεύς', rep_rank: 'Σεβάσμιος Αδ.', member_id: m.id });
        tx.insert('visits', { visit_date: '2099-10-09', lodge: 'ΔΙΩΝΗ', lodge_number: '32', location: '', province: 'ΕπΜΣτ. Πελοποννήσου & Δυτικής Ελλάδας', rep_id: r.id, notes: '' }); }); }""")
    app.go('/visits')
    assert app.page.locator('.vcard label.vreplabel:not(.vkindlabel)').first.inner_text().strip() == 'ΕΚΠΡΟΣΩΠΟΣ'
    app.page.locator('.vcard a:has-text("📄 Επιστολή")').first.click()
    app.page.wait_for_selector('#lf')
    assert 'Λίαν Σεβάσμιος Αδ. Νικόλαος Χατζηδοκιμίου, Αναπληρωτής Μέγας Γραμματεύς' in app.page.input_value('[name=body]')
    assert app.page.input_value('[name=cc_name]') == 'Επαρχιακή Μεγάλη Γραμματεία Πελοποννήσου και Δυτικής Ελλάδας'  # Κοιν.: η Επαρχιακή Μ. Γραμματεία
    assert 'Σεβάσμιος Αδ. Νικόλαος' not in app.page.input_value('[name=body]').replace('Λίαν Σεβάσμιος Αδ. Νικόλαος', '')


def test_newer_decree_beats_older_epeteirida_honorific_everywhere(app):
    # Επετηρίδα: παλιά Προσφώνηση «Λίαν Σεβάσμιος»· Διάταγμα απονομής «Πρώην Δεύτερος Μέγας Επόπτης» (Πσεβ.) →
    # ο ανώτερος βαθμός ισχύει παντού: Μητρώο, Εκπρόσωπος/Επισκέψεις, λίστες επιλογής, «Προς»
    app.connect_local()
    mid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); let id;
      await db.save('x', (tx) => { tx.replace('visits', []);
        const m = tx.insert('member_registry', { surname: 'Ανωτερόπουλος', first_name: 'Γεώργιος', email: 'an@example.com', active: 1 }); id = m.id;
        tx.insert('epeteirida', { aa: 1, active: 0, title: '', honorific: 'Λίαν Σεβάσμιος', full_name: 'Ανωτερόπουλος Γεώργιος', rank: 'Πρώην Μέγας Γραμματεύς', member_id: m.id });
        tx.insert('member_degrees_offices', { member_id: m.id, record_type: 'award', degree: '', office: 'Πρώην Δεύτερος Μέγας Επόπτης', decree_id: null, decree_no: 205, decree_year: 2009, is_current: 1, notes: '' });
        const r = tx.insert('reps', { surname: 'Ανωτερόπουλος', name: 'Γεώργιος', office: 'Πρώην Μέγας Γραμματεύς', rep_rank: 'Λίαν Σεβάσμιος Αδ.', member_id: m.id });
        tx.insert('visits', { visit_date: '2099-10-09', lodge: 'ΔΙΩΝΗ', lodge_number: '32', location: '', province: 'ΕπΜΣτ. Πελοποννήσου & Δυτικής Ελλάδας', rep_id: r.id, notes: '' }); }); return id; }""")
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const v = await import('./modules/visits.js'); const p = await import('./core/pickers.js');
      const m = db.all('member_registry').find((x) => x.surname === 'Ανωτερόπουλος'), rep = db.all('reps').find((x) => x.surname === 'Ανωτερόπουλος');
      return [p.memberTitle(m), v.repRank(rep), p.memberItems('Ανωτερόπ')[0].label]; }""")
    assert r == ['Πσεβ. Αδ.', 'Πανσεβάσμιος Αδ.', 'Πσεβ. Αδ. Ανωτερόπουλος Γεώργιος'], r
    app.go('/visits')
    app.page.locator('.vcard a:has-text("📄 Επιστολή")').first.click()
    app.page.wait_for_selector('#lf')
    assert 'Πανσεβάσμιος Αδ. Γεώργιος Ανωτερόπουλος' in app.page.input_value('[name=body]')


def test_decrees_not_synced_pass_to_epeteirida_once(app):
    # Διάταγμα απονομής που δεν πέρασε ποτέ στην Επετηρίδα: η ενημέρωση (ίδια με την εφάπαξ μετάβαση) γράφει ανώτερο αξίωμα + Προσφώνηση
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => {
        const m = tx.insert('member_registry', { surname: 'Παλαιόπουλος', first_name: 'Ιωάννης', email: 'pl@example.com', active: 1 });
        tx.insert('epeteirida', { aa: 1, active: 0, title: '', honorific: 'Λίαν Σεβάσμιος', full_name: 'Παλαιόπουλος Ιωάννης', rank: 'Πρώην Μέγας Γραμματεύς', member_id: m.id });
        tx.insert('decree_documents', { template_key: 'decree-provincial', decree_no: 205, decree_year: 2009, rules: JSON.stringify({ action: 'award', award_office: 'Δεύτερος Μέγας Επόπτης' }),
          appointments: JSON.stringify([{ member_id: m.id, first_name: 'Ιωάννης', last_name: 'Παλαιόπουλος' }]), status: 'ready' });
      }); }""")
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const s = await import('./modules/decree-sync.js');
      const d = db.all('decree_documents').find((x) => x.decree_no === 205);
      await db.save('t', (tx) => { s.applyDecreeSync(tx, tx.get('decree_documents', d.id)); });
      const e = db.all('epeteirida').find((x) => x.full_name === 'Παλαιόπουλος Ιωάννης'); return [e.rank, e.honorific, e.decree_no]; }""")
    assert r == ['Πρώην Δεύτερος Μέγας Επόπτης', 'Πσεβ. Αδ.', 205], r


def test_decree_templates_general_decree_and_page_design(app):
    app.connect_local()
    # τα δύο πρότυπα Διατάγματος στα Πρότυπα, όχι στη Νέα Επιστολή
    app.go('/templates')
    t = app.text()
    assert all(n in t for n in ['ΓΕΝΙΚΟ ΔΙΑΤΑΓΜΑ', 'ΔΙΑΤΑΓΜΑ ΕΝ ΕΝΕΡΓΕΙΑ — ΔΙΟΡΙΣΜΟΣ ΜΕΓΑΛΩΝ ΑΞΙΩΜΑΤΙΚΩΝ', 'ΔΙΑΤΑΓΜΑ ΠΡΩΗΝ — ΚΑΙ ΕΠΑΡΧΙΑΚΟΙ / ΠΕΡΙΦΕΡΕΙΑΚΟΙ Μ.Δ.', 'ΔΙΑΤΑΓΜΑ ΤΑΞΗΣ ΜΕΓΑΛΟΥ ΔΙΔΑΣΚΑΛΟΥ', '🎨 Σχεδίαση σελίδας']), t
    app.go('/letters/new')
    assert 'ΓΕΝΙΚΟ ΔΙΑΤΑΓΜΑ' not in app.page.inner_text('#tplSel')
    # Γενικό Διάταγμα
    app.go('/decrees/new?kind=decree-general')
    assert app.page.locator('#appointPart').is_hidden() and app.page.locator('#generalPart').is_visible()
    app.page.fill('[name=g_matter]', 'ιδρύσεως της Στοάς «Δοκιμή»')
    body = app.page.input_value('[name=g_body]').replace('……\n\nΕγένετο', 'Ιδρύεται η Στοά «Δοκιμή» υπ’ αριθμ. 999.\n\nΕγένετο')
    app.page.fill('[name=g_body]', body)
    app.page.fill('[name=g_to_email]', 'stoa@example.com')
    app.page.wait_for_timeout(300)
    assert 'περί ιδρύσεως της Στοάς «Δοκιμή»' in app.text('#dprev')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/*')
    t = app.text()
    assert 'ΓΕΝΙΚΟ ΔΙΑΤΑΓΜΑ — Αποστολή' in t and 'Ιδρύεται η Στοά «Δοκιμή»' in t and 'Σεβασμιώτατος Αδελφός Ιωάννης Μπενετάτος' in t and '{' not in app.text('.print-area')
    d = app.page.evaluate("async () => (await import('./core/store.js')).db.all('decree_documents').at(-1)")
    assert d['template_key'] == 'decree-general' and d['recipient_email'] == 'stoa@example.com' and '{Περί}' in d['body_src']
    assert app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_degrees_offices').filter((o) => o.decree_id === %d).length" % d['id']) == 0
    # Σχεδίαση σελίδας: κεφαλίδα-εικόνα και φόντο
    tid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('letter_templates').find((t) => t.key === 'decree-general').id")
    app.go(f'/templates/{tid}/design')
    app.page.set_input_files('[data-up=header]', 'img/header_emblem.png')
    app.page.wait_for_selector('.dz-box.dz-header')
    app.page.fill('[data-k=header][data-f=y]', '12')
    app.page.dispatch_event('[data-k=header][data-f=y]', 'input')
    app.page.set_input_files('[data-up=bg]', 'img/seal.png')
    app.page.wait_for_selector('.dz-box.dz-bg')
    # σύρσιμο της κεφαλίδας προς τα δεξιά
    b = app.page.locator('.dz-box.dz-header').bounding_box()
    app.page.mouse.move(b['x'] + 20, b['y'] + 20); app.page.mouse.down(); app.page.mouse.move(b['x'] + 60, b['y'] + 20, steps=4); app.page.mouse.up()
    x_after = float(app.page.input_value('[data-k=header][data-f=x]'))
    assert x_after > 15, x_after
    app.page.click('[data-act=saveLayout]')
    app.page.wait_for_selector('text=Η σχεδίαση σελίδας αποθηκεύτηκε')
    L = app.page.evaluate("async () => (await import('./core/store.js')).db.all('letter_templates').find((t) => t.key === 'decree-general').layout")
    assert L['header']['file'].startswith('templates/decree-general-header-') and L['header']['y'] == 12 and L['bg']['w'] == 210 and L['bg']['file']
    assert app.page.evaluate("async (p) => !!(await (await import('./core/store.js')).db.file(p))", L['header']['file'])
    # το Διάταγμα με τη νέα σελίδα: εικόνες στη θέση τους, χωρίς την κανονική κεφαλίδα
    app.go(f"/decrees/{d['id']}")
    app.page.wait_for_function("() => document.querySelector('.print-area .layer-header')?.src?.startsWith('blob:')")
    assert app.page.locator('.print-area .paper .head').count() == 0 and app.page.locator('.print-area .layer-bg').count() == 1
    # Word: οι εικόνες της σχεδίασης σε σταθερή θέση (φόντο πίσω από το κείμενο, με διαφάνεια), χωρίς την κανονική κεφαλίδα
    with app.page.expect_download() as dl:
        app.page.click('[data-act=word]')
    import zipfile
    z = zipfile.ZipFile(dl.value.path())
    doc = z.read('word/document.xml').decode()
    assert doc.count('<wp:anchor ') == 2 and 'behindDoc="1"' in doc and '<a:alphaModFix amt="25000"/>' in doc
    assert '<wp:positionV relativeFrom="page"><wp:posOffset>432000</wp:posOffset>' in doc  # κεφαλίδα στα 12 mm
    assert 'Εθνική Μεγάλη Στοά της Ελλάδος</w:t>' not in doc.split('ΔΙΑΤΑΓΜΑ υπ')[0]  # χωρίς την κανονική κεφαλίδα
    assert len([n for n in z.namelist() if n.startswith('word/media/')]) == 4  # 2 εικόνες σχεδίασης + «ΗΜΕΙΣ» + υπογραφή (Γενικό Διάταγμα: χωρίς «ΔΙΟΡΙΖΟΜΕΝ»)
    # Διάταγμα Διορισμού: χωρίς σχεδίαση → κανονική κεφαλίδα
    app.go('/decrees/new')
    assert app.page.locator('#appointPart').is_visible() and app.page.locator('#dprev .paper .head').count() == 1


def test_letters_archive_whatsapp_pdf_button(app):
    app.connect_local()
    add_member(app)
    app.go('/letters/new').fill(recipient_name='ΕπΜΓρ. Δοκιμής', recipient_email='t@example.com', subject='Πρόσκληση WhatsApp', body='Κείμενο.')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    app.go('/letters')
    opened = []
    app.page.context.on('page', lambda p: opened.append(p.url))
    with app.page.expect_download() as dl:
        app.page.locator('[data-act=wapdf]').first.click()
    assert dl.value.suggested_filename.endswith('.pdf') and dl.value.suggested_filename.isascii() and 'EPISTOLI Prosklisi WhatsApp' in dl.value.suggested_filename
    app.page.wait_for_selector('text=επισυνάψτε το')


def test_home_archive_dropdown_opens_decrees_and_letters(app):
    app.connect_local()
    app.go('/')
    app.page.locator('.archdrop summary').click()
    app.page.locator('.archdrop-menu a', has_text='ΔΙΑΤΑΓΜΑΤΑ').click()
    app.page.wait_for_url('**/#/decrees')
    app.go('/')
    app.page.locator('.archdrop summary').click()
    app.page.locator('.archdrop-menu a', has_text='ΕΠΙΣΤΟΛΕΣ').click()
    app.page.wait_for_url('**/#/letters')


def test_gm_programme_report_and_public_page(app):
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []);
        const r = tx.insert('reps', { surname: 'Νικολαΐδης', name: 'Αθανάσιος', office: 'Βοηθός Μέγας Διδάσκαλος', rep_rank: 'Πανσεβάσμιος Αδ.' });
        const gm = tx.find('reps', (x) => x.office === 'Μέγας Διδάσκαλος');
        const P = 'ΕπΜΣτ. Αθηνών';
        tx.insert('visits', { visit_date: '2099-03-10', lodge: 'ΒΗΤΑ', lodge_number: '20', location: '', province: P, rep_id: r.id, notes: '' });
        tx.insert('visits', { visit_date: '2099-02-01', lodge: 'ΑΛΦΑ', lodge_number: '10', location: '', province: P, rep_id: gm.id, notes: '' });
        tx.insert('visits', { visit_date: '2099-02-15', lodge: 'ΚΕΝΗ', lodge_number: '30', location: '', province: P, rep_id: null, notes: '' });
        tx.insert('visits', { visit_date: '2020-01-01', lodge: 'ΠΑΛΙΑ', lodge_number: '40', location: '', province: P, rep_id: r.id, notes: '' }); }); }""")
    app.go('/')
    app.page.locator('nav a[href="#/visits/gm-programme"]').click()  # γρήγορο κουμπί «📋 Αναφορά ΜΔ»
    app.page.wait_for_url('**/#/visits/gm-programme')
    t = app.text('.print-area')
    assert 'ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ' in t and 'Σεβασμιώτατοι, Πανσεβάσμιοι, Λίαν Σεβάσμιοι και Σεβάσμιοι Αδελφοί,' in t and 'Με αφοσίωση και εκτίμηση,' in t and 'Μέγας Γραμματεύς' in t
    rows = app.page.locator('.gmp-table tbody tr').all_inner_texts()
    assert len(rows) == 2 and '«ΑΛΦΑ»' in rows[0] and 'Ο Μέγας Διδάσκαλος' in rows[0] and '«ΒΗΤΑ»' in rows[1] and 'Νικολαΐδης' in rows[1], rows  # αύξουσα, χωρίς ΟΥΔΕΙΣ/παλιές
    assert 'ΚΕΝΗ' not in t and 'ΠΑΛΙΑ' not in t
    # αριθμός πρωτοκόλλου της επιστολής κάθε επίσκεψης (κόκκινος)
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      const v = db.all('visits').find((x) => x.lodge === 'ΒΗΤΑ');
      await db.save('x', (tx) => { tx.insert('letters', { protocol_seq: 20550, protocol_no: '20550', status: 'ready', category: 'ΕΠΙΣΤΟΛΗ', subject: 'Εκπροσώπηση ΜΔ εις την Στοάν «ΒΗΤΑ» υπ’ αριθμ. 20', body: 'Σώμα επιστολής ΒΗΤΑ, γράψτε στο secret.person@example.com', recipient_name: 'ΕπΜΓρ. Αθηνών', cc_name: 'Πανσεβ. Αδ. Νικολαΐδης\\nrep.secret@example.com', letter_date: '2026-10-14' });
        tx.insert('letters', { protocol_seq: 20551, protocol_no: '20551', status: 'ready', category: 'ΕΠΙΣΚΕΨΗ', subject: 'Επίσημη Επίσκεψη', body: 'x', letter_date: '2026-10-14', visit_id: db.all('visits').find((x) => x.lodge === 'ΑΛΦΑ').id }); }); }""")
    app.go('/visits')
    cards = {c.locator('.vlodge a').first.inner_text(): c.locator('.vprot').all_inner_texts() for c in app.page.locator('.vcard').all()}
    assert cards['ΑΛΦΑ'] == ['Αρ. Πρωτ. 20551'] and cards['ΒΗΤΑ'] == ['Αρ. Πρωτ. 20550'] and cards['ΚΕΝΗ'] == [], cards
    app.go('/visits/gm-programme')
    prs = app.page.locator('.gmp-table td.pr').all_inner_texts()
    assert prs == ['20551', '20550'], prs
    lid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('letters').find((l) => l.protocol_seq === 20551).id")
    assert app.page.locator('.gmp-table td.pr a').first.get_attribute('href') == f'#/letters/{lid}/preview'
    app.page.locator('.gmp-table td.pr a').first.click()
    app.page.wait_for_url('**/preview')
    app.page.wait_for_selector('.lbar')
    assert app.page.locator('nav, .top, .mailsheet, [data-act=del]').count() == 0 and '20551' in app.text('.lbar')
    app.page.go_back()
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('.gmp-table td.pr')).color") == 'rgb(179, 38, 30)'
    # το δημόσιο πρόγραμμα γράφεται στα δεδομένα
    app.page.click('[data-act=publish]')
    app.page.wait_for_selector('text=στάλθηκε για δημοσίευση')
    data = app.page.evaluate("async () => JSON.parse(new TextDecoder().decode(await (await import('./core/store.js')).db.file('public/programme.json')))")
    assert [r['lodge'] for r in data['rows']] == ['ΑΛΦΑ', 'ΒΗΤΑ'] and data['rows'][0]['gm'] == 1 and [r['protocol'] for r in data['rows']] == ['20551', '20550'] and 'email' not in json.dumps(data)
    # η δημόσια σελίδα το δείχνει (χωρίς σύνδεση)
    pub = app.page.context.new_page()
    old = {**data, 'rows': [{**r, 'letter_url': 'https://nglg-gsec.github.io/NGLG-Grand-Secretary/#/letters/1'} for r in data['rows']], 'salute': 'Σεβασμιώτατοι, Πανσεβάσμιοι, Λίαν Σεβαστοί και Σεβαστοί Αδελφοί,'}  # παλαιότερη δημοσίευση
    pub.route('**/programme/programme.json*', lambda r: r.fulfill(json=old))
    pub.goto(app.base + 'programme/')
    pub.wait_for_selector('table tbody tr')
    pt = pub.inner_text('body')
    assert pub.locator('td.pr').first.inner_text().strip() == '20551'
    assert pub.locator('td.pr a').first.get_attribute('href') == 'letter.html?p=20551'
    assert all('#/' not in (h or '') for h in pub.eval_on_selector_all('a', 'xs => xs.map((x) => x.getAttribute("href"))'))  # ποτέ σύνδεσμος στην εφαρμογή
    assert set(data['letters']) == {'20550', '20551'} and '@' not in json.dumps(data['letters'])
    # η προεπισκόπηση της επιστολής (χωρίς σύνδεση, χωρίς email)
    lp = app.page.context.new_page()
    lp.route('**/programme/programme.json*', lambda r: r.fulfill(json=data))
    lp.goto(app.base + 'programme/letter.html?p=20550')
    lp.wait_for_selector('.paper')
    lt = lp.inner_text('.paper')
    assert '20550' in lt and 'Σώμα επιστολής ΒΗΤΑ' in lt and 'Νικολαΐδης' in lt and '@' not in lt and 'Θέμα' in lt
    assert lp.locator('.lbar button', has_text='Εκτύπωση / PDF').count() == 1 and lp.evaluate("() => document.querySelector('.paper .head img').naturalWidth") > 0
    lp.goto(app.base + 'programme/letter.html?p=99999')
    lp.wait_for_selector('text=δεν είναι διαθέσιμη')
    lp.close()
    assert 'ΑΥΤΟΜΑΤΟ ΣΥΣΤΗΜΑ ΕΝΗΜΕΡΩΣΗΣ ΣΥΜΦΩΝΑ ΜΕ ΤΑ ΙΣΧΥΟΝΤΑ' in pt and 'Λίαν Σεβάσμιοι και Σεβάσμιοι Αδελφοί' in pt and 'Σεβαστοί' not in pt
    assert 'ΣΤΟ ΜΥΑΛΟ ΤΟΥ ΜΔ' in pt and pub.locator('#mda a[href="sto-myalo-tou-md.pdf"]').count() == 3
    assert pub.request.get(app.base + 'programme/sto-myalo-tou-md.pdf').body()[:5] == b'%PDF-'
    assert pub.evaluate("() => document.querySelector('.auto').compareDocumentPosition(document.querySelector('#mda')) & Node.DOCUMENT_POSITION_FOLLOWING")
    assert 'ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ' in pt and '«ΑΛΦΑ»' in pt and 'Ο Μέγας Διδάσκαλος' in pt and pub.locator('tbody tr').count() == 2
    pub.close()


def test_remove_hashed_email_from_cc_lists(app):
    app.connect_local()
    r = app.page.evaluate("""async () => { const m = await import('./modules/settings.js'), h = m.emailHash('Gone.Person@Example.com');
      return [m.withoutHashed('a@x.gr, gone.person@example.com, b@x.gr', [h]), m.withoutHashed('Όνομα <gone.person@example.com>\\nc@x.gr', [h]), m.withoutHashed('a@x.gr, b@x.gr', [h]), m.withoutHashed(5, [h])]; }""")
    assert r == ['a@x.gr, b@x.gr', 'c@x.gr', 'a@x.gr, b@x.gr', 5], r


def test_letter_body_formatting_bar(app):
    app.connect_local()
    app.go('/letters/new')
    ta = app.page.locator('textarea[name=body]')
    ta.fill('Αγαπητέ Αδελφέ, σημαντική ανακοίνωση.')
    assert app.page.locator('.richbar button[data-w=b]').count() == 1
    app.page.evaluate("() => { const t = document.querySelector('textarea[name=body]'); t.setSelectionRange(0, 7); }")
    app.page.click('.richbar button[data-w=b]')
    app.page.evaluate("() => { const t = document.querySelector('textarea[name=body]'); const i = t.value.indexOf('σημαντική'); t.setSelectionRange(i, i + 9); }")
    app.page.click('.richbar button[data-w=i]')
    app.page.evaluate("() => { const t = document.querySelector('textarea[name=body]'); const i = t.value.indexOf('ανακοίνωση'); t.setSelectionRange(i, i + 10); }")
    app.page.select_option('.richbar select', '16')
    assert ta.input_value() == '[b]Αγαπητέ[/b] Αδελφέ, [i]σημαντική[/i] [size=16]ανακοίνωση[/size].'
    html = app.page.evaluate("async () => (await import('./core/paper.js')).letterPaper({ subject: 'x', body: document.querySelector('textarea[name=body]').value })")
    assert '<b>Αγαπητέ</b>' in html and '<i>σημαντική</i>' in html and 'font-size:16pt">ανακοίνωση' in html and '[b]' not in html
    plain = app.page.evaluate("async () => (await import('./core/mail.js')).gmailUrl({ to: 'a@b.gr', subject: 's', body: document.querySelector('textarea[name=body]').value })")
    assert '%5Bb%5D' not in plain and '[b]' not in plain



def test_letter_dual_signatures_kanonismos(app):
    # Επιστολή Έγκρισης Εσωτ. Κανονισμού — νοηματική σειρά: «Σας υπενθυμίζεται…» → ΕΙΔΙΚΟ ΣΗΜΑ → Σύντομο ιστορικό →
    # «Στον εγκεκριμένο … το κάτωθι κείμενο:» → «Εικόνα έγκρισης ΜΔ» → «Με αφοσίωση και εκτίμηση,» + υπογραφή
    app.connect_local()
    app.go('/letters/new')
    r = app.page.evaluate("""async () => { const m = await import('./modules/letters.js'), p = await import('./core/paper.js');
      const stamp = (() => { const c = Object.assign(document.createElement('canvas'), { width: 100, height: 52 }); c.getContext('2d').fillRect(0, 0, 100, 52); return c.toDataURL('image/png'); })();
      const x = { subject: 'x', body: m.KANONISMOS_BODY, page_mode: 'a4', protocol_seq: 20612, letter_date: '2026-12-04', protocol_image: stamp, reg_history: '1η φορά ενεκρίθη τον Οκτώβριο 2024.' };
      const html = p.letterPaper(x);
      const host = document.createElement('div'); host.className = 'print-area'; host.innerHTML = html; document.body.appendChild(host);
      const el = host.querySelector('.paper'); const n = await p.paginatePaper(el);
      const seq = [...el.querySelectorAll('.sheet-in .kan-stamp, .sheet-in .reg-history, .sheet-in .kan-tail, .sheet-in .md-approval, .sheet-in .keep')].map((e) => e.className.split(' ').pop());
      const txt = el.textContent;
      const res = { html, n, seq, stamps: el.querySelectorAll('.proto-img').length, sheetStamp: el.querySelectorAll('.sheet-stamp').length,
        mdSrc: !!el.querySelector('.md-approval img[src^="data:image/png"]'), order: ['Σας υπενθυμίζεται', 'Σύντομο ιστορικό', 'Στον εγκεκριμ', 'Με αφοσίωση'].map((t) => txt.indexOf(t)),
        hasOuden: [...el.querySelectorAll('.sheet-in .body')].some((b) => b.textContent.includes('Ουδέν εκ των')) };
      host.remove(); return res; }""")
    assert r['html'].count('data-mdapproval=') == 1 and 'dualsig-img' not in r['html'] and r['n'] >= 1
    assert r['seq'] == ['kan-stamp', 'reg-history', 'kan-tail', 'md-approval', 'keep'], r['seq']
    assert r['stamps'] == 1 and r['sheetStamp'] == 0 and r['mdSrc'] and not r['hasOuden']
    assert all(i >= 0 for i in r['order']) and r['order'] == sorted(r['order']), r['order']
    # χωρίς τον τίτλο «ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ…»: οι δύο υπογραφές ως HTML — πάνω σε χρυσή γραμμή, από κάτω τίτλος και όνομα
    html = app.page.evaluate("""async () => (await import('./core/paper.js')).dualSignatures('Κείμενο.\\n\\nΟ Μέγας Γραμματεύς          Ο Μέγας Διδάσκαλος\\nΠΣεβ. Αδ. Δημήτριος Σκιαδόπουλος          Σεβτ. Αδ. Ιωάννης Μπενετάτος')""")
    assert html.count('class="dualsig-img') == 2
    assert re.search(r'signature_gs_natural\.png" alt=""><div class="t">Ο Μέγας Γραμματεύς</div><div class="n">ΠΣεβ\. Αδ\. Δημήτριος Σκιαδόπουλος</div>', html)
    assert re.search(r'signature_grand_master_natural\.png" alt=""><div class="t">Ο Μέγας Διδάσκαλος</div><div class="n">Σεβτ\. Αδ\. Ιωάννης Μπενετάτος</div>', html)
    assert app.page.evaluate("async () => (await import('./core/paper.js')).dualSignatures('Απλό κείμενο')") == 'Απλό κείμενο'
    from PIL import Image
    for f in ('img/signature_gs_natural.png', 'img/signature_grand_master_natural.png'):
        im = Image.open(ROOT / f)
        assert im.mode == 'RGBA' and im.getpixel((0, 0))[3] == 0


def test_kanonismos_email_approval_text_as_image(app):
    # Στο email: το κείμενο για το τέλος του Κανονισμού + οι δύο υπογραφές → ενσωματωμένη εικόνα (cid), σκούρα μπλε γράμματα
    app.connect_local()
    app.go('/letters/new')
    r = app.page.evaluate("""async () => { const L = await import('./modules/letters.js'), A = await import('./core/approval-mail.js'), G = await import('./core/gmail.js');
      const body = L.KANONISMOS_BODY.replaceAll('{Αριθμός Πρωτοκόλλου}', '20612').replaceAll('{Ημερομηνία επιστολής}', '04/12/2026') + '\\n\\nΜε αφοσίωση και εκτίμηση,';
      const b = A.approvalBlock(body), img = await A.approvalImage(body), html = G.mailHtml(body);
      const mime = G.buildMime({ from: 'a@b.gr', to: 'c@d.gr', subject: 's', body, logo: 'AAAA', inline: [img] });
      const c = await A.drawApprovalText(b), px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let blue = 0; for (let i = 0; i < px.length; i += 4) if (px[i] < 60 && px[i + 1] < 80 && px[i + 2] > 70 && px[i + 2] < 140) blue++;
      return { start: b.block.slice(0, 30), end: b.block.slice(-28), gs: b.gs, gm: b.gm, before: b.before.includes('Φίλτατε'), after: b.after.includes('Με αφοσίωση'), w: img.width,
        html, mime, blue, none: A.approvalBlock('Απλό κείμενο'), plain: G.mailHtml('Απλό κείμενο').includes('cid:nglg-approval-text') }; }""")
    assert r['start'] == 'ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ' and r['end'] == 'Σεβτ. Αδ. Ιωάννης Μπενετάτος'
    assert r['gs'] == 'ΠΣεβ. Αδ. Δημήτριος Σκιαδόπουλος' and r['gm'] == 'Σεβτ. Αδ. Ιωάννης Μπενετάτος' and r['before'] and r['after'] and r['w'] == 600
    assert r['html'].count('src="cid:nglg-approval-text"') == 1 and 'Φίλτατε Αδ. Γραμματέα' in r['html'] and 'Με αφοσίωση' in r['html']
    assert 'Content-ID: <nglg-approval-text>' in r['mime'] and 'Content-ID: <nglg-emblem>' in r['mime'] and r['mime'].count('multipart/related') == 1
    assert r['blue'] > 5000 and r['none'] is None and not r['plain']
    # το ΕΙΔΙΚΟ ΣΗΜΑ μέσα στο κείμενο του email: μετά το «Σας υπενθυμίζεται…», πριν από το ιστορικό / «Στον εγκεκριμένο…»
    st = app.page.evaluate("""async () => { const L = await import('./modules/letters.js'), G = await import('./core/gmail.js');
      const c = Object.assign(document.createElement('canvas'), { width: 140, height: 73 }); c.getContext('2d').fillRect(0, 0, 140, 73); const stamp = c.toDataURL('image/png');
      const body = L.KANONISMOS_BODY.replaceAll('{Αριθμός Πρωτοκόλλου}', '20612').replace('Στον εγκεκριμ', '[b]Σύντομο ιστορικό εγκρίσεων Εσωτερικού Κανονισμού:[/b]\\n1η φορά 2024.\\n\\nΣτον εγκεκριμ');
      const html = G.mailHtml(body, stamp), none = G.mailHtml(body);
      const mime = G.buildMime({ from: 'a@b.gr', to: 'c@d.gr', subject: 's', body, stamp, inline: [{ cid: G.STAMP_CID, b64: stamp.split(',')[1] }] });
      return { i: ['Σας υπενθυμίζεται', 'cid:nglg-approval-stamp', 'Σύντομο ιστορικό', 'Στον εγκεκριμ', 'cid:nglg-approval-text'].map((t) => html.indexOf(t)), none: none.includes('nglg-approval-stamp'), mime: mime.includes('Content-ID: <nglg-approval-stamp>') }; }""")
    assert all(i >= 0 for i in st['i']) and st['i'] == sorted(st['i']) and not st['none'] and st['mime'], st


def test_kanonismos_recipients_province_lodge_and_gm_cc(app):
    # Έγκριση Εσωτ. Κανονισμού: Προς ΜΟΝΟ η Επαρχιακή Μ. Γραμματεία της Στοάς + Γραμματεία της Στοάς· Κοιν. ΜΔ, ΑνΜΔ, ΒθΜΔ
    app.connect_local()
    app.go('/letters/new')
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const L = await import('./modules/letters.js');
      await db.save('x', (tx) => {
        const l = tx.all('lodges').find((x) => String(x.number) === '59'); tx.update('lodges', l.id, { secretary_email: 'grammateas59@example.com' });
        [['Μέγας Διδάσκαλος', 'md'], ['Αναπληρωτής Μέγας Διδάσκαλος', 'anmd'], ['Βοηθός Μέγας Διδάσκαλος', 'bthmd'], ['Μέγας Γραμματεύς', 'mg']].forEach(([t, k], i) => {
          const [fn, sn] = [['Αλέξανδρος', 'Δοκιμαστής'], ['Βασίλειος', 'Παραδειγματικός'], ['Γεώργιος', 'Υποθετικός'], ['Δημοσθένης', 'Πλασματικός']][i];
          const m = tx.insert('member_registry', { first_name: fn, surname: sn, email: k + '@example.com' });
          tx.insert('epeteirida', { aa: i + 1, title: t, full_name: sn + ' ' + fn, member_id: m.id, active: 1 }); });
      });
      return L.kanonismosRecipients('59'); }""")
    assert r['to'] == 'athens.secretary@nglgreece.gr, grammateas59@example.com' and r['missing'] == []
    assert r['cc'] == 'md@example.com, anmd@example.com, bthmd@example.com'
    assert 'ΕπΜΣτ. Αθηνών' in r['toName'] and '«ΟΜΗΡΟΣ» υπ’ αριθ. 59' in r['toName'] and r['ccName'].split('\n') == ['Μέγας Διδάσκαλος', 'Αναπληρωτής Μέγας Διδάσκαλος', 'Βοηθός Μέγας Διδάσκαλος']
    # στη φόρμα: η επιλογή Στοάς στο ΕΙΔΙΚΟ ΣΗΜΑ γεμίζει Προς / Email / Κοιν. / Email Κοιν.
    tid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      return db.save('t', (tx) => tx.insert('letter_templates', { name: 'Έγκριση Εσωτερικού Κανονισμού', active: 1, subject: 'Έγκριση {Αριθμός Πρωτοκόλλου}', body: 'Κείμενο.' }).id); }""")
    app.go('/letters/new')
    app.page.select_option('#tplSel', str(tid))
    app.page.wait_for_selector('.approval-app canvas')
    app.page.select_option('.approval-app [data-k=lodge]', '59')
    app.page.click('.approval-app [data-use]')
    app.page.wait_for_selector('.approval-app', state='detached')
    assert app.page.input_value('[name=recipient_email]') == 'athens.secretary@nglgreece.gr, grammateas59@example.com'
    assert app.page.input_value('[name=cc_email]') == 'md@example.com, anmd@example.com, bthmd@example.com'
    assert app.page.input_value('[name=rcpt_lodge]') == '59' and 'Αναπληρωτής Μέγας Διδάσκαλος' in app.page.input_value('[name=cc_name]')


def test_kanonismos_pdf_end_image_and_stamp_every_page(app):
    # Τελικό PDF: εξώφυλλο + σελίδες Κανονισμού με το ΕΙΔΙΚΟ ΣΗΜΑ + στο τέλος νέα σελίδα με την «Εικόνα έγκρισης ΜΔ» (και το σήμα)
    import pypdf
    app.connect_local()
    app.go('/letters/new')
    b64 = app.page.evaluate("""async () => { const K = await import('./modules/kanonismos-pdf.js'), L = await import('./modules/letters.js'), A = await import('./core/approval-mail.js');
      await (await import('./core/pdf.js')).loadScript('../vendor/pdf-lib.min.js');
      const mk = async (n) => { const d = await PDFLib.PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([595, 842]).drawText('p' + i, { x: 50, y: 700 }); return d.save(); };
      const c = Object.assign(document.createElement('canvas'), { width: 140, height: 73 }); c.getContext('2d').fillRect(0, 0, 140, 73);
      const md = await A.approvalImage(L.KANONISMOS_BODY.replaceAll('{Αριθμός Πρωτοκόλλου}', '20612'));
      const out = await K.stampedRegulation({ cover: await mk(1), regulation: await mk(2), stamp: c.toDataURL('image/png'), endImage: md.dataUrl, title: 't' });
      let s = ''; for (const x of out) s += String.fromCharCode(x); return btoa(s); }""")
    r = pypdf.PdfReader(io.BytesIO(base64.b64decode(b64)))
    assert len(r.pages) == 1 + 2 + 1
    imgs = lambda pg: sum(1 for k in pg['/Resources']['/XObject'] if pg['/Resources']['/XObject'][k].get('/Subtype') == '/Image')
    assert [imgs(p) for p in r.pages[1:3]] == [1, 1] and imgs(r.pages[3]) == 2


def test_letter_word_link_preview_pdf_and_plain(app):
    # [ΔΗΛΩΣΗ](https://…): η λέξη γίνεται σύνδεσμος στην προεπισκόπηση και κλικαρίσιμη περιοχή (/Link /URI) στο PDF· στο απλό κείμενο «ΔΗΛΩΣΗ (url)»
    import pypdf
    app.connect_local()
    app.go('/letters/new')
    app.pick('#rcptPick', 'Αθην')
    app.fill(subject='Δηλώσεις', body='Συμπληρώστε τη ΔΗΛΩΣΗ έως αύριο. <script>x</script> & www.nglgreece.gr.')
    app.page.evaluate("() => { const t = document.querySelector('textarea[name=body]'); const i = t.value.indexOf('ΔΗΛΩΣΗ'); t.setSelectionRange(i, i + 6); }")
    app.page.evaluate("() => { window.prompt = () => 'example.org/dilosi?a=1&b=2'; }")  # η διεύθυνση (χωρίς https://)
    app.page.click('[data-act=linkword]')
    body = app.page.input_value('textarea[name=body]')
    assert '[ΔΗΛΩΣΗ](https://example.org/dilosi?a=1&b=2)' in body, body
    app.page.click('[data-act=preview]')
    a = app.page.locator('#pv .body a', has_text='ΔΗΛΩΣΗ')
    expect(a).to_have_attribute('href', 'https://example.org/dilosi?a=1&b=2')
    assert a.get_attribute('target') == '_blank' and 'noopener' in a.get_attribute('rel')
    assert app.page.locator('#pv .body a[href="https://www.nglgreece.gr"]').count() == 1  # γυμνό www. (χωρίς την τελεία)
    assert app.page.locator('#pv .body script').count() == 0 and '<script>x</script>' in app.page.locator('#pv .body').inner_text()
    assert '](' not in app.page.locator('#pv .body').inner_text()
    b64 = app.page.evaluate("""async () => { const { paperPdf } = await import('./core/pdf.js');
      const b = new Uint8Array(await (await paperPdf(document.querySelector('#pv .paper'), { title: 't' })).arrayBuffer());
      let s = ''; for (const c of b) s += String.fromCharCode(c); return btoa(s); }""")
    reader = pypdf.PdfReader(io.BytesIO(base64.b64decode(b64)))
    links = [an.get_object() for pg in reader.pages for an in (pg.get('/Annots') or [])]
    uris = [l['/A']['/URI'] for l in links if l.get('/Subtype') == '/Link']
    assert 'https://example.org/dilosi?a=1&b=2' in uris and 'https://www.nglgreece.gr' in uris, uris
    r = [float(v) for v in next(l for l in links if l['/A']['/URI'].startswith('https://example.org'))['/Rect']]
    x0, x1, y0, y1 = min(r[0], r[2]), max(r[0], r[2]), min(r[1], r[3]), max(r[1], r[3])
    assert 0 < x0 and x1 < 595 and 0 < y0 and y1 < 842 and x1 - x0 > 10 and 5 < y1 - y0 < 40, r
    plain = app.page.evaluate("""async () => { const t = document.querySelector('textarea[name=body]').value; const { richPlain, richHtml } = await import('./core/rich.js');
      return [richPlain(t), (await import('./core/mail.js')).gmailUrl({ to: 'a@b.gr', subject: 's', body: t }), richHtml('[Μail](mailto:a@b.gr) [x](javascript:alert(1))'), richHtml('[ΔΗΛΩΣΗ](www.x.gr)', { links: false })]; }""")
    assert 'ΔΗΛΩΣΗ (https://example.org/dilosi?a=1&b=2)' in plain[0] and '](' not in plain[0]
    from urllib.parse import unquote
    assert 'ΔΗΛΩΣΗ (https://example.org/dilosi?a=1&b=2)' in unquote(plain[1]) and '](' not in unquote(plain[1])
    assert plain[2].startswith('<a href="mailto:a@b.gr"') and 'href="javascript' not in plain[2] and plain[2].count('<a ') == 1, plain[2]
    assert plain[3] == 'ΔΗΛΩΣΗ'
    assert not app.errors, app.errors


GOOGLE_CSV = '''First Name,Middle Name,Last Name,Organization Name,Organization Title,Notes,Labels,E-mail 1 - Label,E-mail 1 - Value,E-mail 2 - Label,E-mail 2 - Value,Phone 1 - Label,Phone 1 - Value
Άλφα,,Δοκιμαστής,ΜΑΞ,Μέγας Δοκιμαστής,"σημείωση

με γραμμές",Ομάδα Α ::: Διοίκηση ::: * myContacts,* ,alfa@example.com,,alfa2@example.com,Mobile,6900000001
Βήτα,,Δεύτερος,,,,Ομάδα Α ::: * myContacts,* ,beta@example.com ::: beta.old@example.com,,,,
,,Γραμματεία Δοκιμής,,,,Διοίκηση ::: * myContacts,* ,sec@example.com,,,,
Χωρίς,,Email,,,,Ομάδα Α,,,,,,
'''


def test_google_contacts_groups_in_letter_recipients(app, tmp_path):
    app.connect_local()
    f1, f2 = tmp_path / 'contacts.csv', tmp_path / 'contacts_1.csv'
    f1.write_text(GOOGLE_CSV, encoding='utf-8')
    f2.write_text(GOOGLE_CSV.splitlines()[0] + '\n' + GOOGLE_CSV.splitlines()[1] + '\n' + '\n'.join(GOOGLE_CSV.splitlines()[2:4]) + '\n', encoding='utf-8')
    app.go('/contacts')
    app.page.set_input_files('#gcsv', [str(f1), str(f2)])
    app.page.click('[data-act=imp]')
    app.page.wait_for_selector('text=Επαφές: 3 νέες')
    t = app.text()
    assert 'Ομάδα Α · 2' in t and 'Διοίκηση · 2' in t and 'Χωρίς Email' not in t and 'myContacts' not in t
    cs = app.page.evaluate("async () => (await import('./core/store.js')).db.all('contacts')")
    assert len(cs) == 3 and next(c for c in cs if c['name'] == 'Άλφα Δοκιμαστής')['emails'] == 'alfa@example.com, alfa2@example.com'
    # Επιστολή: Προς = ομάδα, Κοιν. = επαφή (προσθήκη στο έντυπο και στα email)
    app.go('/letters/new')
    app.page.fill('#rcptPick', 'Ομάδα')
    app.page.locator('#rcptPick + .picker-list button', has_text='Ομάδα Α').first.click()
    assert app.page.input_value('[name=recipient_name]') == 'Ομάδα Α'
    assert rcpt_main(app) == 'alfa@example.com, beta@example.com'
    app.page.fill('#ccPick', 'Γραμματεία Δοκ')
    app.page.locator('#ccPick + .picker-list button', has_text='Γραμματεία Δοκιμής').first.click()
    assert app.page.input_value('[name=cc_name]') == 'Γραμματεία Δοκιμής'
    assert rcpt_main(app) == 'alfa@example.com, beta@example.com, sec@example.com'
    app.page.fill('#emailPick', 'Διοίκ')
    app.page.locator('#emailPick + .picker-list button', has_text='Διοίκηση').first.click()
    assert rcpt_main(app) == 'alfa@example.com, beta@example.com, sec@example.com'  # χωρίς διπλά


def test_registry_numbers_from_1200_permanent(app):
    gh = MockGitHub()
    connect_github(app, gh)
    app.page.wait_for_selector('.dash')
    # υπάρχοντα μέλη με παλιούς αριθμούς (Member_ID πηγής) → εφάπαξ νέα αλφαβητική αρίθμηση από το 1200
    rows = [{'id': 1, 'registry_no': 55, 'surname': 'Ωμέγας', 'first_name': 'Άγγελος', 'active': 1},
            {'id': 2, 'registry_no': 7, 'surname': 'Άλφας', 'first_name': 'Βασίλειος', 'active': 0, 'no_contact': 1},
            {'id': 3, 'registry_no': None, 'surname': 'Άλφας', 'first_name': 'Αθανάσιος', 'active': 1},
            {'id': 4, 'registry_no': 9, 'surname': 'μέσος', 'first_name': 'Γεώργιος', 'active': 1}]
    gh.external_commit('data/member_registry.json', json.dumps(rows, ensure_ascii=False))
    st = gh.read_json('data/settings.json')
    st['_migrations'] = ','.join(x for x in str(st.get('_migrations', '')).split(',') if x != 'registry-renumber-1200-2026-10')
    gh.external_commit('data/settings.json', json.dumps(st, ensure_ascii=False))
    app.page.reload()
    app.page.wait_for_selector('.dash')
    for _ in range(40):
        if app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').every((m) => m.registry_no >= 1200)"):
            break
        app.page.wait_for_timeout(250)
    ms = {m['id']: m for m in app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry')")}
    assert [ms[i]['registry_no'] for i in (3, 2, 4, 1)] == [1200, 1201, 1202, 1203]  # Άλφας Αθ., Άλφας Βασ. (διαγραμμένος), μέσος, Ωμέγας
    assert ms[1]['source_member_id'] == 55 and ms[2]['source_member_id'] == 7 and ms[3].get('source_member_id') is None
    # νέο μέλος: επόμενος ελεύθερος αριθμός· ενημέρωση δεν αλλάζει τον αριθμό
    add_member(app, surname='Νέος', first='Δημήτριος', email='new@example.com')
    new = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((m) => m.surname === 'Νέος')")
    assert new['registry_no'] == 1204
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const m = await import('./modules/members.js');"
                      " await db.save('x', (tx) => m.updateMember(tx, 1, { registry_no: 1, email: 'w@example.com' })); }")
    assert app.page.evaluate("async () => (await import('./core/store.js')).db.get('member_registry', 1).registry_no") == 1203


def test_member_title_from_epeteirida_in_registry(app):
    app.connect_local()
    add_member(app, surname='Τιτλοφόρος', first='Άγγελος', email='t@example.com')
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.surname === 'Τιτλοφόρος');"
                      " await db.save('x', (tx) => tx.insert('epeteirida', { member_id: m.id, honorific: 'Λίαν Σεβάσμιος', full_name: 'Τιτλοφόρος Άγγελος' })); }")
    for _ in range(40):
        if app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((x) => x.surname === 'Τιτλοφόρος').title") == 'Λίαν Σεβ. Αδ.':
            break
        app.page.wait_for_timeout(250)
    app.go('/members')
    assert 'Λίαν Σεβ. Αδ.' in app.text('.memtable')


def test_title_from_unlinked_epeteirida_row_and_abbreviated_honorific(app):
    # γραμμή της Επετηρίδας χωρίς σύνδεση με το Μητρώο (member_id) και προσφώνηση γραμμένη «Πσεβ.»
    app.connect_local()
    add_member(app, surname='ΔΟΜΕΣΤΙΧΟΣ', first='ΛΟΥΚΑΣ', email='dl@example.com')
    app.page.evaluate("async () => { const {db} = await import('./core/store.js');"
                      " await db.save('x', (tx) => tx.insert('epeteirida', { member_id: null, honorific: 'Πσεβ.', full_name: 'Δομεστίχος Λουκάς' })); }")
    t = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const n = await import('./modules/namedays.js');
      const m = db.all('member_registry').find((x) => x.email === 'dl@example.com'); return n.titleOf(m); }""")
    assert t == 'Πσεβ. Αδ.', t
    # η γραμμή συνδέεται μόνιμα με το Μητρώο· όσες αποσυνδέθηκαν ρητά (member_id 0) μένουν ασύνδετες
    app.page.evaluate("async () => { const {db} = await import('./core/store.js');"
                      " await db.save('y', (tx) => tx.insert('epeteirida', { member_id: 0, honorific: 'Σεβάσμιος', full_name: 'Δομεστίχος Λουκάς' })); }")
    links = []
    for _ in range(40):
        links = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida').map((r) => [r.honorific, r.member_id])")
        if any(h == 'Πσεβ.' and mid for h, mid in links):
            break
        app.page.wait_for_timeout(250)
    mid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((x) => x.email === 'dl@example.com').id")
    assert ['Πσεβ.', mid] in links and ['Σεβάσμιος', 0] in links, links
    lv = app.page.evaluate("async () => { const e = await import('./modules/epeteirida-table.js'); return ['Πανσεβάσμιος', 'Πσεβ. Αδ.', 'ΛΣεβ.', 'Σεβτ.', 'Σεβ.', 'Πανσεβάσμιος Αδελφός', 'κάτι'].map(e.honorificLevel); }")
    assert lv == [2, 2, 1, 3, 0, 2, None], lv

def test_contacts_linked_to_registry(app, tmp_path):
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => {
      tx.insert('member_registry', { surname: 'Δοκιμαστής', first_name: 'Άλφα', email: 'alfa.registry@example.com', other_emails: 'alfa@example.com', mobile: '', active: 1 }); }); }""")
    f = tmp_path / 'c.csv'
    f.write_text(GOOGLE_CSV, encoding='utf-8')
    app.go('/contacts')
    app.page.set_input_files('#gcsv', str(f))
    app.page.click('[data-act=imp]')
    app.page.wait_for_selector('text=Επαφές: 3 νέες')
    assert '✓ Μητρώο' in app.text() and 'alfa.registry@example.com' in app.text()
    g = app.page.evaluate("async () => (await import('./modules/contacts.js')).contactGroups().find((x) => x.name === 'Ομάδα Α').emails")
    assert g == ['alfa.registry@example.com', 'beta@example.com']  # το Μητρώο υπερισχύει


def test_registry_names_accented_from_official_calendar(app):
    app.connect_local()
    add_member(app, surname='ΔΟΜΕΣΤΙΧΟΣ', first='ΛΟΥΚΑΣ', email='l@example.com')
    add_member(app, surname='Παπας', first='Γεωργιος', email='g2@example.com')
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.surname === 'Παπας');"
                      " await db.save('x', (tx) => tx.insert('epeteirida', { member_id: m.id, honorific: 'Σεβάσμιος', full_name: 'Παπάς Γεώργιος' })); }")
    names = []
    for _ in range(40):
        names = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').map((m) => [m.first_name, m.surname]).sort()")
        if ['Γεώργιος', 'Παπάς'] in names and ['Λουκάς', 'ΔΟΜΕΣΤΙΧΟΣ'] in names:
            break
        app.page.wait_for_timeout(250)
    assert ['Λουκάς', 'ΔΟΜΕΣΤΙΧΟΣ'] in names and ['Γεώργιος', 'Παπάς'] in names, names


def test_sure_duplicates_merged_once_with_backup(app):
    gh = MockGitHub()
    connect_github(app, gh)
    app.page.wait_for_selector('.dash')
    rows = [{'id': 1, 'registry_no': 1200, 'surname': 'Διπλός', 'first_name': 'Αναστάσιος', 'email': 'a@example.com', 'mobile': '', 'active': 1},
            {'id': 2, 'registry_no': 1201, 'surname': 'ΔΙΠΛΟΣ', 'first_name': 'ΑΝΑΣΤΑΣΙΟΣ', 'email': '', 'mobile': '6900000001', 'active': 1},
            {'id': 3, 'registry_no': 1202, 'surname': 'Συνώνυμος', 'first_name': 'Γεώργιος', 'email': '', 'mobile': '6911111111', 'active': 1},
            {'id': 4, 'registry_no': 1203, 'surname': 'Συνώνυμος', 'first_name': 'Γεώργιος', 'email': '', 'mobile': '6922222222', 'active': 1}]
    gh.external_commit('data/member_registry.json', json.dumps(rows, ensure_ascii=False))
    st = gh.read_json('data/settings.json')
    st['_migrations'] = ','.join(x for x in str(st.get('_migrations', '')).split(',') if x not in ('merge-sure-duplicates-2026-10', 'registry-renumber-1200-2026-10'))
    gh.external_commit('data/settings.json', json.dumps(st, ensure_ascii=False))
    app.page.reload()
    app.page.wait_for_selector('.dash')
    ms = []
    for _ in range(40):
        ms = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry')")
        if len(ms) == 3:
            break
        app.page.wait_for_timeout(250)
    dipl = [m for m in ms if m['surname'].lower().startswith('διπλ')]
    assert len(dipl) == 1 and 'a@example.com' in (dipl[0]['email'] + (dipl[0].get('other_emails') or '')) and '6900000001' in (dipl[0]['mobile'] + (dipl[0].get('other_mobiles') or ''))
    assert len([m for m in ms if m['surname'] == 'Συνώνυμος']) == 2  # διαφορετικό κινητό: μένουν για έλεγχο
    assert any(p.startswith('files/backups/member_registry-before-merge-') for p in gh.files())


def test_small_lodges_report(app):
    # Στοές με λιγότερα από 12 κύρια μέλη: σειρά αρχαιότητας, δυναμικά φίλτρα στις επικεφαλίδες, PDF
    app.connect_local()
    add_member(app, surname='ΜΙΚΡΟΣΤΟΪΤΗΣ', first='ΑΝΤΩΝΙΟΣ', email='ms1@example.com', lodges='ΑΚΡΟΠΟΛΙΣ | 2 | 1. ΤΑΚΤΙΚΟ\nΠΑΡΘΕΝΩΝ | 3 | 2. ΣΥΝΔΕΔΕΜΕΝΟ')
    app.go('/members')
    assert app.page.locator('#mainnav a[href="#/members/small-lodges"]').count() == 1  # και στο μενού «Μητρώο»
    app.page.click('main a:has-text("Στοές με < 12 κύρια μέλη")')
    app.page.wait_for_selector('#slbody tr')
    nums = app.page.eval_on_selector_all('#slbody .c-number', 'xs => xs.map((x) => x.textContent)')
    assert nums[:2] == ['1', '2'] and nums == sorted(nums, key=lambda n: int(n) if n.isdigit() else 10**9), nums
    cnt = lambda n: app.page.eval_on_selector_all('#slbody tr', f"rs => rs.filter((r) => r.querySelector('.c-number').textContent === '{n}').map((r) => r.querySelector('.c-count').textContent)")
    assert cnt('2') == ['1'] and cnt('3') == ['0']  # μόνο το «1. ΤΑΚΤΙΚΟ» μετρά ως κύριο μέλος
    app.page.fill('#slf [data-f="number"]', '2-3')
    assert app.page.eval_on_selector_all('#slbody .c-number', 'xs => xs.map((x) => x.textContent)') == ['2', '3']
    app.page.select_option('#slf [data-f="count"]', '1')
    assert app.page.eval_on_selector_all('#slbody .c-number', 'xs => xs.map((x) => x.textContent)') == ['2']
    assert '(1)' in app.page.inner_text('#slf [data-f="provincial"]')
    with app.page.expect_download() as d:
        app.click('📄 Αναφορά PDF')
    assert d.value.suggested_filename.endswith('.pdf') and Path(d.value.path()).read_bytes()[:4] == b'%PDF'
    assert not app.errors, app.errors


def test_member_lodge_capacity_and_fee_rank(app):
    # Ιδιότητα μέλους κατά το Σύνταγμα (με τον κανόνα) και Στοά πλήρους συνδρομής / 2η / 3η (Κ. 269)
    app.connect_local()
    app.go('/members/new')
    opts = app.page.eval_on_selector_all('#mlrows [data-k=capacity] option', 'xs => xs.map((x) => x.textContent)')
    assert opts == ['—', 'Τακτικό μέλος — Κ. 166', 'Υιοθετημένο — Κ. 163', 'Επανελθόν — Κ. 163', 'Ομότιμο — Κ. 146', 'Επίτιμο — Κ. 146', 'Μέτοικο — Κ. 146', 'Αριστίνδην — Κ. 146', 'Ισόβιο', 'Θεράπων'], opts
    assert 'Στοά πλήρους συνδρομής — Κ. 269' in app.page.inner_text('#mlrows [data-k=fee_rank]')
    add_member(app, surname='ΙΔΙΟΤΗΤΑΣ', first='ΠΕΤΡΟΣ', email='cap@example.com', lodges='ΑΚΡΟΠΟΛΙΣ | 2 | ΕΝΕΡΓΟ | Υιοθετημένο | 1\nΠΑΡΘΕΝΩΝ | 3 | ΕΝΕΡΓΟ | Μέτοικο | 2')
    ls = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.email === 'cap@example.com');
      return db.all('member_lodges').filter((l) => l.member_id === m.id).map((l) => [l.lodge_number, l.capacity, l.fee_rank]); }""")
    assert sorted(ls) == [['2', 'Υιοθετημένο', 1], ['3', 'Μέτοικο', 2]], ls
    assert 'Υιοθετημένο · πλήρης συνδρ.' in app.text('.memtable') and 'Μέτοικο · 2η Στοά' in app.text('.memtable')
    # η παλιά κατάσταση «1. ΤΑΚΤΙΚΟ» προτείνει την ιδιότητα «Τακτικό»· δύο Στοές πλήρους συνδρομής δεν γίνονται δεκτές
    add_member(app, surname='ΠΑΛΑΙΟΣ', first='ΙΩΑΝΝΗΣ', email='old@example.com')
    mid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((x) => x.email === 'old@example.com').id")
    app.go(f'/members/{mid}')
    assert app.page.locator('#mlrows [data-k=capacity]').input_value() == 'Τακτικό'
    set_lodges(app, 'ΠΑΡΘΕΝΩΝ | 3 | 1. ΤΑΚΤΙΚΟ | Τακτικό | 1\nΑΚΡΟΠΟΛΙΣ | 2 | ΕΝΕΡΓΟ | Τακτικό | 1')
    app.click('💾 Αποθήκευση')
    assert 'μόνο μία' in app.page.inner_text('body')
    # η εισαγωγή από το Excel-πηγή (χωρίς ιδιότητα/συνδρομή) δεν σβήνει όσα ορίστηκαν
    app.page.evaluate("""async () => { const M = await import('./modules/members.js'); const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.email === 'cap@example.com');
      await db.save('t', (tx) => M.updateMember(tx, m.id, { lodges: [{ name: 'ΑΚΡΟΠΟΛΙΣ', number: '2', status: 'ΕΝΕΡΓΟ' }, { name: 'ΠΑΡΘΕΝΩΝ', number: '3', status: 'ΕΝΕΡΓΟ' }] })); }""")
    ls = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.email === 'cap@example.com');
      return db.all('member_lodges').filter((l) => l.member_id === m.id).map((l) => [l.lodge_number, l.capacity, l.fee_rank]); }""")
    assert sorted(ls) == [['2', 'Υιοθετημένο', 1], ['3', 'Μέτοικο', 2]], ls


def test_member_degree_and_office_dates(app):
    # ημερομηνίες βαθμών (Μαθητής, Εταίρος, Διδάσκαλος), διαγραφής, και σε κάθε Στοά: ιδιότητας, Β΄/Α΄ Επόπτη, Σεβασμίου, διαγραφής
    app.connect_local()
    app.go('/members/new').fill(surname='ΗΜΕΡΟΜΗΝΙΑΣ', first_name='ΚΩΣΤΑΣ', email='dates@example.com', date_ea='2005-03-10', date_fc='2006-04-12', date_mm='2007-05-14')
    set_lodges(app, 'ΑΚΡΟΠΟΛΙΣ | 2 | ΕΝΕΡΓΟ | Υιοθετημένο | 1')
    r = app.page.locator('#mlrows .ml-lodge').first
    assert r.locator('.ml-capdate').inner_text() == 'Ημ. υιοθεσίας'
    for k, v in [('capacity_date', '2010-01-20'), ('jw_date', '2012-06-01'), ('sw_date', '2013-06-01'), ('wm_date', '2014-06-01')]:
        r.locator(f'[data-k={k}]').fill(v)
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    m, ls = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.email === 'dates@example.com');
      return [[m.date_ea, m.date_fc, m.date_mm], db.all('member_lodges').filter((l) => l.member_id === m.id).map((l) => [l.capacity_date, l.jw_date, l.sw_date, l.wm_date, l.dereg_date])]; }""")
    assert m == ['2005-03-10', '2006-04-12', '2007-05-14'] and ls == [['2010-01-20', '2012-06-01', '2013-06-01', '2014-06-01', '']], (m, ls)
    assert 'Διδ. 14/05/2007' in app.text('.memtable')
    # η εισαγωγή χωρίς ημερομηνίες δεν τις σβήνει· οι ημερομηνίες Excel (15/3/2010) μετατρέπονται
    ls = app.page.evaluate("""async () => { const M = await import('./modules/members.js'); const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.email === 'dates@example.com');
      await db.save('t', (tx) => M.updateMember(tx, m.id, { lodges: [{ name: 'ΑΚΡΟΠΟΛΙΣ', number: '2', status: 'ΔΙΑΓΡΑΦΕΝ', dereg_date: '15/3/2020' }] }));
      return db.all('member_lodges').filter((l) => l.member_id === m.id).map((l) => [l.wm_date, l.dereg_date]); }""")
    assert ls == [['2014-06-01', '2020-03-15']], ls


def test_small_lodges_members_panel(app):
    # πάτημα σε Στοά → τα μέλη της με ιδιότητες, δυναμικά φίλτρα στις κατηγορίες, PDF μελών
    app.connect_local()
    add_member(app, surname='ΠΡΩΤΟΣ', first='ΑΛΕΞΑΝΔΡΟΣ', email='p1@example.com', lodges='ΑΚΡΟΠΟΛΙΣ | 2 | ΕΝΕΡΓΟ | Τακτικό | 1')
    add_member(app, surname='ΔΕΥΤΕΡΟΣ', first='ΒΑΣΙΛΕΙΟΣ', email='p2@example.com', lodges='ΑΚΡΟΠΟΛΙΣ | 2 | ΕΝΕΡΓΟ | Μέτοικο | 2')
    add_member(app, surname='ΤΡΙΤΟΣ', first='ΖΑΧΑΡΙΑΣ', email='p3@example.com', lodges='ΑΚΡΟΠΟΛΙΣ | 2 | ΕΝΕΡΓΟ | Επίτιμο')
    app.go('/members/small-lodges')
    assert app.page.locator('#slmem').is_hidden()
    app.page.click('#slbody tr[data-no="2"] .c-name')
    names = lambda: app.page.eval_on_selector_all('#slmbody tr td:nth-child(2)', 'xs => xs.map((x) => x.textContent.split(" ")[0])')
    assert 'ΑΚΡΟΠΟΛΙΣ' in app.page.inner_text('#slmtitle') and names() == ['ΠΡΩΤΟΣ', 'ΔΕΥΤΕΡΟΣ', 'ΤΡΙΤΟΣ'], names()
    assert 'Μέτοικο (1)' in app.page.inner_text('#slmf [data-m=capacity]')
    app.page.select_option('#slmf [data-m=primary]', 'ΝΑΙ')
    assert names() == ['ΠΡΩΤΟΣ']
    assert app.page.eval_on_selector_all('#slmf [data-m=capacity] option', 'xs => xs.map((x) => x.textContent)') == ['Όλα', 'Τακτικό (1)']
    app.click('✕ Φίλτρα')
    app.page.click('#slmchips [data-cap="Επίτιμο"]')
    assert names() == ['ΤΡΙΤΟΣ']
    with app.page.expect_download() as d:
        app.click('📄 PDF μελών')
    assert Path(d.value.path()).read_bytes()[:4] == b'%PDF'
    app.click('Κλείσιμο')
    assert app.page.locator('#slmem').is_hidden()
    assert not app.errors, app.errors


def test_letters_archive_protocol_actions_and_next_number(app):
    # Αρχείο Επιστολών: προσθήκη/αλλαγή αρ. πρωτοκόλλου από τις Ενέργειες, και αλλαγή του «επόμενου» αριθμού
    app.connect_local()
    seqs = lambda: app.page.evaluate("async () => (await import('./core/store.js')).db.all('letters').map((l) => [l.subject, l.protocol_seq, l.status])")
    app.go('/letters/new').fill(subject='Πρόχειρη', body='x').click('💾 Αποθήκευση')
    app.page.wait_for_url('**/#/letters/1')
    app.go('/letters')
    assert '20545' in app.text('#protonext')
    app.page.evaluate("window.prompt = (m, d) => d")
    app.click('➕ Αρ. πρωτοκόλλου')
    app.page.wait_for_selector('text=πήρε αριθμό πρωτοκόλλου')
    assert seqs() == [['Πρόχειρη', 20545, 'ready']]
    # χειροκίνητος αριθμός → η αρίθμηση συνεχίζει από εκεί
    app.go('/letters')
    app.page.evaluate("window.prompt = () => '30000'")
    app.click('✏ Αλλαγή αρ. πρωτ.')
    app.page.wait_for_selector('text=άλλαξε σε 30000')
    assert '30001' in app.text('#protonext')
    # ο «επόμενος» μπορεί να γίνει και μικρότερος· οι πιασμένοι αριθμοί παραλείπονται
    app.page.evaluate("window.prompt = () => '29999'")
    app.click('✏ Αλλαγή επόμενου αριθμού')
    app.page.wait_for_selector('text=επόμενος αριθμός πρωτοκόλλου είναι 29999')
    app.page.evaluate("window.prompt = (m, d) => d")
    app.go('/letters/new').fill(subject='Α', body='x').click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/2')
    app.go('/letters/new').fill(subject='Β', body='x').click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/3')
    assert sorted(s for _, s, _ in seqs()) == [29999, 30000, 30001], seqs()
    # μικρότερος χειροκίνητος αριθμός: «Άκυρο» στην ερώτηση = η αρίθμηση δεν επιστρέφει πίσω
    app.page.evaluate("window.prompt = () => '25000'; window.confirm = () => false")
    app.go('/letters/new').fill(subject='Γ', body='x').click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/4')
    app.go('/letters')
    assert '30002' in app.text('#protonext')
    assert not app.errors, app.errors


def test_letters_archive_pdf_download(app):
    """Αρχείο Επιστολών: σε κάθε γραμμή, δίπλα στον Αρ. Πρωτ., λήψη του PDF."""
    app.connect_local()
    app.go('/letters/new').fill(subject='Λήψη PDF', body='Κείμενο.').click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    app.go('/letters')
    with app.page.expect_download(timeout=60000) as dl:
        app.page.locator('tr', has_text='Λήψη PDF').locator('[data-act=dlpdf]').click()
    d = dl.value
    assert d.suggested_filename.endswith('.pdf') and '20545' in d.suggested_filename
    assert Path(d.path()).read_bytes()[:4] == b'%PDF'


def test_letters_archive_delete(app):
    # Αρχείο Επιστολών: «🗑 Διαγραφή» στις Ενέργειες, με ερώτηση επιβεβαίωσης
    app.connect_local()
    for subj in ['Να μείνει', 'Να διαγραφεί']:
        app.go('/letters/new').fill(subject=subj, body='x').click('💾 Αποθήκευση')
        app.page.wait_for_selector('text=Επεξεργασία')
    subjects = lambda: sorted(app.page.evaluate("async () => (await import('./core/store.js')).db.all('letters').map((l) => l.subject)"))
    app.go('/letters')
    row = app.page.locator('tr', has_text='Να διαγραφεί')
    app.page.evaluate("window.confirm = () => false")
    row.locator('[data-act=dellet]').click()
    app.page.wait_for_timeout(300)
    assert subjects() == ['Να διαγραφεί', 'Να μείνει']
    app.page.evaluate("window.confirm = (m) => { sessionStorage.setItem('q', m); return true; }")
    row.locator('[data-act=dellet]').click()
    app.page.wait_for_selector('text=Η επιστολή διαγράφηκε')
    assert subjects() == ['Να μείνει'] and 'Να διαγραφεί' in app.page.evaluate("sessionStorage.getItem('q')")
    assert 'Να διαγραφεί' not in app.text()
    assert not app.errors, app.errors


def test_decree_hmeis_artwork(app, tmp_path):
    # «ΗΜΕΙΣ» στα Διατάγματα: καλλιγραφική εικόνα, μεγάλη, πίσω από το κείμενο, με μικρό ύψος γραμμής· και στο Word
    import zipfile
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    app.fill(matter='διορισμού Μεγάλων Αξιωματικών')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.pick('.registry-search', 'Παπαδ')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/1')
    app.page.wait_for_function("() => { const i = document.querySelector('.decbody .hmeis img'); return i && i.complete && i.naturalWidth > 0; }")
    box = app.page.evaluate("""() => { const s = document.querySelector('.decbody .hmeis'), i = s.querySelector('img');
      return { span: s.getBoundingClientRect().height, img: i.getBoundingClientRect().height, z: getComputedStyle(i).zIndex }; }""")
    assert box['img'] > box['span'] * 1.5 and box['z'] == '-1', box  # η εικόνα είναι μεγαλύτερη από τον χώρο που πιάνει (πίσω από το κείμενο)
    assert not app.text('.decbody').startswith('ΗΜΕΙΣ') and 'ΔΙΟΡΙΖΟΜΕΝ' not in app.text('.decbody')
    assert app.page.locator('.decbody .diorizomen img[src$="img/diorizomen.png"]').count() >= 1
    with app.page.expect_download() as dl:
        app.click('⬇ Word')
    f = tmp_path / 'd.docx'
    dl.value.save_as(f)
    with zipfile.ZipFile(f) as z:
        sizes = [z.getinfo(n).file_size for n in z.namelist() if n.startswith('word/media/')]
        doc = z.read('word/document.xml').decode()
    assert all(Path(f'img/{n}.png').stat().st_size in sizes for n in ['hmeis', 'diorizomen']) and '>ΗΜΕΙΣ<' not in doc and '>ΔΙΟΡΙΖΟΜΕΝ<' not in doc, sizes
    # Διάταγμα απονομής: «ΑΠΟΝΕΜΕΙ» ως καλλιγραφική εικόνα
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const d = db.all('decree_documents')[0];
      await db.save('t', (tx) => tx.update('decree_documents', d.id, { body: d.body.replace('ΔΙΟΡΙΖΟΜΕΝ', 'ΑΠΟΝΕΜΕΙ') })); }""")
    app.go('/decrees/1')
    assert app.page.locator('.decbody .aponemei img[src$="img/aponemei.png"]').count() >= 1 and 'ΑΠΟΝΕΜΕΙ' not in app.text('.decbody')
    assert not app.errors, app.errors


def test_visits_link_to_declarations(app):
    # Επισκέψεις Στοών: κουμπί «🗳 Δηλώσεις διάθεσης» προς την αναφορά δηλώσεων των Μ. Αξιωματικών
    app.connect_local()
    app.go('/visits')
    b = app.page.locator('main a.btn', has_text='Δηλώσεις διάθεσης')
    assert b.count() == 1 and b.get_attribute('href') == '#/declarations'


def test_declarations_single_page_report_needs_code(app):
    # Μία σελίδα δηλώσεων· η «Διαχειριστική Αναφορά & PDF» ανοίγει την καρτέλα της αναφοράς, όπου ζητείται κωδικός
    app.connect_local()
    app.go('/declarations')
    src = lambda: app.page.get_attribute('#declFrame', 'src')
    assert src().endswith('?embed=1#form') and app.page.locator('.decltabs button').count() == 3
    app.page.click('.decltabs [data-view=report]')
    assert src().endswith('?embed=1#report')
    # κουμπί «🔒 Ενημέρωση ΜΔ» στο πάνω μενού → κατευθείαν η καρτέλα της Ενημέρωσης ΜΔ
    app.go('/')
    app.page.locator('.top nav a[href="#/declarations?view=report"]').click()
    app.page.wait_for_selector('#declFrame')
    assert src().endswith('?embed=1#report') and 'primary' in app.page.get_attribute('.decltabs [data-view=report]', 'class')
    app.go('/settings')
    assert 'Κωδικός αναφοράς' not in app.text()
def test_declarations_constitution_helper_and_decree_signature(app):
    app.connect_local()
    app.page.route('https://script.google.com/**', lambda r: r.fulfill(json={'ok': True, 'data': {}}))
    app.go('/declarations')
    app.page.click('.decltabs [data-view=report]')
    assert app.page.locator('#declFrame').get_attribute('src') == 'declarations/?embed=1#report'
    df = app.page.frame_locator('#declFrame')
    df.locator('#officer-filter').first.wait_for(state='attached')
    fr = [f for f in app.page.frames if '/declarations/' in f.url][0]
    fr.wait_for_function("() => typeof officerOf === 'function' && document.querySelectorAll('#officer-select option').length > 2")
    assert fr.evaluate("() => getComputedStyle(document.querySelector('.nav-tabs')).display") == 'none'  # ένα μόνο μενού
    assert fr.evaluate("() => { const o = officerOf('Λσεβ. Αδ. Χρήστος Διαβάτης, ΠΜΞ'); return o && officerValue(o); }") == 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)'
    assert 'ΘΕΜΙΣΤΟΚΛΗΣ 96' in fr.evaluate("() => officerValue(OFFICERS.find((o) => o.name === 'Σκιαδόπουλος Σπυρίδων του Μιχαήλ'))")
    # Ο Μ.Δ. σε ξεχωριστό μπλε πλαίσιο· στη λίστα πρώτα οι εν ενεργεία, μετά οι Πρώην, με τη σειρά της Επετηρίδας
    assert 'Μπενετάτος' in df.locator('.gm-line').inner_text()
    opts = fr.evaluate("() => [...document.querySelectorAll('#officer-select option')].map((o) => [o.className, (o.parentElement.label || ''), o.textContent])")
    heads = [i for i, o in enumerate(opts) if o[0] == 'sect']
    assert len(heads) == 2 and 'ΕΝ ΕΝΕΡΓΕΙΑ' in opts[heads[0]][2] and 'ΠΡΩΗΝ' in opts[heads[1]][2]
    assert not any(o[1].startswith('Πρώην') for o in opts[heads[0]:heads[1]]) and all(o[1].startswith('Πρώην') for o in opts[heads[1] + 1:])
    ranks = lambda xs: [int(o[2].split('.')[0]) for o in xs if o[0] != 'sect']
    assert ranks(opts[heads[0]:heads[1]]) == sorted(ranks(opts[heads[0]:heads[1]])) and ranks(opts[heads[1]:]) == sorted(ranks(opts[heads[1]:]))
    assert not any('Μπενετάτος' in o[2] for o in opts)
    # Αριθμοί πεδίων, χωρίς χειροκίνητο πεδίο· η αναζήτηση αφήνει μόνο τα ονόματα που ταιριάζουν (και τα αξιώματά τους)
    assert df.locator('#officer-manual').count() == 0 and df.locator('.fno', has_text='1.2').count() == 1
    fr.evaluate("() => buildOfficerSelect('σκιαδ')")  # η σελίδα είναι στην αναφορά· το φίλτρο καλείται απευθείας
    left = fr.evaluate("() => { const s = document.getElementById('officer-select'); return [[...s.options].filter((o) => o.value).map((o) => o.textContent), s.querySelectorAll('optgroup').length, s.size]; }")
    assert len(left[0]) == 3 and all('Σκιαδόπουλος' in t for t in left[0]) and left[1] == 3 and left[2] > 1, left
    fr.evaluate("() => buildOfficerSelect('διαβατ')")
    assert fr.evaluate("() => document.getElementById('officer-select').value") == 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)'
    assert '✓ Επιλέχθηκε' in fr.evaluate("() => document.getElementById('officer-picked').innerText")
    # Πολλά αποτελέσματα: κουμπιά κάτω από το 1.1 (για κινητά)· ένα πάτημα επιλέγει το όνομα
    fr.evaluate("() => buildOfficerSelect('σκιαδ')")
    assert fr.evaluate("() => document.querySelectorAll('#officer-results .officer-pick').length") == 3
    fr.evaluate("() => document.querySelector('#officer-results .officer-pick').click()")
    assert fr.evaluate("() => document.getElementById('officer-select').value") == 'Σκιαδόπουλος Δημήτριος (Μέγας Γραμματεύς)'
    assert fr.evaluate("() => document.getElementById('officer-results').hidden && !document.getElementById('officer-picked').hidden")
    fr.evaluate("() => buildOfficerSelect('')")
    assert fr.evaluate("() => VIEWS.programme") == 'Πρόγραμμα Επισκέψεων του Σεβασμιωτάτου Μεγάλου Διδασκάλου και των Εκπροσωπήσεών του'
    app.go('/declarations?view=form')  # παλιός σύνδεσμος → η μία σελίδα
    app.page.wait_for_selector('#declFrame')
    assert app.page.url.endswith('#/declarations')
    # Το Σύνταγμα δεν εμφανίζεται στις Δηλώσεις· μόνο πλακίδιο στην Αρχική και κάρτα στην Πύλη (αυτόνομη σελίδα constitution/)
    assert 'Συντάγματ' not in app.text() and app.page.locator('#constFrame, .constitution-box, #constLink').count() == 0
    app.go('/portal')
    c = app.page.locator('a.portal-card[href="constitution/"]')  # κάρτα στην Πύλη, σε νέα καρτέλα
    assert c.count() == 1 and c.get_attribute('target') == '_blank' and '📜 Σύνταγμα ΕΜΣτΕ' in c.inner_text()
    app.go('/')  # μόνο πλακίδιο στην Αρχική, που ανοίγει την αυτόνομη σελίδα
    t = app.page.locator('.dtile', has_text='📜 Σύνταγμα')
    assert t.count() == 1 and t.locator('a.btn').get_attribute('href') == 'constitution/' and t.locator('a.btn').get_attribute('target') == '_blank'
    cp = app.page.context.new_page()
    cp.goto(app.page.url.split('#')[0] + 'constitution/')
    cp.locator('#emptyState').first.wait_for(state='attached')
    w = cp.evaluate("() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]")
    assert w[0] <= w[1] + 1, w  # χωρίς οριζόντια υπερχείλιση
    assert cp.locator('a[href*="#/"]').count() == 0  # χωρίς συνδέσμους προς την εφαρμογή
    # Αναζήτηση: δημοτική λέξη βρίσκει την καθαρεύουσα («παραίτηση» → «παραίτησις»), επισημαίνεται, «Κανόνας 12» φέρνει πρώτο τον 12
    cp.fill('#searchInput', 'παραίτηση')
    assert int(cp.text_content('#resultCount')) > 0 and cp.locator('.result-item .mini-number').first.text_content() == '183'
    assert cp.text_content('#articleNumber') == 'Κανόνας 183' and cp.locator('#articleText mark').count() > 0
    cp.fill('#searchInput', 'Κανόνας 12')
    assert cp.locator('.result-item .mini-number').first.text_content() == '12' and cp.text_content('#articleNumber') == 'Κανόνας 12'
    # σύνθετο ερώτημα χωρίς Κανόνα με ΟΛΕΣ τις λέξεις: οι πιο σχετικοί (μερικό ταίριασμα), όχι 0
    cp.fill('#searchInput', 'παραίτηση σεβασμίου ενεργού')
    assert 'μερικό ταίριασμα' in cp.text_content('#resultsHeading') and int(cp.text_content('#resultCount')) > 0
    # Περίληψη με AI: η σελίδα στέλνει ερώτημα + αριθμούς Κανόνων στο Apps Script (όχι κείμενα) και δείχνει περίληψη, επιλογές, Κανόνες
    import json as _j
    sent = []
    def ai(route):
        sent.append(_j.loads(route.request.post_data))
        route.fulfill(json={'ok': True, 'rules': sent[-1]['rules'], 'answer': {
            'summary': 'Ο Σεβάσμιος δύναται να παραιτηθεί.', 'notes': 'Επιφύλαξη.',
            'options': [{'title': 'Γραπτή παραίτηση', 'description': 'Προς τον Γραμματέα.', 'rules': ['183']}],
            'rules': [{'number': '106', 'relevance': 'Αδυναμία του Σεβασμίου.'}]}})
    cp.route('https://script.google.com/**', ai)
    cp.click('#aiBtn')
    cp.locator('.ai-option').wait_for()
    b = sent[0]
    assert b['action'] == 'ask' and b['question'] == 'παραίτηση σεβασμίου ενεργού' and '183' in b['rules'] and 0 < len(b['rules']) <= 15 and 'text' not in b
    t = cp.inner_text('#aiPanel')
    assert 'Ο Σεβάσμιος δύναται να παραιτηθεί.' in t and 'Γραπτή παραίτηση' in t and 'Επιφύλαξη.' in t
    cp.locator('.ai-rules .rule-link').click()
    assert cp.text_content('#articleNumber') == 'Κανόνας 106'
    cp.unroute('https://script.google.com/**')
    cp.route('https://script.google.com/**', lambda r: r.fulfill(json={'ok': False, 'error': 'ai_not_configured'}))
    cp.click('#aiBtn')
    cp.locator('.ai-error').wait_for()
    assert 'δεν έχει ενεργοποιηθεί' in cp.inner_text('#aiPanel')
    cp.fill('#searchInput', 'xyzq')
    assert cp.text_content('#resultCount') == '0'
    cp.fill('#searchInput', '')
    # PDF του Συντάγματος: προβολή και λήψη
    assert cp.locator('a.pdf-btn[href="constitution.pdf"][target=_blank]').count() == 1 and cp.locator('a.pdf-btn[download]').count() == 1
    assert (ROOT / 'constitution' / 'constitution.pdf').read_bytes()[:5] == b'%PDF-'
    cp.close()
    # Διατάγματα: η υπογραφή έμεινε ως είχε (δεν είναι χαιρετισμός)
    html = app.page.evaluate("async () => (await import('./core/paper.js')).reportPaper('x', '', '', { signatures: true })")
    assert 'ΜΕΓΑΣ ΓΡΑΜΜΑΤΕΑΣ' in html and 'Με αφοσίωση' not in html


def test_declarations_gm_decision_on_the_spot(browser, base_url):
    # Αναφορά (με κωδικό): ο Μ.Δ. επιλέγει εκπρόσωπο ανάμεσα σε όσους δήλωσαν ή «αυτοπροσώπως»·
    # η απόφαση φαίνεται στις κάρτες της Δήλωσης (όχι πίνακας στο «Πρόγραμμα Επισκέψεων Μ.Δ.»)
    import json
    decided = {}

    def api(route):
        b = json.loads(route.request.post_data or '{}')
        a = b.get('action')
        if a == 'report':
            out = {'ok': b.get('key') == 'test-key', 'decisions': decided,
                   'data': {'atlas_118': [{'officer': 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)', 'rank': 283}]}}
        elif a == 'decide':
            assert b.get('key') == 'test-key'
            decided[b['meeting']] = b['representative']
            out = {'ok': True, 'decisions': decided}
        elif a == 'decisions':
            out = {'ok': True, 'decisions': decided}
        else:
            out = {'ok': True}
        route.fulfill(json=out)

    page = browser.new_page()
    page.route('https://script.google.com/**', api)
    page.route('https://accounts.google.com/**', lambda r: r.abort())
    page.goto(base_url + 'declarations/#report')
    page.evaluate("document.getElementById('auth-alt').open = true")
    page.fill('#admin-pass', 'test-key')
    page.click('#auth-btn')
    sel = page.locator('#report-table-body tr').nth(1).locator('.decide-select')
    sel.wait_for()
    opts = sel.locator('option').all_inner_texts()
    assert 'Χωρίς απόφαση' in opts[0] and 'αυτοπροσώπως' in opts[1] and 'Διαβάτης' in opts[2]
    sel.select_option('Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)')
    page.wait_for_selector('.decide-state.ok')
    page.locator('#report-table-body tr').nth(0).locator('.decide-select').select_option('Ο Μέγας Διδάσκαλος (αυτοπροσώπως)')
    page.wait_for_function("document.querySelectorAll('.decide-state.ok').length === 2")
    assert decided == {'atlas_118': 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)', 'akropolis_104': 'Ο Μέγας Διδάσκαλος (αυτοπροσώπως)'}
    # PDF: έντονο κουμπί (και επάνω)· στην εκτύπωση κρύβεται η στήλη «Απόφαση Μ.Δ.» και οι θυρεοί — συμπυκνωμένος πίνακας
    assert page.locator('.btn-print').count() == 2 and page.locator('.report-top-actions .btn-print').is_visible()
    page.emulate_media(media='print')
    assert not page.locator('.report-table th').nth(4).is_visible() and not page.locator('#report-table-body tr').first.locator('td').nth(4).is_visible()
    assert page.locator('.report-table th').nth(3).is_visible() and page.eval_on_selector('#report-table-body tr', 'e => e.getBoundingClientRect().height') < 60
    page.emulate_media(media='screen')
    page.goto(base_url + 'declarations/#programme')
    assert page.locator('#decisions-body').count() == 0 and 'Αποφάσεις Μεγάλου Διδασκάλου' not in page.locator('#programme-view').inner_text()
    page.goto(base_url + 'declarations/#form')
    page.wait_for_selector('.meeting-decision')
    assert 'Διαβάτης' in page.locator('.meeting-card', has_text='ΑΤΛΑΣ').inner_text()
    page.close()


def test_gm_decisions_in_app_with_declarations(app):
    import datetime as _dt
    # ③ Αποφάσεις Μ.Δ. μέσα στην εφαρμογή, πάνω στις Επισκέψεις: δηλώσεις διάθεσης (κωδικός, μόνο στην καρτέλα), απόφαση της σελίδας Δηλώσεων
    # (παλιοί κωδικοί του config.js), επιλογή και αποθήκευση· ο εκπρόσωπος φαίνεται στην καρτέλα του μέλους
    app.connect_local()
    import json as _j
    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        if b.get('action') == 'decisions':
            return route.fulfill(json={'ok': True, 'decisions': {'atlas_118': 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)'}})
        if b.get('action') == 'report':
            ok = b.get('key') == 'kleidi'
            return route.fulfill(json={'ok': ok, 'error': '' if ok else 'unauthorized', 'data': {'l104_20261102': [{'officer': 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)', 'rank': 5}]}})
        return route.fulfill(json={'ok': False, 'error': 'unknown_action'})
    app.page.route('https://script.google.com/**', api)
    add_member(app, surname='Διαβάτης', first='Χρήστος', email='d@example.com', mobile='6977000123')
    dmid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((x) => x.surname === 'Διαβάτης').id")
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.surname === 'Διαβάτης');
      await db.save('x', (tx) => { tx.replace('visits', []);
        tx.insert('reps', { name: 'Χρήστος', surname: 'Διαβάτης', office: 'Βοηθός Μέγας Γραμματεύς', email: '', mobile: '', member_id: m.id });
        tx.insert('visits', { visit_date: '2026-11-02', lodge: 'ΑΤΛΑΣ', lodge_number: '118', location: '', province: 'ΕπΜΣτ. Πειραιώς', rep_id: null, notes: '' });
        tx.insert('visits', { visit_date: '2026-11-02', lodge: 'ΑΚΡΟΠΟΛΙΣ', lodge_number: '104', location: '', province: 'ΕπΜΣτ. Αθηνών', rep_id: null, notes: '' });
        const gm = tx.insert('reps', { name: 'Ιωάννης', surname: 'Μπενετάτος', office: 'Μέγας Διδάσκαλος', email: '', mobile: '' });
        tx.insert('visits', { visit_date: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10), lodge: 'ΕΝΩΣΙΣ', lodge_number: '16', location: '', province: 'ΕπΜΣτ. Ιονίων Νήσων', rep_id: gm.id, notes: '' }); });
      sessionStorage.setItem('nglg-decl-key', 'kleidi');
      // η αυτόματη δημοσίευση του προγράμματος (400 ms μετά την αποθήκευση) να τελειώσει πριν ανοίξει η σελίδα
      await new Promise((r) => setTimeout(r, 600)); await (await import('./modules/visits.js')).publishProgramme(); }""")
    app.go(f'/visits/decisions?frm=2026-10-01&to={_dt.date.today() + _dt.timedelta(days=400)}')
    # όπου πηγαίνει ο ίδιος ο ΜΔ δεν χρειάζεται απόφαση: δεν εμφανίζεται (μόνο στις Επισκέψεις Στοών)
    assert app.page.locator('.gd-card', has_text='ΕΝΩΣΙΣ').count() == 0 and 'με τον Μ.Δ. αυτοπροσώπως' in app.text()
    # ενιαία λογική: η απόφαση της σελίδας Δηλώσεων (ΑΤΛΑΣ) περνά ΑΥΤΟΜΑΤΑ στην Επίσκεψη
    app.page.wait_for_selector('text=1 απόφαση(-εις) από τη σελίδα Δηλώσεων')
    app.page.wait_for_selector('text=1 δηλώσεις διάθεσης')
    assert app.page.locator('.gd-card', has_text='ΑΤΛΑΣ').count() == 0
    akro = app.page.locator('.gd-card', has_text='ΑΚΡΟΠΟΛΙΣ')
    assert '✋ Δήλωσαν' in akro.inner_text()
    akro.locator('.gd-decl [data-pick]').click()
    app.page.click('#gdSave')
    app.page.wait_for_selector('text=Αποθηκεύτηκαν 1 αποφάσεις')
    st = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('visits').map((v) => (db.get('reps', v.rep_id) || {}).surname); }")
    assert st == ['Διαβάτης', 'Διαβάτης', 'Μπενετάτος'], st
    # με εκπρόσωπο πλέον: δεν εμφανίζονται (μόνο όσες περιμένουν απόφαση)· με «all=1» ξαναφαίνονται για αλλαγή
    app.go(f'/visits/decisions?frm=2026-10-01&to={_dt.date.today() + _dt.timedelta(days=400)}')
    assert app.page.locator('.gd-card').count() == 0 and '2 με εκπρόσωπο ήδη' in app.text() and 'περιμένουν απόφαση' in app.text()
    app.go(f'/visits/decisions?frm=2026-10-01&to={_dt.date.today() + _dt.timedelta(days=400)}&all=1')
    assert app.page.locator('.gd-card').count() == 2
    app.go('/visits')
    assert 'ΕΝΩΣΙΣ' in app.text()
    # Μητρώο: η καρτέλα του μέλους δείχνει τις εκπροσωπήσεις του ΜΔ
    dump = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return [db.head, db.all('member_registry').map((m) => m.id + ':' + m.surname)]; }")
    assert any(x.endswith(':Διαβάτης') for x in dump[1]), dump
    app.go(f'/members/{dmid}')
    # παλιές μόνο εκπροσωπήσεις → η ενότητα είναι κλειστή (details)· διαβάζουμε όλο το περιεχόμενο, ανεξάρτητα από τη σημερινή ημερομηνία
    t = app.page.locator('.mv-card').text_content()
    assert 'Εκπροσωπήσεις του Μεγάλου Διδασκάλου' in t and 'ΑΤΛΑΣ' in t and 'ΑΚΡΟΠΟΛΙΣ' in t, t
    # η σελίδα Δηλώσεων παίρνει τις Εργασίες από τις Επισκέψεις (κοινός κωδικός)
    ms = app.page.evaluate("async () => (await import('./modules/visits.js')).publicMeetings('2026-10-24').map((m) => m.id + ' ' + m.date)")
    assert 'l104_20261102 Δευτέρα 02/11/2026' in ms and 'l118_20261102 Δευτέρα 02/11/2026' in ms, ms


def test_decree_design_header_builder_and_office_image(app):
    # Σχεδίαση σελίδας Διατάγματος: builder κεφαλίδας κειμένων και εικόνα αξιώματος 90×90 στο κέντρο-δεξιά, στο ύψος του αξιώματος
    app.connect_local()
    tid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('letter_templates').find((t) => t.key === 'decree-appoint').id")
    app.go(f'/templates/{tid}/design')
    app.page.check('#hdOn')
    app.page.locator('.hd-line input[data-f=text]').first.fill('ΚΕΦΑΛΙΔΑ ΔΟΚΙΜΗΣ')
    app.page.click('[data-hd=add]')
    app.page.locator('.hd-line input[data-f=text]').last.fill('Γραμμή χρυσή')
    app.page.locator('.hd-line select[data-f=color]').last.select_option('gold')
    app.page.set_input_files('input[data-up=office]', str(ROOT / 'programme' / 'emblem.jpg'))
    app.page.wait_for_selector('#dzp .dec-office-img')
    # όνομα του Αδελφού έντονα 20px· το ΗΜΕΙΣ δεν ακουμπά τη γραμμή «υπ’ αριθμ. …, ημερ. …»· εικόνα «ΔΙΟΡΙΖΟΜΕΝ & ΕΝΔΥΟΜΕΝ»
    st = app.page.evaluate("""() => { const p = document.querySelector('#dzp .paper').getBoundingClientRect(), mm = p.width / 210, g = (s) => document.querySelector('#dzp ' + s).getBoundingClientRect(),
      n = getComputedStyle(document.querySelector('#dzp .dec-name')); return { name: document.querySelector('#dzp .dec-name').textContent, w: n.fontWeight, fs: n.fontSize,
      gap: (g('.hmeis img').top - g('.dec-no').bottom) / mm, no: document.querySelector('#dzp .dec-no').textContent, dio: g('.diorizomen img').width / g('.diorizomen img').height }; }""")
    assert st['name'] == 'Ιωάννην Παπαδόπουλον' and st['w'] == '700' and st['fs'] == '22px' and st['gap'] > 1.5 and ', ημερ. ' in st['no'] and 1.8 < st['dio'] < 2.6, st
    head = app.text('#dzp .head-custom')
    assert 'ΚΕΦΑΛΙΔΑ ΔΟΚΙΜΗΣ' in head and 'Γραμμή χρυσή' in head
    b = app.page.evaluate("""() => { const p = document.querySelector('#dzp .paper').getBoundingClientRect(), mm = p.width / 210,
      i = document.querySelector('#dzp .dec-office-img').getBoundingClientRect(), s = document.querySelector('#dzp .dec-office').getBoundingClientRect();
      return { left: (i.left - p.left) / mm, right: (i.right - p.left) / mm, w: i.width / mm, txtRight: (s.right - p.left) / mm,
        dy: Math.abs((i.top + i.bottom) / 2 - (s.top + s.bottom) / 2) / mm }; }""")
    assert abs(b['left'] - 150) < 1 and b['right'] < 194 and abs(b['w'] - 90 * 25.4 / 96) < 1 and b['txtRight'] < b['left'] and b['dy'] < 1.5, b
    # σύρσιμο του πλαισίου «Αξίωμα»: 10 mm δεξιά και 5 mm κάτω· η γωνία ◢ μεγαλώνει την εικόνα
    def drag(sel, dx_mm, dy_mm):
        pw = app.page.evaluate("document.querySelector('#dzp .paper').getBoundingClientRect().width")
        r = app.page.locator(sel).bounding_box()
        x, y = r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
        app.page.mouse.move(x, y); app.page.mouse.down()
        app.page.mouse.move(x + dx_mm * pw / 210, y + dy_mm * pw / 210, steps=5); app.page.mouse.up()
    drag('#dzp .dz-office', 10, 5)
    assert abs(float(app.page.input_value('[data-o=x]')) - 160) < 0.6 and abs(float(app.page.input_value('[data-o=dy]')) - 5) < 0.6
    drag('#dzp .dz-office .dz-h', 5, 0)
    assert int(app.page.input_value('[data-o=size]')) > 100
    app.page.click('[data-opreset=default]')
    assert app.page.input_value('[data-o=x]') == '150' and app.page.input_value('[data-o=size]') == '90'
    app.click('💾 Αποθήκευση σχεδίασης')
    app.page.wait_for_timeout(500)
    L = app.page.evaluate(f"async () => (await import('./core/store.js')).db.get('letter_templates', {tid}).layout")
    assert L['head']['on'] and L['head']['lines'][0]['text'] == 'ΚΕΦΑΛΙΔΑ ΔΟΚΙΜΗΣ' and L['office']['file'].endswith('.jpg') and L['office']['size'] == 90
    # Word: η κεφαλίδα του builder περνά και στο έγγραφο
    n = app.page.evaluate("async () => { const { letterBlocks } = await import('./core/docx.js'); return letterBlocks({ head: { emblem: true, lines: [{ text: 'Α', size: 22, bold: true, hex: '1F355D' }, { text: 'Β', size: 11 }] }, paragraphs: [] }).filter((b) => b.text === 'Α' || b.text === 'Β').length; }")
    assert n == 2


def test_decree_diorizomen_builder_and_appoint_matter(app):
    # ΔΙΟΡΙΖΟΜΕΝ: πλάτος/ύψος και κάθετη θέση από τη Σχεδίαση σελίδας, πάντα στο κέντρο· «Περί Διορισμού Μεγάλων Αξιωματικών»
    app.connect_local()
    tid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('letter_templates').find((t) => t.key === 'decree-appoint').id")
    app.go(f'/templates/{tid}/design')
    app.page.wait_for_selector('#dzp .act-art.diorizomen')
    geo = """() => { const p = document.querySelector('#dzp .paper').getBoundingClientRect(), mm = p.width / 210, a = document.querySelector('#dzp .act-art.diorizomen').getBoundingClientRect();
      return { cx: ((a.left + a.right) / 2 - p.left) / mm, w: a.width / mm, h: a.height / mm, top: (a.top - p.top) / mm }; }"""
    g0 = app.page.evaluate(geo)
    assert abs(g0['w'] - 45) < 0.6 and abs(g0['h'] - 20.7) < 0.6 and abs(g0['cx'] - 105) < 2, g0
    assert 'Ελλάδος, λαβόντες υπ’ όψιν τας διατάξεις' in app.text('#dzp .decbody')  # μία παράγραφος, χωρίς κενό ανάμεσα
    app.page.fill('[data-a=w]', '60')
    g1 = app.page.evaluate(geo)
    assert abs(g1['w'] - 60) < 0.6 and abs(g1['h'] - 60 * 0.4608) < 0.6 and abs(g1['cx'] - 105) < 2, g1
    app.page.uncheck('#dLock'); app.page.fill('[data-a=h]', '15')
    app.page.fill('[data-a=dy]', '-4')
    g2 = app.page.evaluate(geo)
    assert abs(g2['h'] - 15) < 0.6 and abs(g2['w'] - 60) < 0.6 and abs(g2['top'] - (g1['top'] - 4)) < 0.8 and abs(g2['cx'] - 105) < 2, (g1, g2)
    app.click('💾 Αποθήκευση σχεδίασης')
    app.page.wait_for_timeout(500)
    L = app.page.evaluate(f"async () => (await import('./core/store.js')).db.get('letter_templates', {tid}).layout")
    assert L['dior']['w'] == 60 and L['dior']['h'] == 15 and L['dior']['dy'] == -4, L
    # Νέο Διάταγμα: με ΔΙΟΡΙΖΟΜΕΝ το «Περί» συμπληρώνεται, και η εικόνα μπαίνει στη θέση του ΔΙΟΡΙΖΟΜΕΝ
    app.go('/decrees/new')
    app.page.wait_for_selector('#df')
    assert app.page.input_value('[name=matter]') == 'Διορισμού Μεγάλων Αξιωματικών'
    app.page.select_option('#dAction', 'award')
    assert app.page.input_value('[name=matter]') == 'Απονομής Αξιώματος Πρώην Μεγάλου Αξιωματικού'
    app.page.select_option('#dAction', 'appoint')
    assert app.page.input_value('[name=matter]') == 'Διορισμού Μεγάλων Αξιωματικών'
    app.go(f'/templates/{tid}/design')
    app.page.wait_for_selector('#dzp .act-art.diorizomen')
    assert not app.page.is_visible('#dOrig')  # χωρίς δική του εικόνα: όχι «Αρχική εικόνα»
    app.page.set_input_files('input[data-up=dior]', str(ROOT / 'img' / 'diorizomen.png'))
    app.page.wait_for_selector('#dOrig', state='visible')
    app.page.click('#dOrig')
    assert not app.page.is_visible('#dOrig') and app.page.input_value('[data-a=w]') == '45'


def test_declarations_protocol_and_report_need_code(browser, base_url):
    # «🔒 ΠΡΩΤΟΚΟΛΛΟ ΕΞΕΡΧΟΜΕΝΩΝ» και «🔒 Διαχειριστική Αναφορά»: φαίνονται πάντα, ανοίγουν μόνο με τον κωδικό (έλεγχος στον server)
    import json
    page = browser.new_page()
    page.route('https://accounts.google.com/**', lambda r: r.abort())
    page.context.route('https://drive.google.com/**', lambda r: r.fulfill(body='drive'))
    page.route('https://script.google.com/**', lambda r: r.fulfill(json={'ok': json.loads(r.request.post_data or '{}').get('key') == 'test-key', 'data': {}, 'decisions': {}}))
    page.goto(base_url + 'declarations/#form')
    assert page.is_visible('.tab-btn[data-view=report]')
    assert page.locator('a[href*="drive.google.com"]').count() == 0  # ο σύνδεσμος δεν είναι ανοιχτός στη σελίδα
    page.click('button.header-link')
    page.fill('#protocol-pass', 'wrong')
    page.click('#protocol-dlg .btn-submit')
    page.wait_for_selector('#protocol-msg.error')
    assert 'Λανθασμένος' in page.inner_text('#protocol-msg')
    with page.context.expect_page() as popup:
        page.fill('#protocol-pass', 'test-key')
        page.click('#protocol-dlg .btn-submit')
    popup.value.wait_for_url('https://drive.google.com/**')
    assert not page.is_visible('#protocol-dlg')
    page.close()
    page = browser.new_page()
    page.route('https://accounts.google.com/**', lambda r: r.abort())
    page.route('https://script.google.com/**', lambda r: r.fulfill(json={'ok': json.loads(r.request.post_data or '{}').get('key') == 'test-key', 'data': {}, 'decisions': {}}))
    page.goto(base_url + 'declarations/#report')
    assert page.is_visible('#admin-pass')  # κωδικός πρώτα, χωρίς άνοιγμα πτυσσόμενου
    page.fill('#admin-pass', 'test-key')
    page.press('#admin-pass', 'Enter')
    page.wait_for_selector('#report-content', state='visible')
    page.close()


def test_master_mason_diplomas_registry_codes_and_import(app, tmp_path):
    # Δίπλωμα Διδασκάλου Τέκτονος: αρ. μητρώου MM<δίπλωμα>, αλλιώς M<αριθμός>· εισαγωγή Excel με ημερομηνίες και Στοά Εγέρσεως,
    # αντιστοίχιση και συγκρούσεις· ανά Στοά, αναζήτηση, πρότυπο Excel και εκτύπωση Διπλώματος
    from openpyxl import Workbook
    app.connect_local()
    ids = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const {insertMember} = await import('./modules/members.js'); let a, b, c;
      await db.save('x', (tx) => { a = insertMember(tx, { surname: 'Διπλωματούχος', first_name: 'Πέτρος', lodges: [{ name: 'ΑΘΗΝΑ', number: '1', status: 'ΕΝΕΡΓΟ' }] });
        b = insertMember(tx, { surname: 'Άλλος', first_name: 'Νίκος', lodges: [{ name: 'ΑΘΗΝΑ', number: '1', status: 'ΕΝΕΡΓΟ' }] });
        c = insertMember(tx, { surname: 'Κάτοχος', first_name: 'Γιώργος', diploma_no: '777', date_ea: '2001-01-01' }); }); return [a, b, c]; }""")
    reg = app.page.evaluate(f"async () => (await import('./core/store.js')).db.get('member_registry', {ids[0]}).registry_no")
    wb = Workbook(); ws = wb.active
    ws.append(['Ονοματεπώνυμο', 'Αρ. Διπλώματος', 'Ημ. Εισδοχής (Μαθητής)', 'Ημ. Διελεύσεως (Εταίρος)', 'Ημ. Εγέρσεως (Διδάσκαλος)', 'Στοά Εγέρσεως', 'Αρ. Στοάς Εγέρσεως'])
    ws.append(['Διπλωματούχος Πέτρος', 24680, '15/03/2010', '20/11/2010', '10/06/2011', 'Σεβ. Στοά «ΑΘΗΝΑ»', 1])
    ws.append(['Άλλος Νίκος', 777, '', '', '', '', '']); ws.append(['Ανύπαρκτος Τάδε', 999, '', '', '', '', ''])
    ws.append(['Κάτοχος Γιώργος', 777, '2002-02-02', '', '', '', ''])
    f = tmp_path / 'diplomas.xlsx'; wb.save(f)
    app.go('/members')
    app.page.click('a.btn:has-text("🎓 Διπλώματα Διδασκάλου")')
    app.page.click('a.btn:has-text("⬆ Εισαγωγή Excel")')
    with app.page.expect_download() as dl:
        app.page.click('[data-act=template]')
    assert dl.value.suggested_filename == 'Πρότυπο Διπλωμάτων Διδασκάλου.xlsx'
    app.page.set_input_files('#dpFile', str(f))
    app.page.wait_for_selector('#dpApply')
    t = app.text('#dpPlan')
    assert 'Θα συμπληρωθεί' in t and 'Δεν βρέθηκε' in t and 'Ο αριθμός υπάρχει δύο φορές στο αρχείο' in t and 'Διδάσκαλος: 10/06/2011' in t and 'Στοά Εγέρσεως: ΑΘΗΝΑ' in t, t
    app.pick('.dpPick', 'Κάτοχ')  # χειροκίνητη επιλογή για το «Ανύπαρκτος Τάδε» (999)
    app.page.wait_for_function("() => !document.querySelector('.dpPick') && document.querySelector('#dpPlan').innerText.includes('(επιλογή)')")
    app.page.click('#dpApply')
    app.page.wait_for_selector('.memtable .regno.mm:has-text("MM24680")')
    m = app.page.evaluate(f"async () => {{ const {{db}} = await import('./core/store.js'); const {{regCode}} = await import('./core/people.js'); return [{ids[0]}, {ids[1]}, {ids[2]}].map((i) => {{ const m = db.get('member_registry', i); return [regCode(m), m.date_ea, m.date_fc, m.date_mm, m.mm_lodge_name, m.mm_lodge_number, m.degree]; }}); }}")
    assert m[0] == ['MM24680', '2010-03-15', '2010-11-20', '2011-06-10', 'ΑΘΗΝΑ', '1', 'Διδάσκαλος'], m
    assert m[1][0] == f"M{reg + 1}" and m[2][0] == 'MM777', m  # ο 777 είναι δύο φορές στο αρχείο: δεν καταχωρίζεται
    # αναζήτηση με τον κωδικό (και με ελληνικό «Μ»)
    for q in ['MM24680', 'ΜΜ24680', '24680']:
        app.go('/members?q=' + q + '&field=all')
        assert 'Διπλωματούχος' in app.text('.memtable'), q
    app.go(f'/members?q=M{reg + 1}&field=all')
    assert 'Άλλος' in app.text('.memtable') and 'Διπλωματούχος' not in app.text('.memtable')
    # ανά Στοά: η ΑΘΗΝΑ 1 έχει 2 ενεργά μέλη, 1 με Δίπλωμα
    app.go('/members/diplomas?tab=lodges')
    row = app.page.locator('tr', has_text='ΠΑΛΑΙΩΝ ΠΑΤΡΩΝ ΓΕΡΜΑΝΟΣ').first.inner_text().split('\t')  # το όνομα της Στοάς 1 από τον κατάλογο Στοών
    assert row[2].strip() == '2' and row[3].strip() == '1' and row[4].strip() == '1', row
    app.go('/members/diplomas?tab=list&mode=without&lodge=1')
    assert 'Άλλος' in app.text('.memtable') and 'Διπλωματούχος' not in app.text('.memtable')
    # καρτέλα μέλους και Κάρτα Μέλους (όλα τα στοιχεία: Στοές με ιδιότητα και αξιώματα, Επετηρίδα, Διατάγματα)
    app.page.evaluate(f"""async () => {{ const {{db}} = await import('./core/store.js'); const {{updateMember}} = await import('./modules/members.js');
      await db.save('x', (tx) => {{ updateMember(tx, {ids[0]}, {{ lodges: [{{ name: 'ΑΘΗΝΑ', number: '1', status: 'ΕΝΕΡΓΟ', capacity: 'Τακτικό', fee_rank: 1, jw_date: '2014-05-01', sw_date: '2015-05-01', wm_date: '2016-05-01' }}] }});
        tx.insert('member_degrees_offices', {{ member_id: {ids[0]}, record_type: 'appoint', degree: '', office: 'Μέγας Ξιφοφόρος', decree_id: null, decree_no: 600, decree_year: 2026, valid_from: '', valid_to: '', is_current: 1, notes: '' }});
        tx.insert('epeteirida', {{ aa: 1, active: 1, title: 'Μέγας Ξιφοφόρος', honorific: 'Λσεβ. Αδ.', full_name: 'Διπλωματούχος Πέτρος', rank: 'Μέγας Ξιφοφόρος', province: '', decree_no: 600, decree_year: 2026, tmd: 0, tmd_decree: '', current: '', member_id: {ids[0]} }}); }}); }}""")
    app.go(f'/members/{ids[0]}')
    assert 'MM24680' in app.text('.regcode') and app.page.input_value('[name=diploma_no]') == '24680' and app.page.input_value('[name=mm_lodge_name]') == 'ΑΘΗΝΑ'
    app.page.click('a.btn.primary:has-text("🪪 Κάρτα Μέλους")')
    app.page.wait_for_selector('.paper.member-card')
    c = app.text('.paper.member-card')
    for s_ in ['ΚΑΡΤΑ ΜΕΛΟΥΣ', 'MM24680', 'Διπλωματούχος Πέτρος', '15/03/2010', '20/11/2010', '10/06/2011', 'ΑΘΗΝΑ 1', 'Τακτικό', 'Στοά πλήρους συνδρομής',
               'Σεβάσμιος ΑΘΗΝΑ 1 (01/05/2016)', 'Α΄ Επόπτης ΑΘΗΝΑ 1 (01/05/2015)', 'Β΄ Επόπτης ΑΘΗΝΑ 1 (01/05/2014)', 'Λσεβ. Αδ.', '600/2026', 'Μέγας Ξιφοφόρος']:
        assert s_ in c, s_
    assert 'ΔΙΠΛΩΜΑ ΔΙΔΑΣΚΑΛΟΥ ΤΕΚΤΟΝΟΣ' not in c and 'MASTER MASON' not in c  # το επίσημο Δίπλωμα είναι ξεχωριστό έντυπο


def test_unified_menu_and_visits_flow(app):
    # Ενιαίο μενού: κάθε ενότητα μία φορά· Επισκέψεις ΜΔ με τα βήματα ①–⑤ και μπάρα ροής σε κάθε βήμα
    app.connect_local()
    app.go('/')
    groups = app.page.eval_on_selector_all('#mainnav details.navdrop > summary', 'els => els.map((e) => e.textContent.replace("▾", "").trim())')
    assert groups == ['✉ Έγγραφα', '👥 Μέλη', '🏛 Στοές', '📅 Επισκέψεις ΜΔ', '🏛 ΣΓΥ', '💶 Ταμείο', '🎉 Επικοινωνία', '⚙ Σύστημα'], groups
    # κάθε κατηγορία με δικό της χρώμα· οι μεγάλες με ενότητες-στήλες
    colors = app.page.eval_on_selector_all('#mainnav details.navdrop > summary', 'els => els.map((e) => getComputedStyle(e).backgroundColor)')
    assert len(set(colors)) == len(colors), colors
    assert app.page.locator('.navdrop.letters .navdrop-head').all_text_contents() == ['Επιστολές', 'Διατάγματα', 'Έντυπα & Πρωτόκολλο']
    # η τρέχουσα σελίδα σημειώνεται στο μενού και στην κατηγορία της
    app.go('/members')
    assert app.page.locator('.navdrop.members.cur a[aria-current=page][href="#/members"]').count() == 1
    hrefs = app.page.eval_on_selector_all('#mainnav a', 'els => els.map((e) => e.getAttribute("href"))')
    inner = [h for h in hrefs if h.startswith('#/')]
    assert len(inner) == len(set(inner)), inner  # κάθε σελίδα μία φορά στο μενού
    assert app.page.locator('#mainnav a[href="programme/"][target=_blank]').count() == 1 and app.page.locator('#mainnav a[href="#/members/diplomas"]').count() == 1
    assert app.page.locator('#mainnav a[href*="constitution"]').count() == 0  # το Σύνταγμα όχι στο μενού· πλακίδιο στην Αρχική και κάρτα στην Πύλη
    for step, path in [(1, '/visits'), (2, '/declarations'), (3, '/visits/decisions'), (4, '/visits/publish'), (5, '/visits/report')]:
        app.go(path)
        app.page.wait_for_selector('.vflow')
        assert app.page.locator('.vflow a.on').inner_text().startswith('①②③④⑤'[step - 1]), path


def test_member_card_in_registry(app):
    # Κάρτα Μέλους μέσα στο Μητρώο: στη λίστα, στην κορυφή της καρτέλας και στο μενού (με αναζήτηση μέλους)
    app.connect_local()
    add_member(app)
    app.go('/members')
    assert app.page.locator('.mc-cta a.mc-cta-btn[href="#/members/card"] b').inner_text() == 'ΚΑΡΤΑ ΜΕΛΟΥΣ'  # κάτω από τα κουμπιά του Μητρώου
    app.go('/members?q=Παπαδ&field=all')
    app.page.click('.memtable a.btn:has-text("🪪 Κάρτα Μέλους")')
    app.page.wait_for_selector('.paper.member-card')
    assert 'ΚΑΡΤΑ ΜΕΛΟΥΣ' in app.text('.paper.member-card')
    # email από info@ με θέμα «Κάρτα Μέλους για …» και την κάρτα σε PDF
    app.page.wait_for_selector('.mailsheet .ms-head')
    ms = app.text('.mailsheet') + ' ' + app.page.input_value('.mailsheet .ms-input[data-f="subject"]')  # το θέμα είναι πλέον επεξεργάσιμο πεδίο
    assert 'Κάρτα Μέλους για ' in ms and 'Παπαδόπουλος' in ms and 'info@nglgreece.gr' in ms and '.pdf' in ms, ms
    assert app.page.locator('#mainnav a[href="#/members/card"]').count() == 1
    app.go('/members/card')
    app.pick('#mcFind', 'Παπαδ')
    app.page.wait_for_selector('.paper.member-card')
    assert 'Παπαδόπουλος' in app.text('.paper.member-card')


def test_decree_delete_from_archive_with_confirmation(app):
    # Αρχείο Διαταγμάτων: «🗑 Διαγραφή» σε κάθε γραμμή· επαλήθευση με τα στοιχεία του Διατάγματος και διαγραφή (και των αξιωμάτων του)
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { const d = tx.insert('decree_documents', { decree_no: 901, decree_year: 2026, decree_date: '2026-10-01', matter: 'δοκιμής διαγραφής', recipient_name: 'Δοκιμαστής Αδελφός', body: 'x', template_key: 'decree-appoint' });
        tx.insert('decree_documents', { decree_no: 902, decree_year: 2026, decree_date: '2026-10-02', matter: 'παραμένει', body: 'y', template_key: 'decree-appoint' });
        tx.insert('member_degrees_offices', { member_id: 1, record_type: 'appoint', office: 'Μέγας Ξιφοφόρος', decree_id: d.id, decree_no: 901, decree_year: 2026, is_current: 1 }); }); }""")
    msgs = []
    app.page.on('dialog', lambda d: msgs.append(d.message))
    app.go('/decrees')
    app.page.locator('tr', has_text='901/2026').locator('button:has-text("🗑 Διαγραφή")').click()
    app.page.wait_for_function("() => !document.querySelector('main').innerText.includes('901/2026')")
    assert msgs and 'Οριστική διαγραφή του Διατάγματος 901/2026 «δοκιμής διαγραφής»' in msgs[0] and '1 εγγραφές αξιωμάτων' in msgs[1], msgs
    st = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return [db.all('decree_documents').map((d) => d.decree_no), db.all('member_degrees_offices').filter((o) => o.decree_no === 901).length]; }")
    assert 902 in st[0] and 901 not in st[0] and st[1] == 0, st
    assert app.page.locator('tr', has_text='902/2026').locator('button:has-text("🗑 Διαγραφή")').count() == 1


def test_decree_number_editable_and_protocol_button(app):
    # Αρ. Διατάγματος: προτείνεται ο επόμενος, αλλάζει (νέο και επεξεργασία), έλεγχος διπλού· το επόμενο έπεται του μεγαλύτερου·
    # πράσινο κουμπί «Πρωτ ΜΓραμμ Εξερχόμενα» στο Αρχείο, στο Νέο και στην Επεξεργασία
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('decree_documents', { decree_no: 520, decree_year: new Date().getFullYear(), decree_date: `${new Date().getFullYear()}-01-01`, matter: 'υπάρχον', body: 'x', template_key: 'decree-general', rules: '{"action":"general"}' }); }); }""")
    app.go('/decrees')
    assert app.page.locator('a.btn.protogreen:has-text("Πρωτ ΜΓραμμ Εξερχόμενα")').count() == 1
    app.go('/decrees/new?kind=decree-general')
    assert app.page.locator('a.btn.protogreen').count() == 1 and app.page.input_value('[name=decree_no]') == '521'
    app.page.fill('[name=g_matter]', 'δοκιμής αριθμού')
    app.page.fill('[name=decree_no]', '520')
    app.page.click('button:has-text("Έκδοση Διατάγματος")')
    app.page.wait_for_selector('.toast.error')
    assert 'Υπάρχει ήδη Διάταγμα 520/' in app.text('.toast.error')
    app.page.fill('[name=decree_no]', '600')
    app.page.wait_for_function("() => document.querySelector('#dprev').innerText.includes('600/')")
    app.page.click('button:has-text("Έκδοση Διατάγματος")')
    app.page.wait_for_url('**/#/decrees/2')
    assert '600/' in app.text('.paper')
    app.go('/decrees/2/edit')
    assert app.page.locator('a.btn.protogreen').count() == 1 and app.page.input_value('[name=decree_no]') == '600'
    app.page.fill('[name=decree_no]', '610')
    app.page.fill('[name=decree_date]', '2026-10-21')  # επεξεργάσιμη ημερομηνία
    app.page.wait_for_function("() => document.querySelector('#dprev').innerText.includes('21ην Οκτωβρίου 2026')")
    app.page.click('button:visible:has-text("Αποθήκευση Διατάγματος")')
    app.page.wait_for_url('**/#/decrees/2')
    st = app.page.evaluate("async () => { const d = (await import('./core/store.js')).db.get('decree_documents', 2); return [d.decree_no, d.decree_date, d.body]; }")
    assert st[0] == 610 and st[1] == '2026-10-21' and '21ην Οκτωβρίου 2026' in st[2], st
    assert '610/2026, ημερ. 21/10/2026' in app.text('.paper')
    app.go('/decrees/new')
    assert app.page.input_value('[name=decree_no]') == '611'  # το επόμενο έπεται του μεγαλύτερου


def test_decree_updates_epeteirida_and_registry_title_with_confirmation(app):
    # Διάταγμα → Επετηρίδα → Μητρώο: ερώτηση με τις αλλαγές, εφαρμογή, υπενθύμιση στο Διάταγμα, αναίρεση στη διαγραφή
    app.connect_local()
    add_member(app)
    mid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((m) => m.surname === 'Παπαδόπουλος').id")
    app.page.evaluate(f"""async () => {{ const {{db}} = await import('./core/store.js');
      await db.save('x', (tx) => {{ tx.insert('epeteirida', {{ aa: 50, active: 0, title: 'Πρώην Μέγας Ξιφοφόρος', honorific: 'Σεβ. Αδ.', full_name: 'Παπαδόπουλος Γεώργιος', rank: 'Πρώην Μέγας Ξιφοφόρος', province: '', decree_no: 400, decree_year: 2020, tmd: 0, tmd_decree: '', current: '', member_id: {mid} }}); }}); }}""")
    msgs = []
    app.page.on('dialog', lambda d: msgs.append(d.message))
    app.go('/decrees/new')
    assert app.page.locator('#dOffice option', has_text='Επαρχιακός Μέγας Διδάσκαλος').count() == 0  # χωριστό πρότυπο
    app.page.select_option('#dTemplate', 'decree-provincial')
    assert app.page.locator('#dOffice option', has_text='Πρώην Επαρχιακός Μέγας Διδάσκαλος').count() == 1  # «ΠΡΩΗΝ» → ΑΠΟΝΕΜΕΙ
    app.page.select_option('#dAction', 'appoint')
    assert app.page.locator('#dOffice option', has_text='Επαρχιακός Μέγας Διδάσκαλος').count() == 1  # Καν. 63
    app.page.select_option('#dTemplate', 'decree-appoint')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.pick('.registry-search', 'Παπαδ')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/1')
    q = next(m for m in msgs if 'ΕΠΕΤΗΡΙΔΑ' in m)
    assert 'Παπαδόπουλος Γεώργιος' in q and 'Ανώτατο αξίωμα: Πρώην Μέγας Ξιφοφόρος → Μέγας Γραμματεύς' in q and 'Εν ενεργεία αξίωμα' in q, q
    ep = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida').find((r) => r.aa === 50)")
    assert ep['rank'] == 'Μέγας Γραμματεύς' and ep['decree_no'] in (513, '513') and ep['active'] == 1 and 'Μέγας Γραμματεύς — Διάταγμα 513/' in ep['current'], ep
    # υπενθύμιση στη σελίδα του Διατάγματος και στο Αρχείο
    assert '✓ Επετηρίδα & Μητρώο ενημερώθηκαν από αυτό το Διάταγμα' in app.text('.sync-card')
    app.go('/decrees')
    assert '✓ Επετηρίδα' in app.text('main')
    # ο Τίτλος του μέλους στο Μητρώο ακολουθεί την Επετηρίδα (αυτόματα)
    app.page.wait_for_function(f"async () => {{ const m = (await import('./core/store.js')).db.get('member_registry', {mid}); return m.title && m.title !== 'Σεβ. Αδ.'; }}", polling=300)
    # διαγραφή: αναίρεση των αλλαγών στην Επετηρίδα
    app.page.locator('tr', has_text='513/').locator('button:has-text("🗑 Διαγραφή")').click()
    app.page.wait_for_function("() => !document.querySelector('main').innerText.includes('513/')")
    assert any('Να αλλάξουν και η ΕΠΕΤΗΡΙΔΑ και το ΜΗΤΡΩΟ ΜΕΛΟΥΣ' in m and 'Ανώτατο αξίωμα: Μέγας Γραμματεύς → Πρώην Μέγας Ξιφοφόρος' in m for m in msgs), msgs
    ep = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida').find((r) => r.aa === 50)")
    assert ep['rank'] == 'Πρώην Μέγας Ξιφοφόρος' and str(ep['decree_no']) == '400' and not ep['current'], ep
    # Τάξις ΜΔ: νέα γραμμή στην Επετηρίδα με ΤΜΔ, για μέλος χωρίς γραμμή
    add_member(app, surname='Τάξεως', first='Νικόλαος', email='t@example.com', mobile='6944000001')
    app.go('/decrees/new?action=service_award')
    app.pick('.registry-search', 'Τάξεως')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/*')
    ep = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida').find((r) => r.full_name === 'Τάξεως Νικόλαος')")
    assert ep and ep['tmd'] == 1 and ep['tmd_decree'].split('/')[0] in ('513', '514') and ep['member_id'], ep


def test_decree_delete_asks_whether_to_change_epeteirida_and_registry(app):
    # Διαγραφή εκδοθέντος Διατάγματος: χωριστή ερώτηση· «Άκυρο» κρατά Επετηρίδα και Μητρώο ως έχουν
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.pick('.registry-search', 'Παπαδ')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/1')
    ep = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida').find((r) => r.full_name === 'Παπαδόπουλος Γεώργιος')")
    assert ep and ep['rank'] == 'Μέγας Γραμματεύς', ep
    app.page.evaluate("() => { window._asked = []; window.confirm = (m) => { window._asked.push(m); return !m.includes('ΜΗΤΡΩΟ ΜΕΛΟΥΣ'); }; }")
    app.go('/decrees')
    app.page.locator('tr', has_text='513/').locator('button:has-text("🗑 Διαγραφή")').click()
    app.page.wait_for_function("() => !document.querySelector('main').innerText.includes('513/')")
    asked = app.page.evaluate('window._asked')
    assert len(asked) == 2 and 'ΕΠΕΤΗΡΙΔΑ' in asked[1] and 'Άκυρο = Επετηρίδα και Μητρώο μένουν ως έχουν' in asked[1], asked
    ep = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida').find((r) => r.full_name === 'Παπαδόπουλος Γεώργιος')")
    assert ep and ep['rank'] == 'Μέγας Γραμματεύς', ep
    app.page.wait_for_function("() => document.body.innerText.includes('ΔΕΝ άλλαξαν')", timeout=5000)


def test_master_mason_diploma_template_issue_and_design(app):
    # Δίπλωμα Διδασκάλου Τέκτονος (A3): πρότυπο στα «Πρότυπα», έκδοση από το Μητρώο με τα στοιχεία του μέλους, σχεδίαση θέσεων
    app.connect_local()
    add_member(app)
    mid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.surname === 'Παπαδόπουλος');
      await db.save('x', (tx) => tx.update('member_registry', m.id, { diploma_no: 24680, date_ea: '2021-03-15', date_mm: '2022-06-20', mm_lodge_name: 'Αρμονία', mm_lodge_number: '12' })); return m.id; }""")
    app.go('/templates')
    assert 'ΔΙΠΛΩΜΑ ΔΙΔΑΣΚΑΛΟΥ ΤΕΚΤΟΝΟΣ' in app.text('main') and app.page.locator('a:has-text("🎨 Σχεδίαση Διπλώματος")').count() == 1
    app.go(f'/members/{mid}')
    app.page.click('a:has-text("🎓 Δίπλωμα Διδασκάλου")')
    app.page.wait_for_selector('.dip-sheet')
    t = app.text('.dip-sheet')
    for s in ['Γεώργιος Παπαδόπουλος', 'GEORGIOS PAPADOPOULOS', 'τήν 15ην ἡμέραν τοῦ μηνός Μαρτίου 2021 Ε.Κ. 6021 Ε.Φ.', 'Στοάν Αρμονία ὑπ’ ἀριθ. 12',
              'on the 15th of March 2021 AD 6021 AL in ARMONIA Lodge No. 12', '24680', '20/6/2022', 'Ο Μέγας Διδάσκαλος']:
        assert s in t, s
    app.page.fill('[name=name]', 'Γιώργος Παπαδόπουλος')
    assert 'GIORGOS PAPADOPOULOS' in app.text('.dip-sheet') and app.page.input_value('[name=name_en]') == 'GIORGOS PAPADOPOULOS'
    app.page.screenshot(path='/tmp/claude-0/dip/issue.png', full_page=True)
    # σχεδίαση: μετακίνηση του αριθμού Διπλώματος και αποθήκευση στο πρότυπο
    tid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('letter_templates').find((t) => t.kind === 'diploma').id")
    app.go(f'/templates/{tid}/diploma')
    app.page.select_option('#dipSel', 'dno')
    app.page.fill('[data-f=x]', '90')
    app.page.click('button:has-text("Αποθήκευση σχεδίασης")')
    app.page.wait_for_url('**/#/templates')
    lay = app.page.evaluate(f"async () => {{ const L = (await import('./core/store.js')).db.get('letter_templates', {tid}).layout; return typeof L === 'string' ? JSON.parse(L) : L; }}")
    assert lay['boxes'] == {'dno': {'x': 90}}, lay
    app.go(f'/members/diploma?id={mid}')
    assert 'left:90mm' in app.page.get_attribute('[data-box=dno]', 'style')


def test_decree_template_follows_action_and_office(app):
    # Τρία πρότυπα προσώπων: Μεγάλοι Αξιωματικοί · Επαρχιακός/Περιφερειακός Μ.Δ. και Πρώην · Τάξις Μ.Δ. — το πρότυπο ακολουθεί πράξη και αξίωμα
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    app.page.select_option('#dAction', 'award')
    assert app.page.input_value('#dTemplate') == 'decree-provincial'
    app.page.select_option('#dAction', 'service_award')
    assert app.page.input_value('#dTemplate') == 'decree-service'
    app.page.select_option('#dTemplate', 'decree-provincial')
    assert app.page.input_value('#dAction') == 'award'  # «ΠΡΩΗΝ» → ΑΠΟΝΕΜΕΙ· ο διορισμός Επαρχιακού / Περιφερειακού από την Πράξη
    app.page.select_option('#dAction', 'appoint')
    assert app.page.input_value('#dTemplate') == 'decree-provincial'
    opts = app.page.eval_on_selector_all('#dOffice option', 'os => os.map((o) => o.value).filter(Boolean)')
    assert opts == ['Επαρχιακός Μέγας Διδάσκαλος', 'Περιφερειακός Μέγας Διδάσκαλος'], opts
    app.page.select_option('#dOffice', 'Περιφερειακός Μέγας Διδάσκαλος')
    app.pick('.registry-search', 'Παπαδ')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/1')
    d = app.page.evaluate("async () => (await import('./core/store.js')).db.get('decree_documents', 1)")
    assert d['template_key'] == 'decree-provincial' and 'ΠΕΡΙΦΕΡΕΙΑΚΟΝ ΜΕΓΑΝ ΔΙΔΑΣΚΑΛΟΝ' in d['body'], d
    assert 'ΔΙΑΤΑΓΜΑ ΠΡΩΗΝ' in app.text('main')
    app.go('/decrees/new')
    assert 'ΓΕΝΙΚΟ ΔΙΑΤΑΓΜΑ' in app.page.locator('#dTemplate option').all_text_contents()
    app.go('/decrees/new?kind=decree-provincial')
    assert app.page.input_value('#dAction') == 'award' and app.page.input_value('#dTemplate') == 'decree-provincial'
    # οι σελίδες: ΠΡΩΗΝ από το Γενικό, ΤΑΞΗ ΜΔ αντίγραφο του ΕΝ ΕΝΕΡΓΕΙΑ (ξεχωριστό πρότυπο)
    ks = app.page.evaluate("async () => (await import('./core/store.js')).db.all('letter_templates').filter((t) => t.kind === 'decree').map((t) => t.key)")
    assert sorted(ks) == ['decree-appoint', 'decree-general', 'decree-lodge-affiliation', 'decree-provincial', 'decree-service'], ks


def test_taxis_md_decree_shows_jewel_automatically(app):
    # Τάξη ΜΔ: το κόσμημα της Τάξεως μπαίνει αυτόματα δίπλα στη γραμμή «την Τάξιν του Μεγάλου Διδασκάλου»
    app.connect_local()
    add_member(app)
    app.go('/decrees/new?kind=decree-service')
    app.pick('.registry-search', 'Παπαδ')
    app.page.wait_for_selector('#dprev img.dec-jewel[src="img/jewels/taxis-md-metallio.png"]')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/*')
    app.page.wait_for_selector('.paper img.dec-jewel')
    assert app.page.evaluate("() => document.querySelector('.paper img.dec-jewel').naturalWidth > 0")
    assert app.page.evaluate("() => document.querySelector('.paper img.dec-jewel').style.width") == '150px'  # προεπιλεγμένο μέγεθος κοσμήματος
    assert app.page.evaluate("() => !!document.querySelector('.paper .evarest img[src=\"img/evarestoumetha.png\"]')")
    t = app.text('.paper')
    assert 'στον Αδελφόν:' in t and 'κάτωθι' not in t and 'ΕΥΑΡΕΣΤΟΥΜΕΘΑ ΝΑ ΑΠΟΝΕΙΜΩΜΕΝ' not in t, t
    # όχι σε Διάταγμα ΕΝ ΕΝΕΡΓΕΙΑ
    app.go('/decrees/new')
    assert app.page.locator('#dprev img.dec-jewel').count() == 0


def test_sgy_council_registry_letter_and_whatsapp(app):
    # ΣΓΥ: εκ του αξιώματος αυτόματα (Καν. 216, από Διάταγμα), ταυτοποίηση λίστας στο Μητρώο, Επιστολή ΣΓΥ με Bcc όλα τα μέλη, WhatsApp
    app.connect_local()
    add_member(app)
    add_member(app, surname='Ιωάννου', first='Νικόλαος', email='n.ioannou@example.com', mobile='6977000111')
    add_member(app, surname='Εκτός', first='Πέτρος', email='p@example.com', mobile='6977000222')
    app.go('/decrees/new')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.pick('.registry-search', 'Παπαδ')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/1')
    app.go('/members/sgy')
    t = app.text('main')
    assert 'Μητρώο Μελών ΣΓΥ' in t and 'Γεώργιος Παπαδόπουλος' in t and 'Μέγας Γραμματεύς' in t and 'Κανών 216 — εκ του αξιώματος' in t, t
    assert 'Ιωάννου' not in app.text('.print-area')
    # ταυτοποίηση λίστας (email / κινητό / όνομα) και προσθήκη
    app.page.click('summary:has-text("Ταυτοποίηση λίστας")')
    app.page.fill('#sgyList', 'Νίκος <n.ioannou@example.com>\nΆγνωστος Κάποιος <x@nowhere.gr>')
    app.page.click('button:has-text("🔎 Ταυτοποίηση")')
    assert 'Νικόλαος Ιωάννου' in app.text('#sgyMatch') and 'Δεν βρέθηκε στο Μητρώο' in app.text('#sgyMatch')
    app.page.click('#sgyAddAll')
    app.page.wait_for_function("() => document.querySelector('.print-area').innerText.includes('Ιωάννου')")
    assert 'Κανόνες 218–219 — εκλεγόμενο' in app.text('.print-area') and 'Εκτός' not in app.text('.print-area')
    assert app.page.locator('.print-area a.sgy-wa[href="https://wa.me/306977000111"]').count() == 1
    # ίδιος πίνακας στην ενότητα ΣΓΥ
    app.go('/sgy')
    assert 'Ιωάννου' in app.text('.print-area') and 'Παπαδόπουλος' in app.text('.print-area')
    # Νέα Επιστολή προς ΣΓΥ → κατηγορία ΣΓΥ, Bcc όλα τα μέλη
    app.page.click('main a.btn:has-text("✉ Νέα Επιστολή προς ΣΓΥ")')
    app.page.wait_for_selector('[name=category]', state='attached')
    assert app.page.input_value('[name=category]') == 'ΣΓΥ'
    mod = app.page.evaluate("async () => { const s = await import('./modules/sgy.js'); return s.sgyEmails(); }")
    assert sorted(mod) == ['g@example.com', 'n.ioannou@example.com'], mod


def test_sgy_match_comma_separated_recipients_with_latin_names(app):
    # Λίστα παραληπτών email (με κόμματα, λατινικά ονόματα): βέβαιη ταύτιση από email, πιθανή από επώνυμο (όνομα ή email)
    app.connect_local()
    add_member(app)
    add_member(app, surname='Ζαχαρίου', first='Βασίλειος', email='vz.home@example.com', mobile='6977000333')
    add_member(app, surname='Μπαλτάς', first='Αντώνιος', email='', mobile='6977000444')
    app.go('/sgy')
    app.page.click('summary:has-text("Ταυτοποίηση λίστας")')
    app.page.fill('#sgyList', ': g@example.com, Vasilis Zachariou <vz.work@example.org>, a.baltas77@example.net, nobody@example.net')
    app.page.click('button:has-text("🔎 Ταυτοποίηση")')
    t = app.text('#sgyMatch')
    assert '4 γραμμές' in t and '1 βέβαιες' in t and '2 πιθανές' in t and '1 δεν βρέθηκαν' in t, t
    assert 'Βασίλειος Ζαχαρίου' in t and 'Αντώνιος Μπαλτάς' in t, t
    assert app.page.locator('#sgyMatch [data-mi]:checked').count() == 1  # οι πιθανές δεν επιλέγονται μόνες τους


def test_home_tiles_are_compact_dropdown_buttons(app):
    # Αρχική: κάθε κατηγορία είναι συμπαγές κουμπί (τίτλος + αριθμός)· οι λεπτομέρειες/ενέργειες ανοίγουν από κάτω, ένα κάθε φορά
    app.page.route('**/SGY-report-NGLG-/latest.json*', lambda r: r.abort())
    app.connect_local()
    app.page.set_viewport_size({'width': 1440, 'height': 900})
    app.go('/')
    chips = app.page.locator('.dash > details.dchip')
    assert chips.count() >= 10 and app.page.locator('.dash > details.dchip[open]').count() == 0
    h = app.page.evaluate("() => Math.max(...[...document.querySelectorAll('.dash > details.dchip')].map((d) => d.getBoundingClientRect().height))")
    assert h <= 50, h  # μία γραμμή ανά κουμπί
    v = app.page.locator('.dash > details.dchip', has_text='Επισκέψεις')
    v.locator('summary').click()
    assert v.get_attribute('open') is not None and v.locator('.dchip-body a.dchip-open').is_visible()
    app.page.locator('.dash > details.dchip', has_text='Ταμείο').locator('summary').click()
    expect(app.page.locator('.dash > details.dchip[open]')).to_have_count(1)  # ένα ανοιχτό κάθε φορά (το toggle είναι ασύγχρονο)
    app.page.mouse.click(1300, 800)
    expect(app.page.locator('.dash > details.dchip[open]')).to_have_count(0)  # κλείνει με κλικ έξω


def test_home_sgy_tile_numbered_and_sgy_templates(app):
    # Αρχική: πλακίδιο ΣΓΥ (αριθμημένα, πυκνά)· πρότυπα ΣΓΥ στα Πρότυπα και στη σελίδα ΣΓΥ· επιστολή από πρότυπο ΣΓΥ με Αρ. Πρωτ.
    app.connect_local()
    app.go('/')
    tile = app.page.locator('.dash .dtile', has_text='ΣΓΥ').first
    assert tile.count() == 1 and tile.locator('a:has-text("+ Επιστολή ΣΓΥ")').count() == 1
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('.dash .dtile:not(.topsecret) h3'), '::before').content") == 'counter(dt)'  # αρίθμηση
    app.page.set_viewport_size({'width': 390, 'height': 844})
    cols = app.page.evaluate("() => getComputedStyle(document.querySelector('[data-topic=sgy] .dash')).gridTemplateColumns.split(' ').length")
    assert cols == 2, cols
    app.page.set_viewport_size({'width': 1280, 'height': 900})
    app.go('/templates?category=ΣΓΥ')
    t = app.text('main')
    assert 'ΣΓΥ — Πρόσκληση σε Συνεδρίαση' in t and 'ΣΓΥ — Ενημέρωση Μελών' in t and 'Ελεύθερη επιστολή' not in t, t
    app.go('/sgy')
    app.page.click('a.btn:has-text("Πρόσκληση σε Συνεδρίαση")')
    app.page.wait_for_selector('[name=subject]')
    assert app.page.input_value('[name=category]') == 'ΣΓΥ' and 'Συμβουλίου Γενικών Υποθέσεων' in app.page.input_value('[name=subject]')
    assert app.page.input_value('[name=recipient_name]') == 'Προς τα Μέλη του Συμβουλίου Γενικών Υποθέσεων'


def test_sgy_update_from_excel(app, tmp_path):
    # Excel μελών ΣΓΥ (Name / Family Name / Given Name / E-mail 1 - Value): ταύτιση, email όπου λείπει, νέο μέλος στο Μητρώο, πλήρης κατάλογος
    import openpyxl
    app.connect_local()
    add_member(app)
    add_member(app, surname='Ζαχαρίου', first='Βασίλειος', email='', mobile='6977000333')
    add_member(app, surname='Παλαιός', first='Πέτρος', email='old@example.com', mobile='6977000555')
    app.page.evaluate("""async () => { const s = await import('./modules/sgy.js'); const {db} = await import('./core/store.js');
      await s.addSgy([{ member_id: db.all('member_registry').find((m) => m.surname === 'Παλαιός').id, role: 'Μέλος', basis: '218' }]); }""")
    wb = openpyxl.Workbook(); ws = wb.active
    ws.append(['νο', 'Name', 'Family Name', 'Given Name', 'E-mail 1 - Value'])
    ws.append([1, 'Γεώργιος Παπαδόπουλος', 'Παπαδόπουλος', 'Γεώργιος', 'g@example.com'])
    ws.append([2, 'Βασίλειος Ζαχαρίου', 'Ζαχαρίου', 'Βασίλειος', 'vz@example.org'])
    ws.append([3, 'Νέος Αδελφός', 'Αδελφός', 'Νέος', 'neos@example.net'])
    f = tmp_path / 'sgy.xlsx'; wb.save(f)
    app.go('/sgy')
    app.page.click('summary:has-text("Ταυτοποίηση λίστας")')
    app.page.set_input_files('#sgyXlsx', str(f))
    app.page.wait_for_selector('#sgyMatch table')
    t = app.text('#sgyMatch')
    assert '3 γραμμές' in t and '2 βέβαιες' in t and '1 δεν βρέθηκαν' in t and '+ vz@example.org' in t, t
    app.page.click('#sgyAllNew')
    app.page.check('#sgyReplace')
    app.page.click('#sgyAddAll')
    app.page.wait_for_function("() => document.querySelector('.print-area').innerText.includes('Νέος Αδελφός')")
    pa = app.text('.print-area')
    assert 'Γεώργιος Παπαδόπουλος' in pa and 'Βασίλειος Ζαχαρίου' in pa and 'Παλαιός' not in pa, pa
    em = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((m) => m.surname === 'Ζαχαρίου').email")
    assert em == 'vz@example.org'


SGY_ROSTER_TEXT = """Μέλη εξ Αξιώματος
Μέγας Διδάσκαλος
Σεβτ. Αδ. Γεώργιος Παπαδόπουλος


Πρώην Μέγας Διδάσκαλος
Πέτρος Άγνωστος


Μέγας Καγκελάριος



Μέγας Γραμματέας Εκπ/σεως
Νικόλαος Ιωάννου
Ενώ τα αλλα μελη εχουν
Διορισμένα Μέλη υπό του ΜΔ 2026 - 2027
Νικόλαος Ιωάννου

Και κατηγορία Αιρετά Μέλη Θητείας 2024 - 2027
Βασίλειος Ζαχαρίου (Αθηνών)
 Κενη θεση να συμπληρωθεί για Επαρχια    (Πειραιώς & Ν.Α.Α.)
"""


def _docx(path):
    import zipfile
    P = lambda t: f'<w:p><w:r><w:t>{t}</w:t></w:r></w:p>'
    C = lambda t: f'<w:tc>{P(t)}</w:tc>'
    T = lambda rows: '<w:tbl>' + ''.join('<w:tr>' + ''.join(C(c) for c in r) + '</w:tr>' for r in rows) + '</w:tbl>'
    body = (P('ΣΥΜΒΟΥΛΙΟΝ ΓΕΝΙΚΩΝ ΥΠΟΘΕΣΕΩΝ') + P('Τεκτονική Περίοδος 2026-2027') + P('Τακτική Συνεδρίασις της') + P('2ας Νοεμβρίου 2026') + P('ΠΑΡΟΥΣΙΟΛΟΓΙΟ')
            + P('Μέλη εξ Αξιώματος') + T([['Μέγας Διδάσκαλος', 'Σεβτ. Αδ. Γεώργιος Παπαδόπουλος', ''], ['Μέγας Καγκελάριος', '', ''], ['Μέγας Γραμματεύς', 'Νικόλαος Ιωάννου', '']])
            + P('Αιρετά Μέλη Θητείας 2025 - 2028') + T([['Βασίλειος Ζαχαρίου (Αθηνών)', ''], ['      (Αθηνών)', '']]))
    doc = f'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>'
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        z.writestr('word/document.xml', doc)


def test_sgy_attendance_builder_roster_text_and_docx(app, tmp_path):
    # Παρουσιολόγιο ΣΓΥ: κατάλογος θέσεων από κείμενο και από Word, builder, αποθήκευση· ο πίνακας ΣΓΥ ακολουθεί τον κατάλογο
    app.connect_local()
    add_member(app)
    add_member(app, surname='Ιωάννου', first='Νικόλαος', email='n.i@example.com', mobile='6977000111')
    add_member(app, surname='Ζαχαρίου', first='Βασίλειος', email='vz@example.com', mobile='6977000333')
    app.go('/sgy/attendance')
    app.page.click('summary:has-text("Εισαγωγή καταλόγου")')
    app.page.fill('#attText', SGY_ROSTER_TEXT)
    app.page.click('button:has-text("↧ Από το κείμενο")')
    pv = app.text('#attPrev')
    for s in ['ΠΑΡΟΥΣΙΟΛΟΓΙΟ', 'Μέλη εξ Αξιώματος', 'Μέγας Καγκελάριος', 'Διορισμένα Μέλη υπό του ΜΔ 2026 - 2027', 'Αιρετά Μέλη Θητείας 2024 - 2027', 'Βασίλειος Ζαχαρίου (Αθηνών)', '(Πειραιώς & Ν.Α.Α.)']:
        assert s in pv, s
    assert 'Ενώ τα αλλα' not in pv and 'Κενη' not in pv
    assert app.page.locator('#attPrev td.att-vac').count() == 2 and app.page.locator('#attPrev td.att-miss:has-text("Λείπει Διορισμός")').count() == 2
    assert app.page.locator('#attPrev td.att-vac', has_text='(Πειραιώς & Ν.Α.Α.)').count() == 1
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('#attPrev td.att-vac')).backgroundColor") == 'rgb(248, 215, 215)'
    assert app.page.locator('#attRows .att-row').count() == 7, app.page.locator('#attRows .att-row').count()
    # builder: αλλαγή ημερομηνίας και ιδιότητας
    app.page.fill('[data-s=date]', '2026-11-02')
    assert '2ας Νοεμβρίου 2026' in app.text('#attPrev')
    app.page.locator('#attRows .att-row').nth(2).locator('[data-f=role]').fill('Μέγας Καγκελάριος (κενή)')
    assert 'Μέγας Καγκελάριος (κενή)' in app.text('#attPrev')
    app.page.click('button:has-text("💾 Αποθήκευση")')  # «Πέτρος Άγνωστος» δεν είναι στο Μητρώο → επιβεβαίωση (αυτόματα ΟΚ)
    app.page.wait_for_selector('text=Το Παρουσιολόγιο και ο κατάλογος του ΣΓΥ αποθηκεύτηκαν')
    assert app.page.evaluate("async () => (await import('./core/store.js')).db.all('sgy_roster').length") == 7
    app.go('/sgy')
    t = app.text('.print-area')
    assert t.index('Παπαδόπουλος') < t.index('Ιωάννου') < t.index('Ζαχαρίου') and 'Μέγας Διδάσκαλος' in t and 'Αθηνών' in t, t
    assert 'Μέγας Γραμματέας Εκπ/σεως · Διορισμένο Μέλος' in t
    # Word του Παρουσιολογίου
    f = tmp_path / 'p.docx'; _docx(f)
    app.go('/sgy/attendance')
    app.page.click('summary:has-text("Εισαγωγή καταλόγου")')
    app.page.set_input_files('#attDocx', str(f))
    app.page.wait_for_function("() => document.querySelector('#attPrev').innerText.includes('Αιρετά Μέλη Θητείας 2025 - 2028')")
    pv = app.text('#attPrev')
    assert 'Τεκτονική Περίοδος 2026-2027' in pv and '2ας Νοεμβρίου 2026' in pv and 'Μέγας Γραμματεύς' in pv and 'Μέγας Καγκελάριος' in pv, pv
    assert app.page.locator('#attRows .att-row').count() == 5


def test_members_status_filter_and_deregistered_pdf_list(app):
    # Μητρώο: δυναμικό φίλτρο κατάστασης (⛔ Διαγραμμένοι) και Λίστα Διαγραμμένων για εκτύπωση / PDF
    app.connect_local()
    add_member(app)
    add_member(app, surname='Διαγραμμένος', first='Πέτρος', email='x@example.com', mobile='6977000999', lodges='ΠΑΡΘΕΝΩΝ | 3 | 5. ΔΙΑΓΡΑΦΕΝ')
    app.go('/members')
    app.page.click('.mstatus a:has-text("Διαγραμμένοι")')
    app.page.wait_for_function("() => !document.querySelector('.memtable').innerText.includes('Παπαδόπουλος')")
    t = app.text('.memtable')
    assert 'Διαγραμμένος' in t and 'Παπαδόπουλος' not in t, t
    assert '⛔ Διαγραμμένοι 1' in app.text('.mstatus')
    app.page.click('a:has-text("Λίστα Διαγραμμένων (PDF)")')
    app.page.wait_for_selector('.paper')
    p = app.text('.paper')
    assert app.page.locator('.paper h3.dg-prov').count() >= 1  # ανά Επαρχιακή / Περιφερειακή Μεγάλη Στοά
    assert 'Κατάλογος Διαγραμμένων Μελών' in p and 'Διαγραμμένος' in p and 'ΠΑΡΘΕΝΩΝ 3 (5. ΔΙΑΓΡΑΦΕΝ)' in p and 'Παπαδόπουλος' not in p, p
    with app.page.expect_download() as dl:
        app.page.click('button:has-text("⬇ PDF")')
    assert dl.value.suggested_filename.endswith('.pdf')


def test_members_page_export_excel_pdf_and_reimport_add_or_replace(app, tmp_path):
    # Κάθε σελίδα του Μητρώου: ⬇ Excel (μόνο τα αποτελέσματα, μορφή επανεισαγωγής) και ⬇ PDF· επανεισαγωγή με Προσθήκη/Συμπλήρωση ή Αντικατάσταση στοιχείων
    import openpyxl
    app.connect_local()
    add_member(app)
    add_member(app, surname='Ανενεργός', first='Πέτρος', email='', mobile='6977000999')
    mid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.surname === 'Ανενεργός');
      await db.save('x', (tx) => tx.update('member_registry', m.id, { active: 0 })); return m.id; }""")
    app.go('/members?q=&field=surname&status=inactive')
    app.page.wait_for_function("() => !document.querySelector('.memtable').innerText.includes('Παπαδόπουλος')")
    with app.page.expect_download() as dl:
        app.page.click('.mexport [data-act=mxlsx]')
    f = tmp_path / 'out.xlsx'; dl.value.save_as(f)
    wb = openpyxl.load_workbook(f)
    ws = wb['ΜΗΤΡΩΟ ΜΕΛΩΝ']; rows = list(ws.iter_rows(values_only=True))
    assert len(rows) == 2 and rows[1][4] == 'Ανενεργός', rows
    assert 'ΟΔΗΓΙΕΣ' in wb.sheetnames and len(list(wb['ΣΤΟΕΣ ΜΕΛΩΝ'].iter_rows())) == 2
    with app.page.expect_download() as dl2:
        app.page.click('.mexport [data-act=mpdf]')
    assert dl2.value.suggested_filename.endswith('.pdf')
    # διόρθωση στο Excel: συμπλήρωση email και αλλαγή κινητού
    h = list(rows[0]); ws.cell(row=2, column=h.index('Κύριο Email') + 1, value='petros@example.com'); ws.cell(row=2, column=h.index('Κύριο Κινητό') + 1, value='6900000000')
    wb.save(f)
    app.go('/members/import')
    app.page.set_input_files('#imp [name=file]', str(f))
    app.page.check('#imp [name=mode][value=add]')
    with app.page.expect_download():
        app.page.click('#imp button')
    app.page.wait_for_selector('text=Προσθήκη / συμπλήρωση ολοκληρώθηκε')
    m = app.page.evaluate(f"async () => (await import('./core/store.js')).db.get('member_registry', {mid})")
    assert m['email'] == 'petros@example.com' and m['mobile'] == '6977000999', m  # συμπληρώθηκε το κενό, δεν άλλαξε το υπάρχον
    n = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').length")
    app.go('/members/import')
    app.page.set_input_files('#imp [name=file]', str(f))
    app.page.check('#imp [name=mode][value=merge]')
    with app.page.expect_download():
        app.page.click('#imp button')
    app.page.wait_for_selector('text=Αντικατάσταση στοιχείων ολοκληρώθηκε')
    m = app.page.evaluate(f"async () => (await import('./core/store.js')).db.get('member_registry', {mid})")
    assert m['mobile'] == '6900000000', m
    assert app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').length") == n  # τα άλλα μέλη μένουν


def test_visit_kind_field_default_and_inline_change(app):
    # Κάθε επίσκεψη: ΕΙΔΟΣ ΕΡΓΑΣΙΑΣ (ΕΓΚΑΤΑΣΤΑΣΗ ΣΕΒ · ΑΡΧΑΙΡΕΣΙΕΣ · ΟΜΙΛΙΑ · ΑΛΛΟ), προεπιλογή ΕΓΚΑΤΑΣΤΑΣΗ ΣΕΒ, αλλαγή από τη γραμμή
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []); tx.insert('visits', { visit_date: '2099-11-02', lodge: 'ΑΚΡΟΠΟΛΙΣ', lodge_number: '104', location: '', province: '', rep_id: null, notes: '' }); }); }""")
    app.go('/visits')
    sel = app.page.locator('.vkindsel').first
    assert sel.input_value() == 'ΕΓΚΑΤΑΣΤΑΣΗ ΣΕΒ'
    assert app.page.eval_on_selector('.vkindsel', 'e => [...e.options].map((o) => o.value)') == ['ΕΓΚΑΤΑΣΤΑΣΗ ΣΕΒ', 'ΑΡΧΑΙΡΕΣΙΕΣ', 'ΟΜΙΛΙΑ', 'ΑΛΛΟ']
    sel.select_option('ΑΡΧΑΙΡΕΣΙΕΣ')
    app.page.wait_for_selector('text=ΑΚΡΟΠΟΛΙΣ: ΑΡΧΑΙΡΕΣΙΕΣ')  # αποθηκεύτηκε
    ms = app.page.evaluate("async () => (await import('./modules/visits.js')).publicMeetings('2099-10-30')")
    assert ms and ms[0].get('kind') == 'ΑΡΧΑΙΡΕΣΙΕΣ', (ms, app.page.evaluate("async () => (await import('./core/store.js')).db.all('visits')"))
    vid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('visits')[0].id")
    app.go(f'/visits/edit/{vid}')
    assert app.page.input_value('.vkindform') == 'ΑΡΧΑΙΡΕΣΙΕΣ'


def test_declarations_unified_from_app_visits(browser, base_url):
    # Οι Εργασίες της σελίδας Δηλώσεων = οι Επισκέψεις της εφαρμογής (meetings.json), με ΕΙΔΟΣ ΕΡΓΑΣΙΑΣ·
    # ο καταχωρημένος εκπρόσωπος έρχεται από το programme.json — όχι από ξεχωριστή λίστα
    page = browser.new_page()
    page.route('**/declarations/meetings.json*', lambda r: r.fulfill(json={'meetings': [
        {'id': 'l7_20991102', 'date': 'Δευτέρα 02/11/2099', 'name': 'ΔΟΚΙΜΗ', 'no': '7', 'prov': 'Αττικής', 'kind': 'ΑΡΧΑΙΡΕΣΙΕΣ'},
        {'id': 'l8_20991103', 'date': 'Τρίτη 03/11/2099', 'name': 'ΔΕΥΤΕΡΗ', 'no': '8', 'prov': 'Αττικής', 'kind': 'ΕΓΚΑΤΑΣΤΑΣΗ ΣΕΒ'},
        {'id': 'l9_20991104', 'date': 'Τετάρτη 04/11/2099', 'name': 'ΕΝΩΣΙΣ', 'no': '9', 'prov': 'Ιονίων', 'kind': 'ΕΓΚΑΤΑΣΤΑΣΗ ΣΕΒ'}]}))
    page.route('**/programme/programme.json*', lambda r: r.fulfill(json={'rows': [
        {'id': 'l7_20991102', 'date': '2099-11-02', 'no': '7', 'rep': 'Δοκιμαστής Εκπρόσωπος (Μέγας Αξιωματικός)'},
        {'id': 'l9_20991104', 'date': '2099-11-04', 'no': '9', 'rep': 'Ο Μέγας Διδάσκαλος', 'gm': 1}]}))
    page.route('https://script.google.com/**', lambda r: r.fulfill(json={'ok': True, 'decisions': {}}))
    page.goto(base_url + 'declarations/#form')
    page.wait_for_selector('#assigned-note:not([hidden])')
    cards = page.locator('.meeting-card:not([hidden])')
    # η ΕΝΩΣΙΣ (με τον ΜΔ αυτοπροσώπως) και η ΔΟΚΙΜΗ (ήδη καταχωρημένος εκπρόσωπος στο Πρόγραμμα) δεν εμφανίζονται για δήλωση
    assert cards.count() == 1 and 'ΔΕΥΤΕΡΗ' in cards.nth(0).inner_text() and 'ΕΓΚΑΤΑΣΤΑΣΗ ΣΕΒ' in cards.nth(0).inner_text()
    assert 'αυτοπροσώπως ο Μέγας Διδάσκαλος' in page.inner_text('#gm-self-note') and 'ήδη ορισμένο εκπρόσωπο' in page.inner_text('#assigned-note')
    # το ΕΙΔΟΣ ΕΡΓΑΣΙΑΣ και ο εκπρόσωπος έρχονται από τα αρχεία της εφαρμογής
    dok = page.locator('.meeting-card', has_text='ΔΟΚΙΜΗ')
    assert 'ΑΡΧΑΙΡΕΣΙΕΣ' in dok.inner_text()
    page.close()


def test_project_report_asks_language_and_lodges_column(app):
    # «Αναφορά (PDF)»: ερώτηση για Αγγλικά (κείμενα + ονόματα με λατινικούς) και για τη στήλη «Στοές»
    app.connect_local()
    add_member(app, surname='Παπαδόπουλος', first='Γεώργιος')
    app.go('/projects/new').fill(title='Ίδρυση Σ.Σ. «Δοκιμή»')
    app.click('Δημιουργία')
    app.page.wait_for_url('**/#/projects/1')
    app.pick('#mPick', 'Παπαδ')
    app.page.wait_for_selector('[data-act=rmMember]')
    app.page.fill('#logf [name=text]', 'Συνάντηση ιδρυτικών μελών')
    app.page.fill('#logf [name=text_en]', 'Meeting of the founding members')
    app.page.locator('#logf button').click()
    app.page.wait_for_selector('text=Συνάντηση ιδρυτικών μελών')
    app.page.fill('#logf [name=text]', 'Δεύτερη καταχώριση')
    app.page.locator('#logf button').click()
    app.page.wait_for_selector('text=Δεύτερη καταχώριση')
    # English σε υπάρχουσα καταχώριση, από τον πίνακα
    ta = app.page.locator('.logen').first
    ta.fill('Second entry'); ta.dispatch_event('change')
    app.page.wait_for_selector('text=Αποθηκεύτηκε το English')
    app.page.evaluate('window.print = () => {}')
    app.click('⬇ Αναφορά (PDF)')
    dlg = app.page.locator('dialog.rptask')
    dlg.locator('input[value=en]').check()
    dlg.locator('input[value=hide]').check()
    dlg.locator('button[value=ok]').click()
    app.page.wait_for_function("document.querySelector('#pa').innerText.includes('Members')")
    pa = app.page.inner_text('#pa')
    assert 'National Grand Lodge of Greece' in pa and 'Papadopoulos Georgios' in pa and 'Full name' in pa
    assert 'Files & links (0)' in pa and 'No files or links.' in pa and 'Information & work log (2)' in pa and 'Meeting of the founding members' in pa and 'Second entry' in pa and 'Συνάντηση' not in pa
    assert 'Idrysi S.S. «Dokimi»' in pa and 'Παπαδόπουλος' not in pa and 'Lodges\tMobile' not in pa and 'Μέλη' not in pa
    # Ελληνικά, με τη στήλη Στοές
    app.click('⬇ Αναφορά (PDF)')
    app.page.locator('dialog.rptask button[value=ok]').click()
    app.page.wait_for_function("document.querySelector('#pa').innerText.includes('Μέλη')")
    pa = app.page.inner_text('#pa')
    assert 'Αρχεία & σύνδεσμοι (0)' in pa and 'Πληροφορίες & ημερολόγιο εργασιών (2)' in pa and 'Συνάντηση ιδρυτικών μελών' in pa and 'Second entry' not in pa
    assert 'Παπαδόπουλος Γεώργιος' in pa and 'Στοές' in pa and 'ΠΑΡΘΕΝΩΝ' in pa
    # Άκυρο: καμία αναφορά
    app.page.evaluate("document.querySelector('#pa').innerHTML = ''")
    app.click('⬇ Αναφορά (PDF)')
    app.page.locator('dialog.rptask button[value=cancel]').click()
    app.page.wait_for_selector('dialog.rptask', state='detached')
    assert app.page.inner_text('#pa') == ''


def test_namedays_bulk_send_selected(app):
    # Ευχές: επιλογή εορταζόντων και αυτόματη αποστολή σε όλους με μία επιβεβαίωση (ένα προσωπικό email ο καθένας)
    app.connect_local()
    add_member(app, surname='Πρώτος', first='Νικόλαος', email='a@example.com')
    add_member(app, surname='Δεύτερος', first='Νικόλαος', email='b@example.com', mobile='6944000002')
    y = date.today().year
    app.go(f'/namedays?frm={y}-01-01&to={y}-12-31')
    for c in app.page.locator('input[name=k]').all():
        c.check()
    app.click('✉ Ευχές στους επιλεγμένους')
    app.page.wait_for_selector('#gBody')
    assert app.page.inner_text('#gN') == '2'
    sent = []

    def gmail(route, request):
        if request.url.endswith('/profile'):
            return route.fulfill(json={'emailAddress': 'info@nglgreece.gr'})
        sent.append(json.loads(request.post_data or '{}'))
        return route.fulfill(json={'id': f'm-{len(sent)}'})
    app.page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_FAKE, content_type='text/javascript'))
    app.page.route('https://gmail.googleapis.com/**', gmail)
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => tx.setting('google_client_id', 'test.apps.googleusercontent.com')); }")
    app.page.click('[data-act=sendAll]')
    app.page.wait_for_selector('.send-preview')
    assert 'Θα σταλούν αυτόματα 2 email' in app.page.inner_text('.send-preview')
    app.page.click('.send-preview [data-yes]')
    app.page.wait_for_selector('text=Στάλθηκαν 2 από 2', timeout=30000)
    tos = sorted(base64.urlsafe_b64decode(s['raw'] + '=' * (-len(s['raw']) % 4)).decode().split('To: ')[1].split('\r\n')[0] for s in sent)
    assert tos == ['a@example.com', 'b@example.com']
    assert app.page.inner_text('#gN') == '0'
    app.wait_saved()
    assert app.page.evaluate("async () => (await import('./core/store.js')).db.all('greetings_log').length") == 2
    # Αναφορά σε ΜΔ: τίτλος με την εορτή και τα μέλη· ερώτηση για τη στήλη «Ώρα»
    # διπλή καταχώριση του ίδιου μέλους → μία γραμμή στην αναφορά
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const g = db.all('greetings_log')[0]; const { id, ...rest } = g; await db.save('x', (tx) => tx.insert('greetings_log', { ...rest, sent_at: rest.sent_at.slice(0, 11) + '23:59:00' })); }")
    app.go('/namedays/report')
    t = app.text('.print-area')
    assert t.count('Ευχές σήμερα ') == 1 and 'για την ονομαστική εορτή του Αγίου Νικολάου' in t and '2 μέλη έλαβαν email ευχών' in t, t[:400]
    assert app.page.locator('.print-area tbody tr').count() == 2 and 'Θέμα' not in app.page.inner_text('.print-area thead')
    # αποστολή στον ΜΔ: καρτέλα Gmail με το PDF συνημμένο (όχι μακρύς σύνδεσμος Gmail που δεν ανοίγει)
    app.page.wait_for_selector('.mailsheet [data-ms=send]')
    assert 'Anafora_Eyxon_' in app.page.inner_text('.mailsheet') and app.page.locator('a[href*="mail.google.com"][href*="body="]').count() == 0
    app.page.evaluate('window.print = () => {}')
    app.page.click('[data-act=print]')
    app.page.locator('dialog.rptask button[value=hide]').click()
    app.page.wait_for_selector('.print-area.no-time')
    assert not app.page.locator('.print-area th.c-time').is_visible()
    app.page.click('[data-act=print]')
    app.page.locator('dialog.rptask button[value=show]').click()
    app.page.wait_for_selector('.print-area:not(.no-time)')


def test_namedays_bulk_send_skips_already_sent_elsewhere(app):
    # Ευχές: επιλογή εορταζόντων και αυτόματη αποστολή σε όλους με μία επιβεβαίωση (ένα προσωπικό email ο καθένας)
    app.connect_local()
    add_member(app, surname='Πρώτος', first='Νικόλαος', email='a@example.com')
    add_member(app, surname='Δεύτερος', first='Νικόλαος', email='b@example.com', mobile='6944000002')
    y = date.today().year
    app.go(f'/namedays?frm={y}-01-01&to={y}-12-31')
    for c in app.page.locator('input[name=k]').all():
        c.check()
    app.click('✉ Ευχές στους επιλεγμένους')
    app.page.wait_for_selector('#gBody')
    assert app.page.inner_text('#gN') == '2'
    sent = []

    def gmail(route, request):
        if request.url.endswith('/profile'):
            return route.fulfill(json={'emailAddress': 'info@nglgreece.gr'})
        sent.append(json.loads(request.post_data or '{}'))
        return route.fulfill(json={'id': f'm-{len(sent)}'})
    app.page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_FAKE, content_type='text/javascript'))
    app.page.route('https://gmail.googleapis.com/**', gmail)
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => tx.setting('google_client_id', 'test.apps.googleusercontent.com')); }")
    # ο «Πρώτος» έλαβε ήδη ευχές από άλλη συσκευή (καταχώριση μετά το άνοιγμα της σελίδας) → παραλείπεται, όχι δεύτερο email
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.surname === 'Πρώτος'); const y = new Date().getFullYear(); await db.save('x', (tx) => tx.insert('greetings_log', { member_id: m.id, feast_date: `${y}-12-06`, feast: 'Νικόλαος', name: 'Πρώτος Νικόλαος', email: 'a@example.com', subject: 's', sent_on: '2026-12-01', sent_at: '2026-12-01T10:00:00', source: 'app' })); }")
    app.page.click('[data-act=sendAll]')
    app.page.wait_for_selector('.send-preview')
    assert 'Θα σταλούν αυτόματα 2 email' in app.page.inner_text('.send-preview')
    app.page.click('.send-preview [data-yes]')
    app.page.wait_for_selector('text=παραλείφθηκαν', timeout=30000)
    assert 'Στάλθηκαν 1 από 2 · 1 παραλείφθηκαν' in app.page.inner_text('#gProg') and len(sent) == 1


def test_members_export_google_contacts_csv(app, tmp_path):
    """Μητρώο: «📇 Επαφές Google (CSV)» — όλες οι ενεργές επαφές με όνομα, επώνυμο, ανώτατο τίτλο, κινητό και email, σε μορφή Google Contacts."""
    import csv
    app.connect_local()
    add_member(app, surname='Ενεργός', first='Γεώργιος', email='g@example.com', mobile='6944123456')
    add_member(app, surname='Ανενεργός', first='Πέτρος', email='p@example.com', mobile='6944000009')
    add_member(app, surname='Σιωπηλός', first='Νίκος', email='n@example.com', mobile='6944000010')
    add_member(app, surname="Ο'Κόμμας, Τζον", first='Ιωάννης', email='j@example.com', mobile='+44 7700 900123')
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const by = (s) => db.all('member_registry').find((x) => x.surname === s);
      await db.save('x', (tx) => { tx.update('member_registry', by('Ανενεργός').id, { active: 0 }); tx.update('member_registry', by('Σιωπηλός').id, { no_contact: 1 });
        tx.update('member_registry', by('Ενεργός').id, { title: 'Πσεβ. Αδ.', other_emails: 'g2@example.com' });
        tx.insert('epeteirida', { aa: 5, active: 0, title: 'Πρώην Μέγας Ξιφοφόρος', rank: 'Πρώην Μέγας Ξιφοφόρος', full_name: 'Ενεργός Γεώργιος', decree_no: 414, decree_year: 2024, member_id: by('Ενεργός').id }); }); }""")
    app.go('/members')
    app.page.click('.members-top .more-toggle') if not app.page.is_visible('[data-act=googleCsv]') else None
    with app.page.expect_download() as dl:
        app.page.click('[data-act=googleCsv]')
    f = tmp_path / 'g.csv'
    dl.value.save_as(f)
    raw = f.read_bytes()
    assert raw.startswith(b'\xef\xbb\xbf') and dl.value.suggested_filename.startswith('EMSTE_EPAFES_GOOGLE_') and dl.value.suggested_filename.endswith('.csv')
    rows = list(csv.DictReader(raw.decode('utf-8-sig').splitlines()))
    by = {r['Last Name']: r for r in rows}
    assert 'Ανενεργός' not in by and 'Σιωπηλός' not in by and 'Ενεργός' in by, list(by)
    g = by['Ενεργός']
    assert g['First Name'] == 'Γεώργιος' and g['Name Prefix'] in ('Πσεβ. Αδ.', 'Λίαν Σεβ. Αδ.') and g['Organization Title'] == 'Πρώην Μέγας Ξιφοφόρος' and g['Organization Name'] == 'ΕΜΣτΕ' and g['Labels'] == 'ΕΜΣτΕ Μητρώο', g
    assert g['E-mail 1 - Value'] == 'g@example.com' and g['E-mail 2 - Value'] == 'g2@example.com' and g['Phone 1 - Label'] == 'Mobile' and g['Phone 1 - Value'] == '+306944123456', g
    k = by["Ο'Κόμμας, Τζον"]  # κόμμα μέσα σε πεδίο: σωστά εισαγωγικά· ξένο κινητό όπως είναι
    assert k['First Name'] == 'Ιωάννης' and k['Phone 1 - Value'] == '+447700900123' and k['Organization Title'] == '', k


def test_members_export_active_lodge_province(app, tmp_path):
    # Excel όλων των ενεργών: Όνομα · Επώνυμο · 1η Στοά · Αριθμός · Επαρχία· όχι διαγραμμένοι/ανενεργοί
    import openpyxl
    app.connect_local()
    add_member(app, surname='Ενεργός', first='Γεώργιος', lodges='ΑΚΡΟΠΟΛΙΣ | 2 | 1. ΤΑΚΤΙΚΟ')
    add_member(app, surname='Ανενεργός', first='Πέτρος', email='p@example.com', mobile='6944000009')
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.surname === 'Ανενεργός'); await db.save('x', (tx) => tx.update('member_registry', m.id, { active: 0 })); }")
    app.go('/members')
    with app.page.expect_download() as dl:
        app.page.click('[data-act=activeXlsx]')
    f = tmp_path / 'a.xlsx'
    dl.value.save_as(f)
    rows = list(openpyxl.load_workbook(f).active.iter_rows(values_only=True))
    assert rows[0] == ('Όνομα', 'Επώνυμο', '1η Στοά', 'Αριθμός Στοάς', 'Επαρχία')
    names = [r[1] for r in rows[1:]]
    assert 'Ενεργός' in names and 'Ανενεργός' not in names
    r = [x for x in rows[1:] if x[1] == 'Ενεργός'][0]
    assert r[0] == 'Γεώργιος' and 'ΑΚΡΟΠΟΛΙΣ' in r[2] and str(r[3]) == '2' and r[4] == 'ΕπΜΣτ. Αθηνών', r


def test_lodge_portal_apps_script_logic():
    # Ο server της Πύλης (lodge/apps-script/Code.gs) με ψεύτικο Drive/Mail: δημοσίευση → σύνδεση → αλλαγή (έκδοση + email) → λήψη → επαναφορά
    import subprocess
    for t in ('lodge_portal.test.js', 'lodge_portal_admin.test.js', 'province_secretaries.test.js', 'lodge_email_login.test.js', 'announcements.test.js', 'intent_portal.test.js'):  # και σύνδεση διαχειριστή: OTP email / Google (super admin)
        r = subprocess.run(['node', str(ROOT / 'tests' / 'gas' / t)], capture_output=True, text=True)
        assert r.returncode == 0, t + ': ' + r.stdout + r.stderr


def test_lodge_secretary_page(browser, base_url):
    # Σελίδα Γραμματέα: είσοδος με κωδικό Στοάς, αλλαγή μέλους, νέο μέλος, σημείωση, επιβεβαίωση, αποθήκευση· PDF πίνακα μελών
    import json as _j
    API = 'https://script.google.com/macros/s/TESTLODGE/exec'
    members = [{'id': 1, 'surname': 'Αλφαίος', 'first_name': 'Γεώργιος', 'email': '', 'mobile': '', 'degree': 'Διδάσκαλος', 'date_ea': '', 'date_fc': '', 'date_mm': '',
                'lodge': {'member_status': '1. ΤΑΚΤΙΚΟ', 'capacity': 'Τακτικό'}, 'ro': {'registry': 'M100', 'office': 'Σεβάσμιος Διδάσκαλος (ΑΤΛΑΣ 118)', 'office_date': '2024-06-01'}},
               {'id': 2, 'surname': 'Βήτας', 'first_name': 'Νικόλαος', 'email': '', 'mobile': '', 'degree': 'Διδάσκαλος', 'date_ea': '', 'date_fc': '', 'date_mm': '',
                'lodge': {'member_status': 'ΔΙΑΓΡΑΦΕΝ', 'dereg_date': '2025-01-10'}, 'ro': {}}]
    saved = []

    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        if b.get('action') == 'lodge_lookup':
            n = b.get('lodge')
            return route.fulfill(json={'ok': True, 'lodge': n, 'found': n in ('118', 'Φ'), 'name': 'ΑΤΛΑΣ' if n == '118' else 'ΦΟΙΝΙΞ ΚΕΡΚΥΡΑΣ', 'has_email': n == '118', 'masked': 'at••••@example.com' if n == '118' else ''})
        if b.get('action') == 'lodge_otp_send':
            assert b.get('lodge') == '118' and 'email' not in b
            return route.fulfill(json={'ok': True, 'sent': True})
        if b.get('action') == 'lodge_otp_verify':
            return route.fulfill(json={'ok': True, 'session': 'l' * 40, 'email': 'x', 'lodges': [{'number': '118', 'name': 'ΑΤΛΑΣ'}]} if b.get('code') == '123456' and b.get('lodge') == '118' else {'ok': False, 'error': 'otp_wrong'})
        if b.get('action') == 'login':
            ok = b.get('lodge') == '118' and b.get('session') == 'l' * 40
            return route.fulfill(json={'ok': True, 'lodge': {'number': '118', 'name': 'ΑΤΛΑΣ', 'provincial': 'ΕπΜΣτ. Πειραιώς'}, 'members': members, 'version': 4, 'note_types': ['Αναγγελία Εισδοχής', 'Άλλο']} if ok else {'ok': False, 'error': 'unauthorized'})
        if b.get('action') == 'save':
            saved.append(b)
            return route.fulfill(json={'ok': True, 'version': 5, 'version_name': 'ΑλλαγήΣτοά118έκδοση5-27Οκτ26', 'changes': 2, 'mailed': 'atlas@example.com'})
        return route.fulfill(json={'ok': False, 'error': 'unknown_action'})
    page = browser.new_page()
    page.route('**/lodge/portal.json*', lambda r: r.fulfill(json={'api_url': API, 'lodges': [{'number': '2', 'name': 'ΑΚΡΟΠΟΛΙΣ'}, {'number': '118', 'name': 'ΑΤΛΑΣ'}], 'names': ['Γεώργιος', 'Νικόλαος', 'Πέτρος']}))
    page.route(API, api)
    page.goto(base_url + 'lodge/')
    # είσοδος με τον αριθμό της Στοάς: μήνυμα για το καταχωρισμένο email (κεφαλαία 14px) → κωδικός στο email της Στοάς
    assert 'ελληνικό κεφαλαίο Φ' in page.inner_text('#s1') and page.is_hidden('#lemail')  # η είσοδος με email είναι η δεύτερη επιλογή
    page.fill('#lno', 'φ')
    page.wait_for_selector('.lfound.err')
    assert 'ΔΕΝ ΕΧΕΙ ΚΑΤΑΧΩΡΙΣΜΕΝΟ EMAIL' in page.inner_text('#lfound') and 'ΦΟΙΝΙΞ' in page.inner_text('#lfound') and page.locator('#lbtn').is_disabled()
    page.fill('#lno', '118')
    page.wait_for_selector('.lfound:not(.err):has-text("at••••@example.com")')
    assert page.inner_text('#lfound').startswith('ΥΠΑΡΧΕΙ ΚΑΤΑΧΩΡΙΣΜΕΝΟ EMAIL') and page.eval_on_selector('#lfound', 'e => getComputedStyle(e).fontSize') == '14px'
    page.click('#lbtn')
    page.wait_for_selector('#s2:not(.hidden)')
    page.fill('#lcode', '000000'); page.click('#vbtn')
    page.wait_for_selector('text=Λάθος κωδικός')
    page.fill('#lcode', '123456'); page.click('#vbtn')
    page.wait_for_selector('#ltitle:has-text("Στοά ΑΤΛΑΣ Αρ. 118")')
    assert page.locator('#mbody tr').count() == 1  # ο διαγραφείς κρύβεται
    page.check('#showDereg')
    assert page.locator('#mbody tr').count() == 2
    assert page.is_hidden('#savebar')  # χωρίς αλλαγές δεν φαίνεται η μπάρα αποθήκευσης
    # ελλείψεις: σήμανση ανά μέλος, πλήθος και φίλτρο
    assert 'Λείπουν: Email, Κινητό, Ημ. μύησης' in page.inner_text('#mbody') and '1 με ελλείψεις' in page.inner_text('#stats')
    page.check('#onlyMiss'); assert page.locator('#mbody tr').count() == 1; page.uncheck('#onlyMiss')
    # Excel με όλα τα στοιχεία της Στοάς
    with page.expect_download() as dl:
        page.click('#xlsBtn')
    assert dl.value.suggested_filename.startswith('Mitroo_Stoas_118_') and dl.value.suggested_filename.endswith('.xlsx')
    page.click('[data-edit="0"]')
    page.fill('#f_mobile', '6900000001')
    page.click('#ef button[value=ok]')
    page.wait_for_selector('#nchg:has-text("1 μέλος άλλαξε")')
    page.click('#addBtn')
    # κανόνες ονομάτων: ΚΕΦΑΛΑΙΑ → λάθος (μένει ανοιχτό)· το όνομα παίρνει την επίσημη γραφή του εορτολογίου
    page.fill('#f_surname', 'ΝΕΟΦΩΤΙΣΤΟΣ'); page.fill('#f_first_name', 'πετρος'); page.fill('#f_degree', 'Μαθητής')
    page.click('#ef button[value=ok]')
    assert page.locator('#edit[open]').count() == 1 and 'πεζά και τόνο' in page.inner_text('#emsg') and 'Ημ. μύησης' in page.inner_text('#emsg')
    page.fill('#f_surname', 'Νεοφώτιστος'); page.fill('#f_date_ea', '2026-10-20')
    page.click('#ef button[value=ok]')
    page.wait_for_selector('#nchg:has-text("2 μέλη άλλαξαν")')
    page.select_option('#ntype', 'Αναγγελία Εισδοχής'); page.fill('#note', 'Συνεδρία 20/10'); page.fill('#nby', 'Γραμματέας Δοκιμής')
    page.click('#saveBtn')
    page.wait_for_selector('#confirm[open]')
    c = page.inner_text('#clist')
    assert 'ΝΕΟ ΜΕΛΟΣ: Νεοφώτιστος Πέτρος' in c and 'Κινητό: — → 6900000001' in c and 'Αναγγελία Εισδοχής — Συνεδρία 20/10' in c
    page.click('#confirm button[value=ok]')
    page.wait_for_selector('text=ΑλλαγήΣτοά118έκδοση5-27Οκτ26')
    b = saved[0]
    assert b['lodge'] == '118' and b['session'] == 'l' * 40 and b['base_version'] == 4 and b['note_type'] == 'Αναγγελία Εισδοχής' and b['by'] == 'Γραμματέας Δοκιμής'
    new = [m for m in b['members'] if m['id'] is None]
    assert len(new) == 1 and new[0]['surname'] == 'Νεοφώτιστος' and new[0]['first_name'] == 'Πέτρος' and new[0]['lodge']['member_status'] == '1. ΤΑΚΤΙΚΟ'
    assert [m for m in b['members'] if m['id'] == 1][0]['mobile'] == '6900000001' and 'ro' not in b['members'][0]
    # PDF · Πίνακας μελών (Α4): ενεργοί και διαγραφέντες, βαθμός, αξίωμα, ημερομηνία αξιώματος
    page.evaluate('window.print = () => {}')
    page.click('#pdfBtn')
    paper = page.inner_text('#paper')
    assert 'Πίνακας Μελών — Στοά ΑΤΛΑΣ Αρ. 118' in paper and 'Ενεργά μέλη (1)' in paper and 'Διαγραφέντες (1)' in paper
    assert 'Σεβάσμιος Διδάσκαλος' in page.inner_html('#paper') and '01/06/2024' in page.inner_html('#paper') and '10/01/2025' in page.inner_html('#paper')
    page.close()


def test_lodge_secretary_email_login(browser, base_url):
    # Είσοδος με το email της Γραμματείας: κωδικός στο email → (πολλές Στοές) επιλογή Στοάς → Μητρώο
    import json as _j
    API = 'https://script.google.com/macros/s/TESTLODGEMAIL/exec'
    calls = []

    def api(route):
        b = _j.loads(route.request.post_data or '{}'); calls.append(b)
        a = b.get('action')
        if a == 'lodge_otp_send':
            return route.fulfill(json={'ok': True, 'sent': True})
        if a == 'lodge_otp_verify':
            ok = b.get('email') == 'gram@example.com' and b.get('code') == '654321'
            return route.fulfill(json={'ok': True, 'session': 'e' * 40, 'email': 'gram@example.com', 'lodges': [{'number': '118', 'name': 'ΑΤΛΑΣ'}, {'number': '7', 'name': 'ΑΡΜΟΝΙΑ'}]} if ok else {'ok': False, 'error': 'otp_wrong'})
        if a == 'login':
            return route.fulfill(json={'ok': True, 'lodge': {'number': b['lodge'], 'name': 'ΑΡΜΟΝΙΑ' if b['lodge'] == '7' else 'ΑΤΛΑΣ'}, 'members': [], 'version': 1, 'note_types': []} if b.get('session') == 'e' * 40 else {'ok': False, 'error': 'unauthorized'})
        return route.fulfill(json={'ok': True, 'found': False})
    page = browser.new_page()
    page.route('**/lodge/portal.json*', lambda r: r.fulfill(json={'api_url': API, 'lodges': []}))
    page.route(API, api)
    page.goto(base_url + 'lodge/')
    page.click('#toEmail')
    page.wait_for_selector('#lemail:visible')
    assert page.is_hidden('#lno')
    page.fill('#lemail', 'Gram@Example.com'); page.click('#ebtn')
    page.wait_for_selector('#s2:not(.hidden)')
    assert [c for c in calls if c['action'] == 'lodge_otp_send'][0] == {'action': 'lodge_otp_send', 'email': 'gram@example.com'}
    assert '20 λεπτά' in page.inner_text('#lmsg')
    page.fill('#lcode', '654321'); page.click('#vbtn')
    page.wait_for_selector('[data-pick="7"]')
    page.click('[data-pick="7"]')
    page.wait_for_selector('#ltitle:has-text("Στοά ΑΡΜΟΝΙΑ Αρ. 7")')
    page.close()


def test_lodge_secretary_special_lodge_and_death(browser, base_url):
    # Ειδική Στοά: νέο μέλος «Υιοθετημένο» (όχι Τακτικό)· δήλωση εκδημίας θέλει ημερομηνία· «Τακτικό μέλος»
    import json as _j
    API = 'https://script.google.com/macros/s/TESTSPECIAL/exec'
    members = [{'id': 1, 'surname': 'Αλφαίος', 'first_name': 'Γεώργιος', 'email': 'a@example.com', 'mobile': '690', 'degree': 'Διδάσκαλος', 'date_ea': '2000-01-01', 'date_fc': '2000-02-01', 'date_mm': '2000-03-01',
                'lodge': {'member_status': '4. ΥΙΟΘΕΤΗΜΕΝΟ', 'capacity': 'Υιοθετημένο'}, 'ro': {}}]

    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        if b.get('action') == 'login':
            return route.fulfill(json={'ok': True, 'lodge': {'number': '116', 'name': 'ΕΥΣΤΑΘΙΟΣ ΛΙΑΚΟΠΟΥΛΟΣ', 'kind': 'Ειδική'}, 'members': members, 'version': 1, 'note_types': []})
        return route.fulfill(json={'ok': True})
    page = browser.new_page()
    page.route('**/lodge/portal.json*', lambda r: r.fulfill(json={'api_url': API, 'lodges': [{'number': '116', 'name': 'ΕΥΣΤΑΘΙΟΣ ΛΙΑΚΟΠΟΥΛΟΣ', 'kind': 'Ειδική'}]}))
    page.route(API, api)
    page.add_init_script("sessionStorage.setItem('nglg-lodge-session', JSON.stringify({ lodge: '116', session: 's'.repeat(40) }))")
    page.goto(base_url + 'lodge/')
    page.wait_for_selector('#ltitle:has-text("116")')
    page.click('#addBtn')
    assert page.input_value('#f_capacity') == 'Υιοθετημένο' and page.input_value('#f_member_status') == '4. ΥΙΟΘΕΤΗΜΕΝΟ'
    assert 'Τακτικό μέλος' in page.inner_text('#f_capacity')
    page.fill('#f_surname', 'Νέος'); page.fill('#f_first_name', 'Πέτρος'); page.fill('#f_degree', 'Διδάσκαλος'); page.fill('#f_date_ea', '2010-01-01')
    page.select_option('#f_capacity', 'Τακτικό')
    page.click('#ef button[value=ok]')
    assert page.locator('#edit[open]').count() == 1 and 'Ειδική Στοά' in page.inner_text('#emsg')
    page.click('#ef button[value=cancel]')
    page.click('[data-edit="0"]')
    page.fill('#f_member_status', '9. ΜΕΤΕΣΘΕΝ ΕΙΣ ΑΙ. ΑΝ.')
    page.click('#ef button[value=ok]')
    assert 'ημερομηνία της εκδημίας' in page.inner_text('#emsg')
    page.fill('#f_dereg_date', '2026-12-05')
    page.click('#ef button[value=ok]')
    page.wait_for_selector('#nchg:has-text("1 μέλος άλλαξε")')
    page.close()


def test_lodge_portal_admin_codes_push_and_apply(app):
    # Εφαρμογή: ρύθμιση Πύλης, κωδικός Στοάς, δημοσίευση (μητρώο + hash κωδικού), λήψη αλλαγής Γραμματέα → Μητρώο, ιστορικό
    import hashlib, json as _j
    app.connect_local()
    add_member(app, surname='Αλφαίος', first='Γεώργιος', email='a@example.com', mobile='6944000001', lodges='ΑΚΡΟΠΟΛΙΣ | 2 | 1. ΤΑΚΤΙΚΟ')
    API = 'https://script.google.com/macros/s/TESTADMIN/exec'
    calls = []
    mid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((x) => x.surname === 'Αλφαίος').id")
    pending = [{'id': 'ΑλλαγήΣτοά2έκδοση2-27Οκτ26', 'lodge': '2', 'lodge_name': 'ΑΚΡΟΠΟΛΙΣ', 'version': 2, 'version_name': 'ΑλλαγήΣτοά2έκδοση2-27Οκτ26', 'at': '2026-10-27T10:00:00Z',
                'source': 'lodge', 'note_type': 'Αναγγελία Εισδοχής', 'note': 'Μύηση', 'by': 'Γραμματέας',
                'changes': [{'id': mid, 'name': 'Αλφαίος Γεώργιος', 'fields': {'mobile': ['6944000001', '6900000009'], 'member_status': ['1. ΤΑΚΤΙΚΟ', 'ΔΙΑΓΡΑΦΕΝ']}},
                            {'id': 'nx1', 'is_new': True, 'name': 'Νέος Μαθητής', 'fields': {'surname': ['', 'Νέος'], 'first_name': ['', 'Μαθητής'], 'degree': ['', 'Μαθητής'], 'member_status': ['', '1. ΤΑΚΤΙΚΟ']}}]}]

    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        calls.append(b)
        assert b.get('key') == 'kleidi-test'
        a = b.get('action')
        if a == 'admin_status': return route.fulfill(json={'ok': True, 'version': 1, 'lodges': 1})
        if a == 'admin_push': return route.fulfill(json={'ok': True, 'written': len(b.get('lodges', [])), 'skipped': []})
        if a == 'admin_pull': return route.fulfill(json={'ok': True, 'changes': pending})
        if a == 'admin_ack': pending.clear(); return route.fulfill(json={'ok': True, 'acked': 1})
        return route.fulfill(json={'ok': False, 'error': 'unknown_action'})
    app.page.route(API, api)
    app.go('/lodge-portal')
    app.page.fill('#pcfg [name=url]', API); app.page.fill('#pcfg [name=key]', 'kleidi-test')
    app.page.click('#pcfg button.primary')
    app.page.wait_for_selector('text=Η ρύθμιση της Πύλης αποθηκεύτηκε')
    pub = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const b = await db.file('public/lodge-portal.json'); return new TextDecoder().decode(b); }")
    pj = _j.loads(pub)
    assert pj['api_url'] == API and pj['lodges'] == [] and 'Νικόλαος' in pj['names'] and 'Γεώργιος' in pj['names']  # + επίσημα ονόματα εορτολογίου (όχι στοιχεία μελών)
    app.page.on('dialog', lambda d: d.accept())
    app.page.click('[data-act=gen][data-n="2"]')
    app.page.wait_for_function("document.querySelector('[data-act=send][data-n=\"2\"]') || document.querySelector('.pcode')")
    code = app.page.evaluate("async () => (await import('./core/store.js')).db.all('lodge_portal_codes')[0].code")
    pub = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return new TextDecoder().decode(await db.file('public/lodge-portal.json')); }")
    assert _j.loads(pub)['lodges'] == [{'number': '2', 'name': 'ΑΚΡΟΠΟΛΙΣ'}] and code not in pub
    import re as _re
    assert _re.fullmatch(r'[A-Z2-9]{4}-[A-Z2-9]{4}', code)
    push = [c for c in calls if c['action'] == 'admin_push'][-1]
    assert push['codes']['2'] == hashlib.sha256(f'nglg-lodge|2|{code}'.encode()).hexdigest()
    L = [x for x in push['lodges'] if x['meta']['number'] == '2'][0]
    assert L['meta']['name'] == 'ΑΚΡΟΠΟΛΙΣ' and len(push['lodges']) > 1  # όλες οι ενεργές Στοές (και χωρίς email)
    m = [x for x in L['members'] if x['surname'] == 'Αλφαίος'][0]
    assert m['mobile'] == '6944000001' and m['lodge']['member_status'] == '1. ΤΑΚΤΙΚΟ' and m['ro']['registry'].startswith('M') and 'other_emails' not in m
    # λήψη αλλαγών → Μητρώο
    app.page.click('[data-act=pull]')
    app.page.wait_for_selector('text=Πέρασαν στο Μητρώο 1 αλλαγή')
    st = app.page.evaluate("""async (mid) => { const {db} = await import('./core/store.js'); const m = db.get('member_registry', mid), n = db.all('member_registry').find((x) => x.surname === 'Νέος');
      return { mobile: m.mobile, no_contact: m.no_contact, status: db.all('member_lodges').find((l) => l.member_id === mid).member_status,
        nw: n && db.all('member_lodges').filter((l) => l.member_id === n.id).map((l) => l.lodge_number + ' ' + l.member_status), reg: n && n.registry_no,
        log: db.all('lodge_portal_log').map((x) => x.version_name) }; }""", mid)
    assert st['mobile'] == '6900000009' and st['status'] == 'ΔΙΑΓΡΑΦΕΝ' and st['no_contact'] == 1, st
    assert st['nw'] == ['2 1. ΤΑΚΤΙΚΟ'] and st['reg'], st
    assert st['log'] == ['ΑλλαγήΣτοά2έκδοση2-27Οκτ26']
    assert [c['action'] for c in calls][-4:] == ['admin_pull', 'admin_ack', 'admin_push', 'admin_info']  # και τα στοιχεία Στοάς (έκδοση 9)
    assert 'ΑλλαγήΣτοά2έκδοση2-27Οκτ26' in app.text() and 'Αναγγελία Εισδοχής — Μύηση' in app.text()
    commits = app.page.evaluate("async () => (await import('./core/store.js')).db.backend.kind")
    assert commits


def test_diploma_reachable_from_menu_and_home(app):
    # Το Δίπλωμα Διδασκάλου Τέκτονος δημιουργείται από το μενού «Έγγραφα» (μία φορά στο μενού) και από την Αρχική
    app.connect_local()
    hrefs = app.page.eval_on_selector_all('.top nav .navdrop-menu a', "as => as.map((a) => a.textContent.trim() + '|' + a.getAttribute('href'))")
    dip = [h for h in hrefs if h.endswith('|#/members/diploma')]
    assert len(dip) == 1 and 'Δίπλωμα Διδασκάλου Τέκτονος' in dip[0], hrefs
    assert app.page.locator('.navdrop.letters .navdrop-menu a[href="#/members/diploma"]').count() == 1
    app.go('/')
    app.page.click('.home-hero a[href="#/members/diploma"]')
    app.page.wait_for_url('**/#/members/diploma')
    assert 'Δίπλωμα Διδασκάλου' in app.text()


def test_diploma_dates_from_registry_and_protocol(app):
    # Ημ. Εισδοχής / Εγέρσεως από το Μητρώο σε κάθε μορφή (και αριθμός Excel)· Πρωτόκολλο Διπλωμάτων Διδασκάλων Τεκτόνων
    app.connect_local()
    iso = app.page.evaluate("async () => { const {isoOf} = await import('./modules/members.js'); return ['12/3/1998', '12.03.98', '5/6/05', '35866', '35866.0', '1998-03-12T00:00:00', 'άγνωστο'].map(isoOf); }")
    assert iso == ['1998-03-12', '1998-03-12', '2005-06-05', '1998-03-12', '1998-03-12', '1998-03-12', 'άγνωστο'], iso
    add_member(app, surname='Διπλωματούχος', first='Αντώνιος', email='d@example.com', mobile='6944000071', lodges='ΑΚΡΟΠΟΛΙΣ | 2 | 1. ΤΑΚΤΙΚΟ')
    add_member(app, surname='Πρώτος', first='Βασίλειος', email='b@example.com', mobile='6944000072')
    mid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const ms = db.all('member_registry'), a = ms.find((x) => x.surname === 'Διπλωματούχος'), b = ms.find((x) => x.surname === 'Πρώτος');
      const l = db.all('member_lodges').find((x) => x.member_id === a.id);
      await db.save('x', (tx) => { tx.update('member_registry', a.id, { diploma_no: '12500', date_ea: '', date_mm: '35866', mm_lodge_name: 'ΑΚΡΟΠΟΛΙΣ', mm_lodge_number: '2' });
        tx.update('member_lodges', l.id, { capacity: 'Τακτικό', capacity_date: '15/01/1997' });
        tx.update('member_registry', b.id, { diploma_no: '9001', date_ea: '1990-02-01', date_mm: '01/02/1991', mm_lodge_name: 'ΠΑΡΘΕΝΩΝ', mm_lodge_number: '3' }); });
      return a.id; }""")
    app.go(f'/members/diploma?id={mid}')
    assert app.page.input_value('.dip-fields [name=ea]') == '1997-01-15'  # από τη μύηση στη Στοά
    assert app.page.input_value('.dip-fields [name=mm]') == '1998-03-12'  # αριθμός ημέρας Excel
    assert 'Λείπει στο Μητρώο' not in app.text()
    app.go('/members/diplomas?tab=protocol')
    rows = [r for r in app.page.eval_on_selector_all('.memtable tr', "rs => rs.map((r) => [...r.cells].slice(0, 7).map((c) => c.innerText.trim()))") if r and r[0] != 'Α/Α']
    assert rows[0][1] == 'MM9001' and rows[0][3] == 'Πρώτος Βασίλειος' and rows[0][4] == '01/02/1991' and rows[0][5] == 'ΠΑΡΘΕΝΩΝ' and rows[0][6] == '3', rows
    assert rows[1][1] == 'MM12500' and rows[1][2].startswith('M') and rows[1][4] == '12/03/1998' and rows[1][5] == 'ΑΚΡΟΠΟΛΙΣ', rows
    app.page.evaluate('window.print = () => {}')
    app.page.click('[data-act=protoPdf]')
    assert 'ΠΡΩΤΟΚΟΛΛΟ ΔΙΠΛΩΜΑΤΩΝ ΔΙΔΑΣΚΑΛΩΝ ΤΕΚΤΟΝΩΝ' in app.page.inner_text('#dpPaper') and 'Σύνολο: 2 Διπλώματα' in app.page.inner_text('#dpPaper')


def test_old_diploma_register_import(app):
    # Παλιό «Μητρώο Διπλωμάτων» (επικόλληση): ημερομηνία σε ημέρα/μήνα/έτος, αριθμός «Ν/ΕΕΕΕ» ή «Ν», επανεκδόσεις, συνωνυμίες,
    # ταύτιση μόνο με υπάρχοντα μέλη (καμία διπλοεγγραφή), όλες οι εκδόσεις στο Πρωτόκολλο
    app.connect_local()
    add_member(app, surname='Δοκιμαστής', first='Αλέξιος', email='a1@example.com', mobile='6944000101', lodges='ΑΡΓΩ | 54 | 1. ΤΑΚΤΙΚΟ')
    add_member(app, surname='Παλαιός', first='Πέτρος', email='a2@example.com', mobile='6944000102', lodges='ΑΚΡΟΠΟΛΙΣ | 2 | 1. ΤΑΚΤΙΚΟ')
    add_member(app, surname='Ομώνυμος', first='Νικόλαος', email='a3@example.com', mobile='6944000103', lodges='ΠΑΡΘΕΝΩΝ | 3 | 1. ΤΑΚΤΙΚΟ')
    add_member(app, surname='Ομώνυμος', first='Νικόλαος', email='a4@example.com', mobile='6944000104', lodges='ΟΜΗΡΟΣ | 59 | 1. ΤΑΚΤΙΚΟ')
    n0 = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').length")
    H = ['ONOMA', 'ΗΜΕΡΑ', 'ΜΗΝΑΣ', 'ετος-εκ', 'Στοα', '', 'αριθ', 'ημερα2', 'μηνας2', 'ετος-εκ2', 'ετος-εφ2', 'αρδιπ', 'name', 'mth', 'lodge', 'mth2', 'ΠΑΡΑΛΑΒΗ', '', 'ΜΑΘΗΤΗς', 'εταιρος', 'διδασκαλος']

    def row(name, d='', m='', y='', lodge='', lno='', d2='', m2='', y2='', no='', mth='', ea='', fc='', mm=''):
        return [name, d, m, y, str(int(y) + 4000) if y else '', lodge, lno, d2, m2, y2, '', no, '', mth, '', '', '', '', ea, fc, mm]
    rows = [H,
            row('Αλέξιος Δοκιμαστής', '5', 'Μαΐου', '2015', 'Αργώ', '54', '6', 'Φεβρουαρίου', '2017', '400/2017'),
            row('ΔΟΚΙΜΑΣΤΗΣ ΑΛΕΞΙΟΣ', '5', 'Μαΐου', '2015', 'ΑΡΓΩ', '54', '8', 'Μαρτίου', '26', '905', ea='5/5/2015', fc='24/2/2016', mm='10/11/2016'),
            row('ΠΑΛΑΙΟΣ ΠΕΤΡΟΣ', y='2006', lodge='ΑΚΡΟΠΟΛΙΣ', y2='2006', no='1/2006', mth='19/6/2006', ea='15/5/2002'),
            row('Νικόλαος Ομώνυμος', '18', 'Οκτωβρίου', '2019', 'Όμηρος', '59', '13', 'Νοεμβρίου', '2025', '871'),
            row('Άγνωστος Κάποιος', '1', 'Απριλίου', '2020', 'Αργώ', '54', '13', 'Νοεμβρίου', '2025', '872'),
            row('Σπυρίδων Δεναρχής', '20', 'Οκτωβρίου', '1975', 'ΑΡΗΤΗ', '48', '0', 'Ιανουαρίου', '1900', 'ΔΕΝ ΕΚΘΟΘΗΚΕ???'),
            [''] * 11 + ['418'] + [''] * 9]
    paste = '\n'.join('\t'.join(r) for r in rows)
    app.go('/members/diplomas?tab=import')
    app.page.fill('#dpPaste', paste)
    app.page.click('#dpRead')
    app.page.wait_for_selector('#dpApply')
    plan = app.text('#dpPlan')
    assert '5 γραμμές' in plan and 'Παλαιότερη έκδοση' in plan and 'Δεν βρέθηκε' in plan, plan[:600]
    app.page.check('#dpOrphans')
    app.page.click('#dpApply')
    app.page.wait_for_url('**/members/diplomas?tab=protocol*')
    st = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const ms = db.all('member_registry');
      const f = (sn, mob) => ms.find((x) => x.surname === sn && (!mob || x.mobile === mob));
      return { n: ms.length, d: f('Δοκιμαστής'), p: f('Παλαιός'), o3: f('Ομώνυμος', '6944000103'), o59: f('Ομώνυμος', '6944000104'),
        iss: db.all('diploma_issues').map((x) => [x.diploma_no, x.member_id ? ms.find((m) => m.id === x.member_id).surname : null, x.issued_on]) }; }""")
    assert st['n'] == n0  # καμία νέα εγγραφή μέλους
    d, p = st['d'], st['p']
    assert d['diploma_no'] == '905' and d['date_ea'] == '2015-05-05' and d['date_fc'] == '2016-02-24' and d['date_mm'] == '2016-11-10', d
    assert p['diploma_no'] == '1/2006' and p['date_ea'] == '2002-05-15', p
    assert st['o59']['diploma_no'] == '871' and not st['o3'].get('diploma_no'), (st['o3'], st['o59'])
    iss = sorted(st['iss'])
    assert iss == sorted([['400', 'Δοκιμαστής', '2017-02-06'], ['905', 'Δοκιμαστής', '2026-03-08'], ['1/2006', 'Παλαιός', '2006-06-19'], ['871', 'Ομώνυμος', '2025-11-13'], ['872', None, '2025-11-13']]), iss
    rows_p = [r for r in app.page.eval_on_selector_all('.memtable tr', "rs => rs.map((r) => [...r.cells].slice(0, 8).map((c) => c.innerText.trim()))") if r and r[0] != 'Α/Α']
    assert [r[1] for r in rows_p] == ['MM1/2006', 'MM400', 'MM871', 'MM872', 'MM905'], rows_p
    assert 'δεν βρέθηκε στο Μητρώο' in rows_p[3][3] and rows_p[1][3] == 'Δοκιμαστής Αλέξιος' and rows_p[1][7] == '06/02/2017'
    # δεύτερη εισαγωγή του ίδιου αρχείου: τίποτα νέο
    app.go('/members/diplomas?tab=import')
    app.page.fill('#dpPaste', paste)
    app.page.click('#dpRead')
    app.page.wait_for_selector('#dpApply')
    assert app.page.is_disabled('#dpApply')


def test_diploma_lodge_number_from_catalog(app):
    # Αρ. Στοάς στο Δίπλωμα από τον κατάλογο Στοών όταν η καρτέλα έχει μόνο το όνομα (Garibaldi → 13)· συμπλήρωση στο Μητρώο μόνο με επιβεβαίωση
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const {insertMember} = await import('./modules/members.js');
      await db.save('x', (tx) => insertMember(tx, { surname: 'Στοαφίλος', first_name: 'Φίλιππος', diploma_no: '980', date_ea: '2024-06-03', date_mm: '2026-02-02', mm_lodge_name: 'Garibaldi', lodges: [] })); }""")
    mid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((m) => m.surname === 'Στοαφίλος').id")
    app.go(f'/members/diploma?id={mid}')
    assert app.page.input_value('.dip-fields [name=lodge_no]') == '13'
    assert 'Garibaldi ὑπ’ ἀριθ. 13' in app.text('.dip-view') and 'Lodge No. 13' in app.text('.dip-view')
    app.page.fill('.dip-fields [name=lodge]', 'LA FRANCE')
    app.page.dispatch_event('.dip-fields [name=lodge]', 'input')
    assert app.page.input_value('.dip-fields [name=lodge_no]') == '58'
    # η διάταξη: κείμενο ανάμεσα στους κίονες, αριθμός Διπλώματος πιο δεξιά και έντονος
    b = app.page.evaluate("async () => { const d = await import('./modules/diploma.js'); const B = d.diplomaBoxes(); return [B.gr.x, B.gr.y, B.en.x, B.dno.x, B.dno.heavy]; }")
    assert b == [63, 178.6, 165, 90.3, True], b
    app.go('/members/diplomas?tab=protocol')
    row = [r for r in app.page.eval_on_selector_all('.memtable tr', "rs => rs.map((r) => [...r.cells].map((c) => c.innerText.trim()))") if r and 'Στοαφίλος' in ' '.join(r)][0]
    assert row[5] == 'Garibaldi' and row[6] == '13', row
    app.page.on('dialog', lambda d: d.accept())
    app.page.click('[data-act=lodgeFix]')
    app.page.wait_for_selector('text=Συμπληρώθηκε ο αριθμός Στοάς Εγέρσεως σε 1 μέλη')
    assert app.page.evaluate(f"async () => (await import('./core/store.js')).db.get('member_registry', {mid}).mm_lodge_number") == '13'


def test_templates_new_copy_button(app):
    # Κάθε πρότυπο έχει «📄 Νέο αντίγραφο»: νέο πρότυπο με όλα τα στοιχεία, χωρίς key (τα Διατάγματα κρατούν το αρχικό)
    app.connect_local()
    app.go('/templates')
    app.page.wait_for_selector('button[data-act="copy"]')
    n = app.page.locator('button[data-act="copy"]').count()
    assert n == app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('letter_templates').filter((t) => t.name !== 'ΔΙΑΤΑΓΜΑΤΑ').length; }")
    src = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const t = db.all('letter_templates').find((x) => x.key === 'decree-appoint'); return {id: t.id, name: t.name, total: db.all('letter_templates').length}; }")
    app.page.click(f'button[data-act="copy"][data-id="{src["id"]}"]')
    app.page.wait_for_url('**/#/templates/edit/*')
    assert app.page.input_value('[name="name"]') == src['name'] + ' (αντίγραφο)'
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const ts = db.all('letter_templates'), c = ts[ts.length - 1];
      return {total: ts.length, key: c.key || '', kind: c.kind, keyed: ts.filter((t) => t.key === 'decree-appoint').length}; }""")
    assert r == {'total': src['total'] + 1, 'key': '', 'kind': 'decree', 'keyed': 1}, r
    # και από τη σελίδα επεξεργασίας
    app.page.click('#f button[data-act="copy"]')
    app.page.wait_for_function("() => document.querySelector('[name=\"name\"]') && document.querySelector('[name=\"name\"]').value.endsWith('(αντίγραφο) (αντίγραφο)')")


def test_lodge_118_atlas_founding_date_and_logo(app, tmp_path):
    # Στοά 118 ΑΤΛΑΣ (Πειραιώς, ΕπΜΣτ. Πειραιώς & Νήσων Αρχ. Αιγαίου, ίδρυση 2/11/2026)· κάθε Στοά: ημερομηνία ίδρυσης και λογότυπο/θυρεός
    app.connect_local()
    l = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('lodges').find((x) => x.number === '118'); }")
    assert l['name'] == 'ΑΤΛΑΣ' and l['orient'] == 'Πειραιώς' and l['founded_on'] == '2026-11-02' and l['provincial'] == 'ΕπΜΣτ. Πειραιώς & Νήσων Αρχ. Αιγαίου', l
    app.go('/lodges/edit/' + str(l['id']))
    app.page.wait_for_selector('#logo-up')
    assert app.page.input_value('[name="founded_on"]') == '2026-11-02'
    img = tmp_path / 'atlas.png'
    img.write_bytes(PNG)
    app.page.set_input_files('#logo-up', str(img))
    app.page.wait_for_selector('img.lodge-logo-big[src^="blob:"]')
    f = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const x = db.all('lodges').find((y) => y.number === '118'); return [x.logo_file, x.logo_name, db.hasFile(x.logo_file)]; }")
    assert f[0].startswith('lodges/logo-118-') and f[0].endswith('.png') and f[1] == 'atlas.png' and f[2], f
    app.go('/lodges?q=ΑΤΛΑΣ')
    app.page.wait_for_selector('img.lodge-logo[src^="blob:"]')
    assert 'Ίδρυση 02/11/2026' in app.text()


def test_menu_new_internal_regulation_approval(app):
    # Έγγραφα → «+ Έγκριση Εσωτερικού Κανονισμού»: νέα επιστολή από το ενεργό πρότυπο με αυτό το όνομα (όχι από αντίγραφο)
    app.connect_local()
    tid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); let id;
      await db.save('x', (tx) => { tx.insert('letter_templates', { name: 'Έγκριση Εσωτερικού Κανονισμού (αντίγραφο)', body: 'ΑΝΤΙΓΡΑΦΟ', active: 1 });
        id = tx.all('letter_templates').find((t) => t.name === 'Έγκριση Εσωτερικού Κανονισμού').id; });
      return id; }""")
    assert app.page.locator('.navdrop.letters .navdrop-menu a[href="#/letters/new?template=kanonismos"]').count() == 1
    app.go('/letters/new?template=kanonismos')
    app.page.wait_for_selector('.approval-app canvas')  # ανοίγει αμέσως το ΕΙΔΙΚΟ ΣΗΜΑ
    app.page.click('.approval-app .gprev-bar [data-no]')
    assert app.page.input_value('#tplSel') == str(tid)
    assert 'κανόνα 136' in app.page.input_value('[name="body"]') and 'ΑΝΤΙΓΡΑΦΟ' not in app.page.input_value('[name="body"]')


def test_declarations_report_delete_and_add(browser, base_url):
    # Αναφορά: «✕» διαγράφει μια δήλωση (ακύρωση στο Sheet) και «+ Προσθήκη δήλωσης…» καταχωρεί νέα για αξιωματικό του καταλόγου
    import json
    store = {'atlas_118': [{'officer': 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)', 'rank': 283}]}
    calls = []

    def api(route):
        b = json.loads(route.request.post_data or '{}')
        a = b.get('action')
        calls.append(b)
        if a == 'report':
            out = {'ok': b.get('key') == 'test-key', 'decisions': {}, 'data': store}
        elif a == 'cancel':
            n = len([o for i in b['meetings'] for o in store.get(i, []) if o['officer'] == b['officer']])
            for i in b['meetings']:
                store[i] = [o for o in store.get(i, []) if o['officer'] != b['officer']]
            out = {'ok': True, 'cancelled': n}
        elif a == 'submit':
            for i in b['meetings']:
                store.setdefault(i, []).append({'officer': b['officer'], 'rank': b.get('rank')})
            out = {'ok': True, 'added': 1, 'duplicates': 0}
        else:
            out = {'ok': True, 'decisions': {}}
        route.fulfill(json=out)

    page = browser.new_page()
    page.route('https://script.google.com/**', api)
    page.route('https://accounts.google.com/**', lambda r: r.abort())
    page.goto(base_url + 'declarations/#report')
    page.evaluate("document.getElementById('auth-alt').open = true")
    page.fill('#admin-pass', 'test-key')
    page.click('#auth-btn')
    row = page.locator('#report-table-body tr', has_text='ΑΤΛΑΣ')
    row.locator('.decl-del').wait_for()
    page.once('dialog', lambda d: d.accept())
    row.locator('.decl-del').click()
    page.wait_for_function("() => [...document.querySelectorAll('#report-table-body tr')].some((tr) => tr.textContent.includes('ΑΤΛΑΣ') && tr.textContent.includes('Δεν έχει δηλωθεί'))")
    assert store['atlas_118'] == [] and calls[-2]['action'] == 'cancel' and 'atlas_118' in calls[-2]['meetings']
    sel = page.locator('#report-table-body tr', has_text='ΑΤΛΑΣ').locator('.decl-add select')
    val = sel.locator('option').nth(1).get_attribute('value')
    sel.select_option(val)
    page.wait_for_function("() => [...document.querySelectorAll('#report-table-body tr')].some((tr) => tr.textContent.includes('ΑΤΛΑΣ') && tr.querySelector('.officer-list'))")
    assert [o['officer'] for o in store['atlas_118']] == [val] and [c for c in calls if c['action'] == 'submit'][0]['rank']
    page.emulate_media(media='print')
    assert not page.locator('.decl-del').first.is_visible() and not page.locator('.decl-add').first.is_visible()
    page.close()


def test_precedence_by_highest_office(app):
    # Προβάδισμα στις δηλώσεις: το ανώτατο αξίωμα κάθε αδελφού (Επετηρίδα + Μητρώο), όχι μόνο το τρέχον
    app.connect_local()
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const {publicOfficers} = await import('./modules/visits.js');
      await db.save('x', (tx) => {
        tx.insert('epeteirida', { aa: 10, active: 1, title: 'Μέγας Γραμματεύς', full_name: 'Πρώτογραφος Αλέξανδρος', rank: 'Πρώην Πρώτος Μέγας Επόπτης', decree_year: 2022, current: '' });
        tx.insert('epeteirida', { aa: 12, active: 1, title: 'Μέγας Γραμματεύς Εκπαιδεύσεως', full_name: 'Δευτερογράφος Βασίλειος', rank: 'Πρώην Επαρχιακός Μέγας Διδάσκαλος', decree_year: 2020, current: '' });
        tx.insert('epeteirida', { aa: 11, active: 1, title: 'Μέγας Καγκελάριος', full_name: 'Τριτογράφος Γεώργιος', rank: 'Μέγας Καγκελάριος', decree_year: 2025, current: '' });
      });
      const os = publicOfficers(), at = (n) => os.find((o) => o.name.startsWith(n));
      return { a: at('Πρώτογραφος'), b: at('Δευτερογράφος'), c: at('Τριτογράφος') }; }""")
    assert r['b']['rank'] < r['a']['rank'] < r['c']['rank'], r
    assert r['b']['highest'] == 'Πρώην Επαρχιακός Μέγας Διδάσκαλος' and r['a']['highest'] == 'Πρώην Πρώτος Μέγας Επόπτης' and 'highest' not in r['c']
    assert r['a']['title'] == 'Μέγας Γραμματεύς'


def test_public_officers_skip_deceased_members(app):
    # Αδελφός που απεβίωσε (Μητρώο: death_date) δεν εμφανίζεται στον δημόσιο κατάλογο αξιωματικών (officers.json / Πινάκιο Κέρκυρας)
    app.connect_local()
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const {publicOfficers} = await import('./modules/visits.js');
      await db.save('x', (tx) => {
        const a = tx.insert('member_registry', { surname: 'Ζωντανός', first_name: 'Πέτρος', active: 1 }).id;
        const b = tx.insert('member_registry', { surname: 'Μεταστάς', first_name: 'Παύλος', active: 0, death_date: '2026-12-05' }).id;
        tx.insert('epeteirida', { aa: 1, active: 1, title: 'Μέγας Οργανιστής', full_name: 'Μεταστάς Παύλος', member_id: b, decree_year: 2026, current: '' });
        tx.insert('epeteirida', { aa: 2, active: 1, title: 'Μέγας Σημαιοφόρος', full_name: 'Ζωντανός Πέτρος', member_id: a, decree_year: 2026, current: '' });
      });
      return publicOfficers().map((o) => o.name); }""")
    assert 'Ζωντανός Πέτρος' in r and 'Μεταστάς Παύλος' not in r, r


def test_approval_stamp_lodges_from_unified_catalog(app):
    # Ειδικό Σήμα Έγκρισης: οι Στοές από τον ενιαίο κατάλογο (και η νέα 118 ΑΤΛΑΣ)· οι 52, 62, 88, 109 εξαιρούνται
    app.connect_local()
    r = app.page.evaluate("""async () => { const {approvalLodges, approvalLodge} = await import('./modules/approval-stamp.js');
      const xs = approvalLodges(); return { n118: approvalLodge('118'), excl: xs.filter((l) => ['52', '62', '88', '109'].includes(l.number)).length, dup: xs.length - new Set(xs.map((l) => l.number)).size }; }""")
    assert r['excl'] == 0 and r['dup'] == 0, r
    l = r['n118']
    assert l['name'] == 'ΑΤΛΑΣ' and l['administration'] == 'ΕπΜΣτ.' and l['province'] == 'ΠΕΙΡΑΙΩΣ & ΑΡΧΙΠΕΛΑΓΟΥΣ ΑΙΓΑΙΟΥ' and l['seat'] == 'Πειραιάς' and l['kind'] == 'ΚΑΝΟΝΙΚΗ', l


def test_unified_representation_sync(app):
    # Μία πηγή εκπροσώπησης (visits.rep_id): νέα απόφαση της σελίδας Δηλώσεων περνά στην Επίσκεψη· μεταγενέστερη αλλαγή στην
    # εφαρμογή δεν πατιέται από την ίδια παλιά απόφαση· νεότερη απόφαση ξαναπερνά
    app.connect_local()
    import json as _j
    dec = {'text': 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)'}
    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        if b.get('action') == 'decisions':
            return route.fulfill(json={'ok': True, 'decisions': {'l31_20261030': dec['text']}})
        return route.fulfill(json={'ok': True})
    app.page.route('https://script.google.com/**', api)
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const {syncDeclDecisions} = await import('./modules/gm-decisions.js');
      let ids;
      await db.save('x', (tx) => { tx.replace('visits', []);
        const a = tx.insert('reps', { name: 'Χρήστος', surname: 'Διαβάτης', office: 'Βοηθός Μέγας Γραμματεύς', email: '', mobile: '' });
        const b = tx.insert('reps', { name: 'Στυλιανός', surname: 'Φασουλίδης', office: 'Πρόεδρος του Συμβουλίου Γενικών Υποθέσεων', email: '', mobile: '' });
        const v = tx.insert('visits', { visit_date: '2026-10-30', lodge: 'ΣΩΚΡΑΤΗΣ', lodge_number: '31', location: '', province: 'ΕπΜΣτ. Πειραιώς', rep_id: null, notes: '' });
        ids = { a: a.id, b: b.id, v: v.id }; });
      const out = [];
      out.push(await syncDeclDecisions(true), db.get('visits', ids.v).rep_id === ids.a);
      await db.save('y', (tx) => tx.update('visits', ids.v, { rep_id: ids.b }));
      out.push(await syncDeclDecisions(true), db.get('visits', ids.v).rep_id === ids.b);
      return out; }""")
    assert r == [1, True, 0, True], r
    dec['text'] = 'Ο Μέγας Διδάσκαλος (αυτοπροσώπως)'
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const {syncDeclDecisions} = await import('./modules/gm-decisions.js');
      await db.save('g', (tx) => tx.insert('reps', { name: 'Ιωάννης', surname: 'Μπενετάτος', office: 'Μέγας Διδάσκαλος', email: '', mobile: '' }));
      const n = await syncDeclDecisions(true), v = db.all('visits')[0]; return [n, db.get('reps', v.rep_id).surname, v.decl_decision]; }""")
    assert r == [1, 'Μπενετάτος', 'Ο Μέγας Διδάσκαλος (αυτοπροσώπως)'], r


def test_declarations_decision_shows_programme_rep(browser, base_url):
    # Σελίδα Δηλώσεων: όταν το Πρόγραμμα (Επισκέψεις) έχει ήδη εκπρόσωπο, η «Απόφαση Μ.Δ.» δείχνει αυτόν (όχι «Χωρίς απόφαση»)
    import json
    def api(route):
        b = json.loads(route.request.post_data or '{}')
        if b.get('action') == 'report':
            return route.fulfill(json={'ok': b.get('key') == 'test-key', 'decisions': {}, 'data': {}})
        return route.fulfill(json={'ok': True, 'decisions': {}})
    page = browser.new_page()
    page.route('https://script.google.com/**', api)
    page.route('https://accounts.google.com/**', lambda r: r.abort())
    page.route('**/programme/programme.json*', lambda r: r.fulfill(json={'rows': [{'date': '2026-11-02', 'no': '118', 'lodge': 'ΑΤΛΑΣ', 'rep': 'Λίαν Σεβάσμιος Αδ. Χρήστος Διαβάτης, Βοηθός Μέγας Γραμματεύς'}]}))
    page.goto(base_url + 'declarations/#report')
    page.evaluate("document.getElementById('auth-alt').open = true")
    page.fill('#admin-pass', 'test-key')
    page.click('#auth-btn')
    row = page.locator('#report-table-body tr', has_text='ΑΤΛΑΣ')
    row.locator('.decide-select').wait_for()
    assert 'Καταχωρημένος στο πρόγραμμα' in row.inner_text()
    v = row.locator('.decide-select').input_value()
    assert v.startswith('Διαβάτης Χρήστος') and 'Βοηθός Μέγας Γραμματεύς' in v, v
    page.close()


def test_declarations_tick_picks_representative(browser, base_url):
    # ✓ δίπλα σε κάθε δήλωση: ορίζει τον αξιωματικό ως εκπρόσωπο του Μ.Δ. (όπως η λίστα «Απόφαση Μ.Δ.»)
    import json
    decided = {}
    def api(route):
        b = json.loads(route.request.post_data or '{}')
        a = b.get('action')
        if a == 'report':
            out = {'ok': b.get('key') == 'test-key', 'decisions': decided, 'data': {'atlas_118': [{'officer': 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)', 'rank': 283}]}}
        elif a == 'decide':
            decided[b['meeting']] = b['representative']; out = {'ok': True, 'decisions': decided}
        else:
            out = {'ok': True, 'decisions': decided}
        route.fulfill(json=out)
    page = browser.new_page()
    page.route('https://script.google.com/**', api)
    page.route('https://accounts.google.com/**', lambda r: r.abort())
    page.goto(base_url + 'declarations/#report')
    page.evaluate("document.getElementById('auth-alt').open = true")
    page.fill('#admin-pass', 'test-key')
    page.click('#auth-btn')
    row = page.locator('#report-table-body tr', has_text='ΑΤΛΑΣ')
    row.locator('.decl-pick').click()
    page.wait_for_selector('.decide-state.ok')
    assert decided == {'atlas_118': 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)'}
    assert row.locator('.decide-select').input_value() == 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)'
    assert row.locator('.decl-pick.on').inner_text() == '✓ Εκπρόσωπος'
    page.close()


def test_approval_stamp_draws_lodge_logo(app, tmp_path):
    # Ειδικό Σήμα Έγκρισης: ο θυρεός της Στοάς (κατάλογος Στοών) γεμίζει το κενό αριστερά από τον Μεγάλο Γραμματέα, κάτω από το «Αθήνα»
    app.connect_local()
    l = app.page.evaluate("async () => (await import('./core/store.js')).db.all('lodges').find((x) => x.number === '118')")
    app.go('/lodges/edit/' + str(l['id']))
    app.page.wait_for_selector('#logo-up')
    img = tmp_path / 'atlas.png'
    img.write_bytes(PNG)
    app.page.set_input_files('#logo-up', str(img))
    app.page.wait_for_selector('img.lodge-logo-big[src^="blob:"]')
    r = app.page.evaluate("""async () => { const {drawApproval, approvalLodge} = await import('./modules/approval-stamp.js');
      const {dfileUrl} = await import('./core/paper.js'); const {db} = await import('./core/store.js');
      const u = await dfileUrl(db.all('lodges').find((x) => x.number === '118').logo_file);
      const logo = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
      const px = (logoImg) => { const c = drawApproval(document.createElement('canvas'), { protocol: '1', date: '2026-11-02', lodge: approvalLodge('118') }, { logo: logoImg });
        return Array.from(c.getContext('2d').getImageData(265, 458, 1, 1).data).slice(0, 3); };
      const c = drawApproval(document.createElement('canvas'), { protocol: '1', date: '2026-11-02', lodge: approvalLodge('118') }, { logo });
      const at = (x, y) => Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data).slice(0, 3);
      return { without: px(null), with: px(logo), top: at(265, 325), corner: at(108, 325), outside: at(100, 458), below: at(265, 640) }; }""")
    assert r['without'] == [255, 255, 255] and r['with'] != [255, 255, 255], r
    # ολόκληρος (fit): τετράγωνος θυρεός → πλήρες ύψος του πλαισίου, κενό στα πλάγια, τίποτα έξω από το πλαίσιο
    assert r['top'] != [255, 255, 255] and r['corner'] == [255, 255, 255] and r['outside'] == [255, 255, 255] and r['below'] == [255, 255, 255], r
    # το παράθυρο του σήματος φορτώνει τον θυρεό της επιλεγμένης Στοάς
    app.go('/letters/new')
    app.page.wait_for_selector('#tplSel')
    app.page.evaluate("async () => { const {openApprovalStamp} = await import('./modules/approval-stamp.js'); openApprovalStamp({ protocol: '5', date: '2026-11-02', lodge: '118' }); }")
    app.page.wait_for_selector('.approval-app canvas')
    app.page.wait_for_function("() => { const c = document.querySelector('.approval-app canvas'); const d = c.getContext('2d').getImageData(265, 458, 1, 1).data; return d[0] !== 255 || d[1] !== 255 || d[2] !== 255; }")


def test_declarations_hide_completed_visits(browser, base_url):
    # Αναφορά Δηλώσεων = εκκρεμότητες: η Επίσκεψη με εκπρόσωπο, email ενημέρωσης και πρωτόκολλο («done» στο Πρόγραμμα) δεν εμφανίζεται
    import json
    def api(route):
        b = json.loads(route.request.post_data or '{}')
        if b.get('action') == 'report':
            return route.fulfill(json={'ok': b.get('key') == 'test-key', 'decisions': {}, 'data': {}})
        return route.fulfill(json={'ok': True, 'decisions': {}})
    page = browser.new_page()
    page.route('https://script.google.com/**', api)
    page.route('https://accounts.google.com/**', lambda r: r.abort())
    page.route('**/programme/programme.json*', lambda r: r.fulfill(json={'rows': [
        {'date': '2026-11-02', 'no': '118', 'lodge': 'ΑΤΛΑΣ', 'rep': 'Λίαν Σεβάσμιος Αδ. Χρήστος Διαβάτης, Βοηθός Μέγας Γραμματεύς', 'protocol': '20600', 'done': 1},
        {'date': '2026-11-02', 'no': '104', 'lodge': 'ΑΚΡΟΠΟΛΙΣ', 'rep': 'Λίαν Σεβάσμιος Αδ. Χρήστος Διαβάτης, Βοηθός Μέγας Γραμματεύς', 'protocol': '', 'need': ['notify', 'protocol']}]}))
    page.goto(base_url + 'declarations/#report')
    page.evaluate("document.getElementById('auth-alt').open = true")
    page.fill('#admin-pass', 'test-key')
    page.click('#auth-btn')
    page.locator('#report-table-body tr', has_text='ΑΚΡΟΠΟΛΙΣ').wait_for()
    assert page.locator('#report-table-body tr', has_text='ΑΤΛΑΣ').count() == 0
    assert '1 ολοκληρωμένες' in page.inner_text('#rep-stats')
    assert 'Εκκρεμεί: email ενημέρωσης · επιστολή με αριθμό πρωτοκόλλου' in page.locator('#report-table-body tr', has_text='ΑΚΡΟΠΟΛΙΣ').inner_text()
    # η φόρμα των αξιωματικών δεν δείχνει Εργασίες με ήδη καταχωρημένο εκπρόσωπο στο Πρόγραμμα
    page.goto(base_url + 'declarations/#form')
    page.wait_for_selector('#assigned-note:not([hidden])')
    assert not page.locator('.meeting-card', has_text='ΑΤΛΑΣ').is_visible() and not page.locator('.meeting-card', has_text='ΑΚΡΟΠΟΛΙΣ').is_visible()
    assert page.locator('.meeting-card', has_text='ΤΡΙΠΤΟΛΕΜΟΣ').is_visible() and '2 Εργασίες' in page.inner_text('#assigned-note')
    page.close()


def test_programme_marks_completed_visits(app):
    # programme.json: «done» μόνο με εκπρόσωπο + email ενημέρωσης + πρωτόκολλο
    app.connect_local()
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const {publicProgramme} = await import('./modules/visits.js');
      await db.save('x', (tx) => { tx.replace('visits', []);
        const a = tx.insert('reps', { name: 'Χρήστος', surname: 'Διαβάτης', office: 'Βοηθός Μέγας Γραμματεύς', email: '', mobile: '' });
        tx.insert('visits', { visit_date: '2099-10-30', lodge: 'ΣΩΚΡΑΤΗΣ', lodge_number: '31', province: '', rep_id: a.id, rep_notified_at: '2099-10-01', rep_notified_date: '2099-10-30', rep_notified_rep: a.id });
        tx.insert('visits', { visit_date: '2099-10-31', lodge: 'ΑΤΛΑΣ', lodge_number: '118', province: '', rep_id: a.id }); });
      const before = publicProgramme().rows.map((x) => [x.no, !!x.done]);
      await db.save('y', (tx) => { for (const v of tx.all('visits')) tx.insert('letters', { subject: 'Επίσκεψη', body: '', status: 'ready', protocol_seq: 20600 + v.id, protocol_no: String(20600 + v.id), visit_id: v.id }); });
      return [before, publicProgramme().rows.map((x) => [x.no, !!x.done, !!x.protocol]), publicProgramme().rows[1].need]; }""")
    assert r[0] == [['31', False], ['118', False]], r
    assert r[1] == [['31', True, True], ['118', True, True]] and r[2] is None, r  # εκπρόσωπος + επιστολή με πρωτόκολλο = ολοκληρωμένη
    # η επιστολή της 118 σημειώνεται «σταλμένη» από τη σελίδα της → ολοκληρωμένη και η Επίσκεψη «ενημερώθηκε»
    lid = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const v = db.all('visits')[1]; return db.all('letters').find((l) => l.visit_id === v.id).id; }")
    app.go(f'/letters/{lid}')
    app.page.click('[data-act=markSent]')
    app.page.wait_for_selector('text=Στάλθηκε με email')
    r = app.page.evaluate("async () => { const {publicProgramme} = await import('./modules/visits.js'); const {db} = await import('./core/store.js'); return [publicProgramme().rows.map((x) => !!x.done), !!db.all('visits')[1].prov_notified_at]; }")
    assert r == [[True, True], True], r


def test_lodge_portal_admin_login_otp_and_google(app):
    # Πύλη: σύνδεση διαχειριστή χωρίς κλειδί — κωδικός μιας χρήσης στο email· ο super admin απευθείας με Google
    import json as _j
    app.connect_local()
    API = 'https://script.google.com/macros/s/TESTOTP/exec'
    calls = []

    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        calls.append(b)
        a = b.get('action')
        if a == 'admin_otp_send': return route.fulfill(json={'ok': True, 'sent': True})
        if a == 'admin_otp_verify':
            ok = b.get('code') == '123456'
            return route.fulfill(json={'ok': True, 'session': 's' * 40, 'email': b['email'], 'role': 'admin', 'expires_in': 21600} if ok else {'ok': False, 'error': 'otp_wrong'})
        if a == 'admin_google':
            return route.fulfill(json={'ok': True, 'session': 'g' * 40, 'email': 'super@example.com', 'role': 'super', 'expires_in': 21600} if b.get('access_token') == 'g-token' else {'ok': False, 'error': 'admin_unauthorized'})
        if a == 'admin_status':
            ok = b.get('session') in ('s' * 40, 'g' * 40)
            return route.fulfill(json={'ok': True, 'version': 2, 'lodges': 0, 'who': 'x'} if ok else {'ok': False, 'error': 'admin_unauthorized'})
        return route.fulfill(json={'ok': True, 'changes': [], 'written': 0, 'skipped': []})
    app.page.route(API, api)
    app.page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_FAKE, content_type='text/javascript'))
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => tx.setting('google_client_id', 'test.apps.googleusercontent.com')); }")
    app.go('/lodge-portal')
    # λάθος τιμή (όνομα αποθετηρίου) → σαφές μήνυμα
    app.page.fill('#pcfg [name=url]', 'webappngdsib/nglg-grammateia-data')
    app.page.click('#pcfg button.primary')
    app.page.wait_for_selector('text=όχι όνομα αποθετηρίου')
    app.page.fill('#pcfg [name=url]', API)
    app.page.click('#pcfg button.primary')
    app.page.wait_for_selector('#padm')
    assert 'δεν έχετε συνδεθεί' in app.text('#padm')
    app.page.fill('#otpEmail', 'gs@example.com')
    app.page.click('[data-act=otpSend]')
    app.page.wait_for_selector('text=στάλθηκε κωδικός')
    app.page.fill('#otpCode', '000000')
    app.page.click('[data-act=otpVerify]')
    app.page.wait_for_selector('text=Λάθος κωδικός')
    app.page.fill('#otpCode', '123456')
    app.page.click('[data-act=otpVerify]')
    app.page.wait_for_selector('text=Συνδεθήκατε ως gs@example.com')
    assert '✓ gs@example.com (διαχειριστής)' in app.text('#padm')
    app.page.evaluate("document.querySelector('#pcfg').closest('details').open = true")
    app.page.click('[data-act=test]')
    app.page.wait_for_selector('text=Η Πύλη απαντά')
    assert calls[-1]['action'] == 'admin_status' and calls[-1]['session'] == 's' * 40
    # το session δεν γράφεται στα δεδομένα
    st = app.page.evaluate("async () => JSON.stringify((await import('./core/store.js')).db.settings)")
    assert 's' * 40 not in st
    app.page.click('[data-act=logout]')
    app.page.wait_for_selector('[data-act=glogin]')
    app.page.click('[data-act=glogin]')
    app.page.wait_for_selector('text=Συνδεθήκατε ως super@example.com')
    assert 'super admin' in app.text('#padm')


def test_lodge_portal_secretary_emails_manual_and_bulk(app):
    # Πύλη: email Γραμματέα ανά Στοά — χειρόγραφα στη στήλη «Email» και μαζικά με επικόλληση (αριθμός/όνομα Στοάς · email · Γραμματέας)
    app.connect_local()
    app.go('/lodge-portal')
    app.page.wait_for_selector('input.secmail')
    l2 = app.page.evaluate("async () => (await import('./core/store.js')).db.all('lodges').find((x) => x.number === '2').id")
    inp = app.page.locator(f'input.secmail[data-id="{l2}"]')
    inp.fill('akropolis.gr@example.com')
    inp.press('Tab')
    app.page.wait_for_selector('input.secmail.saved')
    app.page.evaluate("document.getElementById('secbulk').open = true")
    app.page.fill('#secPaste', 'Αριθμός\tEmail Γραμματέα\tΓραμματέας\n118\tAtlas.Gr@Example.com\tΔοκιμαστής Γεώργιος\nΠΑΡΘΕΝΩΝ;parthenon@example.com\n999\tx@example.com\nάσχετη γραμμή')
    app.page.click('[data-act=secPreview]')
    app.page.wait_for_selector('#secPrev table')
    prev = app.text('#secPrev')
    assert 'atlas.gr@example.com' in prev and 'Δοκιμαστής Γεώργιος' in prev and 'parthenon@example.com' in prev and 'Δεν αναγνωρίστηκαν (2)' in prev, prev
    app.page.on('dialog', lambda d: d.accept())
    app.page.click('[data-act=secSave]')
    app.page.wait_for_selector('text=Καταχωρίστηκαν τα email Γραμματέων σε 2 Στοές')
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const g = (n) => db.all('lodges').find((x) => x.number === n);
      return [g('2').secretary_email, g('118').secretary_email, g('118').secretary, g('3').secretary_email]; }""")
    assert r == ['akropolis.gr@example.com', 'atlas.gr@example.com', 'Δοκιμαστής Γεώργιος', 'parthenon@example.com'], r
    assert '3 με email Γραμματέα' in app.page.locator('h2').first.inner_text()


def test_member_deregistered_in_one_lodge_active_elsewhere(app):
    # Μέλη Στοάς: όποιος είναι διαγραμμένος από τη Στοά φαίνεται ⛔ εκεί, και ✓ τακτικό μέλος ΕΜΣτΕ σε άλλη Στοά (λίστα και Κάρτα Μέλους)
    app.connect_local()
    add_member(app, surname='Διπλοστοΐτης', first='Νικόλαος', email='dp@example.com', mobile='6944000091', lodges='ΘΕΜΙΣΤΟΚΛΗΣ | 96 | ΔΙΑΓΡΑΦΕΝ\nΑΚΡΟΠΟΛΙΣ | 2 | 1. ΤΑΚΤΙΚΟ')
    app.go('/members?field=lodge&q=' + '96 · ΘΕΜΙΣΤΟΚΛΗΣ')
    app.page.wait_for_selector('.mdereg')
    t = app.text('.mdereg')
    assert 'Διαγραμμένος από τη Στοά ΘΕΜΙΣΤΟΚΛΗΣ 96' in t and 'Μέλος ΕΜΣτΕ — Στοά ΑΚΡΟΠΟΛΙΣ 2 (Τακτικό μέλος)' in t, t
    assert app.page.locator('s.mdereg-l').count() == 1
    # σε άλλη Στοά (όπου είναι ενεργός) δεν εμφανίζεται η σημείωση
    app.go('/members?field=lodge&q=' + '2 · ΑΚΡΟΠΟΛΙΣ')
    app.page.wait_for_selector('text=Διπλοστοΐτης')
    assert app.page.locator('.mdereg').count() == 0 and app.page.locator('s.mdereg-l').count() == 1
    mid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((x) => x.surname === 'Διπλοστοΐτης').id")
    app.go(f'/members/card?ids={mid}')
    app.page.wait_for_selector('.mc-dereg-note')
    assert 'Διαγραμμένος από: ΘΕΜΙΣΤΟΚΛΗΣ 96' in app.text('.mc-dereg-note') and 'ΑΚΡΟΠΟΛΙΣ 2' in app.text('.mc-dereg-note')


def test_lodge_search_summary_and_lodge_archive(app):
    # Αναζήτηση ανά Στοά: ενεργά μέλη, ενεργός Γραμματέας, email Στοάς· «Αρχείο Στοών» με Excel/PDF
    app.connect_local()
    add_member(app, surname='Ενεργός', first='Πέτρος', email='en@example.com', mobile='6944000092', lodges='ΘΕΜΙΣΤΟΚΛΗΣ | 96 | 1. ΤΑΚΤΙΚΟ')
    add_member(app, surname='Φευγάτος', first='Ιωάννης', email='fv@example.com', mobile='6944000093', lodges='ΘΕΜΙΣΤΟΚΛΗΣ | 96 | ΔΙΑΓΡΑΦΕΝ')
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const l = db.all('lodges').find((x) => x.number === '96');
      await db.save('t', (tx) => tx.update('lodges', l.id, { email: 'lodge96@example.com', secretary: 'Ενεργός Πέτρος', secretary_email: 'sec96@example.com' })); }""")
    app.go('/members?field=lodge&q=' + '96 · ΘΕΜΙΣΤΟΚΛΗΣ')
    app.page.wait_for_selector('.msl-active')
    t = app.text('.msresult')
    assert 'Βρέθηκαν 2 μέλη' in t and 'ενεργά μέλη: 1' in t, t
    assert 'Ενεργός Γραμματέας: Πέτρος Ενεργός' in t and 'sec96@example.com' in t and 'Email Στοάς: lodge96@example.com' in t, t
    # ο Γραμματέας συνδέεται με το μέλος του Μητρώου: σήμα αξιώματος στη λίστα και κάρτα αξιωμάτων στο μέλος
    assert app.page.locator('a.moff:has-text("Γραμματέας 96")').count() == 1
    app.page.locator('a.moff:has-text("Γραμματέας 96")').first.click()
    app.page.wait_for_selector('h1')
    mid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((x) => x.surname === 'Ενεργός').id")
    app.go(f'/members/{mid}')
    app.page.wait_for_selector('.moffices')
    assert 'Γραμματέας Στοάς ΘΕΜΙΣΤΟΚΛΗΣ 96' in app.text('.moffices'), app.text('.moffices')
    # ΕπΜΔ: όνομα στην Επαρχία → μέλος του Μητρώου (email από το Μητρώο, μία πηγή)
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const {provinceRoles} = await import('./modules/provinces.js');
      const p = db.all('grand_lodges').find((x) => x.short === 'ΕπΜΣτ. Αθηνών');
      await db.save('t', (tx) => tx.update('grand_lodges', p.id, { master_name: 'Ενεργός Πέτρος', master_email: '' }));
      const [gm] = provinceRoles(db.get('grand_lodges', p.id)); return [gm.member_id, gm.email, gm.name]; }""")
    assert r == [mid, 'en@example.com', 'Πέτρος Ενεργός'], r
    # Αρχείο Στοών (υπομενού Μητρώου)
    assert app.page.locator('#mainnav a[href="#/members/lodges"]').count() == 1
    app.go('/members/lodges')
    app.page.wait_for_selector('#labody tr')
    app.page.fill('#laq', 'lodge96')
    app.page.wait_for_function("document.querySelectorAll('#labody tr').length === 1")
    row = app.text('#labody')
    assert '96' in row and 'ΘΕΜΙΣΤΟΚΛΗΣ' in row and 'lodge96@example.com' in row and 'Πέτρος Ενεργός' in row and 'sec96@example.com' in row, row
    assert app.page.locator('#lapbody tr').count() >= 6 and 'ΕπΜΣτ. Αθηνών' in app.text('#lapbody')
    with app.page.expect_download() as d:
        app.page.click('[data-act=xlsx]')
    assert d.value.suggested_filename.startswith('ARXEIO_STOON_') and d.value.suggested_filename.endswith('.xlsx')
    with app.page.expect_download(timeout=60000) as d:
        app.page.click('[data-act=pdf]')
    assert d.value.suggested_filename.endswith('.pdf')


def test_treasury_fees_by_member_lodge_province_and_scope(app):
    # Ταμείο: τακτικό 200 € στη Στοά 1ης συνδρομής, +20 € ανά επιπλέον Στοά (10 € στις ειδικές), Επίτιμο/Ομότιμο 0 €,
    # όχι οι διαγραμμένοι· σύνολα ανά μέλος / Στοά / Επαρχία· προβολή ως email Γραμματέα Στοάς ή Επαρχιακής Γραμματείας
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => {
        const m = (sn) => tx.insert('member_registry', { surname: sn, first_name: 'Δοκιμή', active: 1 }).id;
        const ml = (id, no, name, status, capacity, fee_rank, seq) => tx.insert('member_lodges', { member_id: id, lodge_number: no, lodge_name: name, member_status: status, capacity, fee_rank, seq });
        const a = m('Ταμείοαλφα'), b = m('Ταμείοβήτα'), c = m('Ταμείογάμμα'), d = m('Ταμείοδέλτα');
        ml(a, '2', 'ΑΚΡΟΠΟΛΙΣ', '1. ΤΑΚΤΙΚΟ', 'Τακτικό', 1, 1); ml(a, '3', 'ΠΑΡΘΕΝΩΝ', '1. ΤΑΚΤΙΚΟ', 'Τακτικό', 2, 2);
        ml(b, '2', 'ΑΚΡΟΠΟΛΙΣ', 'ΕΠΙΤΙΜΟ', 'Επίτιμο', '', 1);
        ml(c, '2', 'ΑΚΡΟΠΟΛΙΣ', 'ΔΙΑΓΡΑΦΕΝ', 'Τακτικό', 1, 1); ml(c, '3', 'ΠΑΡΘΕΝΩΝ', '1. ΤΑΚΤΙΚΟ', '', '', 2);
        ml(d, '3', 'ΠΑΡΘΕΝΩΝ', '1. ΤΑΚΤΙΚΟ', 'Ομότιμο', 1, 1);
        tx.update('lodges', tx.all('lodges').find((l) => l.number === '2').id, { secretary_email: 'grammateas2@example.com' });
      }); }""")
    r = app.page.evaluate("""async () => { const t = await import('./modules/treasury.js'); const {db} = await import('./core/store.js');
      const own = (n) => t.feeLines().filter((x) => x.m.surname.startsWith('Ταμείο') && x.lodge_no === n);
      const per = (sn) => t.feeLines().filter((x) => x.m.surname === sn).reduce((s, x) => s + x.amount, 0);
      return { a: per('Ταμείοαλφα'), b: per('Ταμείοβήτα'), c: per('Ταμείογάμμα'), d: per('Ταμείοδέλτα'), l2: own('2').reduce((s, x) => s + x.amount, 0), l3: own('3').reduce((s, x) => s + x.amount, 0),
        cNote: t.feeLines().find((x) => x.m.surname === 'Ταμείογάμμα').note }; }""")
    assert r['a'] == 220 and r['b'] == 0 and r['c'] == 200 and r['d'] == 0, r
    assert r['l2'] == 200 and r['l3'] == 220 and 'υποτίθεται' in r['cNote'], r
    # ειδική Στοά 3: η επιπλέον εισφορά 10 €
    app.go('/treasury/settings')
    app.page.fill('[name=fee_special_lodges]', '3')
    app.page.click('#treS button.primary')
    app.page.wait_for_selector('text=Οι ρυθμίσεις του Ταμείου αποθηκεύτηκαν')
    assert app.page.evaluate("async () => (await import('./modules/treasury.js')).feeLines().filter((x) => x.m.surname === 'Ταμείοαλφα').map((x) => x.amount)") == [200, 10]
    t = app.text()
    assert 'Σύνολο εισφορών' in t and 'Ανά Επαρχία' in t and 'ΕπΜΣτ. Αθηνών' in t
    # αναζήτηση μελών ανά Στοά: σύνολο εισφορών της Στοάς
    app.go('/members?field=lodge&q=' + '3 · ΠΑΡΘΕΝΩΝ')
    app.page.wait_for_selector('.tre-lodge')
    assert 'Εισφορές Στοάς ΠΑΡΘΕΝΩΝ 3: 210 €' in app.text('.tre-lodge'), app.text('.tre-lodge')
    # προβολή ως email Γραμματέα της Στοάς 2: μόνο η Στοά του
    app.go('/treasury/lodges?as=grammateas2@example.com')
    app.page.wait_for_selector('text=Προβολή ως')
    rows = app.page.locator('table tbody tr:not(.stack-head)').all_inner_texts()
    assert len(rows) == 1 and 'ΑΚΡΟΠΟΛΙΣ' in rows[0], rows
    # Επαρχιακή Γραμματεία Αθηνών: μόνο Στοές της Επαρχίας
    app.go('/treasury/lodges?as=athens.secretary@nglgreece.gr')
    app.page.wait_for_selector('text=Προβολή ως')
    rows = app.page.locator('table tbody tr:not(.stack-head)').all_inner_texts()
    assert rows and all('ΕπΜΣτ. Αθηνών' in x for x in rows) and not any('ΠΑΡΘΕΝΩΝ' in x for x in rows), rows
    app.go('/treasury/members?lodge=3')
    app.page.wait_for_selector('text=Ταμείοαλφα')
    assert 'Ταμείογάμμα' in app.text() and 'Ταμείοβήτα' not in app.text()


def test_visits_one_page_pdf_report(app):
    # Επισκέψεις: «⬇ PDF (1 σελίδα)» — Στοές και ημερομηνίες κατά σειρά με τον εκπρόσωπο· κεφαλίδα ΕΜΣτΕ / ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ, υπογραφή Μεγάλου Γραμματέα
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []);
        const a = tx.insert('reps', { name: 'Χρήστος', surname: 'Διαβάτης', office: 'Βοηθός Μέγας Γραμματεύς', email: '', mobile: '' });
        tx.insert('visits', { visit_date: '2099-11-20', lodge: 'ΟΜΗΡΟΣ', lodge_number: '59', province: 'ΕπΜΣτ. Αθηνών', rep_id: null });
        tx.insert('visits', { visit_date: '2099-11-02', lodge: 'ΑΤΛΑΣ', lodge_number: '118', province: 'ΕπΜΣτ. Πειραιώς & Νήσων Αρχ. Αιγαίου', rep_id: a.id });
        tx.insert('visits', { visit_date: '2099-11-02', lodge: 'ΑΚΡΟΠΟΛΙΣ', lodge_number: '104', province: 'ΕπΜΣτ. Αθηνών', rep_id: -1 }); }); }""")
    html = app.page.evaluate("async () => { const {visitsListPaper} = await import('./modules/visits.js'); const {db} = await import('./core/store.js'); return visitsListPaper(db.all('visits')); }")
    i1, i2, i3 = html.index('ΑΚΡΟΠΟΛΙΣ'), html.index('ΑΤΛΑΣ'), html.index('ΟΜΗΡΟΣ')
    assert i1 < i2 < i3  # κατά ημερομηνία, μετά αριθμό Στοάς
    assert 'ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ' in html and 'Πσεβ. Αδ. Δημήτριος Σκιαδόπουλος' in html and 'Ο Μέγας Γραμματεύς' in html
    assert 'Διαβάτης' in html and 'ΟΥΔΕΙΣ' in html and 'χωρίς εκπρόσωπο' in html
    app.go('/visits?past=1')
    with app.page.expect_download() as dl:
        app.page.click('[data-act=listPdf]')
    assert dl.value.suggested_filename.startswith('EPISKEPSEIS-MD_') and Path(dl.value.path()).read_bytes()[:4] == b'%PDF'
    import os
    if os.environ.get('SAVE_PDF'): dl.value.save_as(os.environ['SAVE_PDF'])
    assert app.page.locator('.vlist-render').count() == 0


def test_province_secretaries_public_page(browser, base_url):
    # Δημόσια σελίδα secretaries/: email Επαρχίας → κωδικός → μόνο οι Στοές της → email Στοάς + Γραμματέας + κινητό → έλεγχος Μητρώου
    import json
    API = 'https://script.google.com/macros/s/TESTPROV/exec'
    calls = []
    lodges = [{'number': '16', 'name': 'ΕΝΩΣΙΣ', 'lodge_email': '', 'secretary_first': '', 'secretary_last': '', 'secretary_mobile': '', 'check': {'status': 'empty'}}]

    def api(route):
        b = json.loads(route.request.post_data or '{}')
        calls.append(b)
        a = b.get('action')
        if a == 'prov_otp_send':
            return route.fulfill(json={'ok': True, 'sent': True})
        if a == 'prov_otp_verify':
            return route.fulfill(json={'ok': True, 'session': 'p' * 40, 'email': b['email'], 'provinces': [{'short': 'ΕπΜΣτ. Ιονίων Νήσων', 'title': 'Επαρχιακή Μεγάλη Στοά Ιονίων Νήσων', 'lodges': lodges}]} if b.get('code') == '654321' else {'ok': False, 'error': 'otp_wrong'})
        if a == 'prov_save':
            assert b['session'] == 'p' * 40
            return route.fulfill(json={'ok': True, 'lodge': {**lodges[0], 'lodge_email': b['lodge_email'].lower(), 'secretary_last': b['secretary_last'], 'check': {'status': 'found', 'name': 'Ζαχαρίου Πέτρος', 'mm': 0}}})
        return route.fulfill(json={'ok': False, 'error': 'unknown_action'})
    page = browser.new_page()
    page.route('**/lodge/portal.json*', lambda r: r.fulfill(json={'api_url': API, 'lodges': []}))
    page.route(API, api)
    page.goto(base_url + 'secretaries/')
    assert 'ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ' in page.inner_text('header')
    page.fill('#email', 'ionian@example.com')
    page.click('#send')
    page.wait_for_selector('#step2:not([hidden])')
    page.fill('#code', '111111')
    page.click('#verify')
    page.wait_for_selector('text=Λάθος κωδικός')
    page.fill('#code', '654321')
    page.click('#verify')
    page.wait_for_selector('.lodge[data-no="16"]')
    assert 'Ιονίων Νήσων' in page.inner_text('#provs') and page.locator('.lodge').count() == 1
    box = page.locator('.lodge[data-no="16"]')
    box.locator('[data-k=lodge_email]').fill('Enosis16@Example.com')
    box.locator('[data-k=secretary_last]').fill('Ζαχαρίου')
    box.locator('[data-k=secretary_first]').fill('Πέτρος')
    box.locator('[data-k=secretary_mobile]').fill('6900000016')
    box.locator('[data-save]').click()
    page.wait_for_selector('text=✓ Αποθηκεύτηκε')
    t = box.inner_text()
    assert '✓ Μέλος της Στοάς' in t and 'Χωρίς Δίπλωμα Διδασκάλου' in t, t
    assert calls[-1]['lodge'] == '16' and calls[-1]['secretary_mobile'] == '6900000016'
    # επαναφόρτωση: η σύνδεση μένει στην καρτέλα (prov_load)
    page.close()


def test_province_secretaries_app_sync(app):
    # Εφαρμογή (Μητρώο → Γραμματείς Στοών): δημοσίευση Επαρχιών/Στοών/μελών, λήψη αλλαγών → κατάλογος Στοών, έλεγχος μέλους/Διπλώματος
    import json as _j
    app.connect_local()
    add_member(app, surname='Ζαχαρίου', first='Πέτρος', email='z@example.com', mobile='6944000016', lodges='ΕΝΩΣΙΣ | 16 | 1. ΤΑΚΤΙΚΟ')
    API = 'https://script.google.com/macros/s/TESTSEC/exec'
    pushed, changes = [], [{'id': 'p16-1', 'at': '2026-10-28T10:00:00Z', 'by': 'ionian@example.com', 'lodge': '16', 'lodge_name': 'ΕΝΩΣΙΣ',
        'values': {'lodge_email': 'enosis16@example.com', 'secretary_first': 'Πέτρος', 'secretary_last': 'Ζαχαρίου', 'secretary_mobile': '6900000016'}, 'check': {'status': 'found'}}]

    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        a = b.get('action')
        if a == 'admin_prov_push':
            pushed.append(b['provinces']); return route.fulfill(json={'ok': True, 'provinces': len(b['provinces']), 'lodges': sum(len(p['lodges']) for p in b['provinces']), 'pending': 0})
        if a == 'admin_prov_pull': return route.fulfill(json={'ok': True, 'changes': changes})
        if a == 'admin_prov_ack': changes.clear(); return route.fulfill(json={'ok': True, 'left': 0})
        return route.fulfill(json={'ok': True, 'changes': [], 'written': 0, 'skipped': []})
    app.page.route(API, api)
    app.page.evaluate(f"""async () => {{ const {{db}} = await import('./core/store.js'); await db.save('x', (tx) => {{ tx.setting('lodge_portal_url', '{API}'); tx.setting('lodge_portal_key', 'k'); }}); }}""")
    app.go('/lodge-secretaries')
    app.page.wait_for_selector('[data-act=sync]')
    app.page.click('[data-act=sync]')
    app.page.wait_for_selector('text=Ενημερώθηκαν 1 Στοές από τις Επαρχίες')
    l = app.page.evaluate("async () => (await import('./core/store.js')).db.all('lodges').find((x) => x.number === '16')")
    assert l['email'] == 'enosis16@example.com' and l['secretary'] == 'Ζαχαρίου Πέτρος' and l['secretary_mobile'] == '6900000016', l
    row = app.page.locator('tr', has_text='enosis16@example.com')
    assert '✓ μέλος' in row.inner_text() and 'χωρίς Δίπλωμα' in row.inner_text()
    # η δημοσίευση: email εισόδου Επαρχίας, Στοές της, μέλη με Δίπλωμα ή όχι (χωρίς email/κινητά μελών)
    ion = [p for p in pushed[-1] if 'Ιονίων' in p['short']][0]
    assert ion['logins'] == ['ionian.secretary@nglgreece.gr']  # ένα μοναδικό email ανά Επαρχία
    en = [x for x in ion['lodges'] if x['number'] == '16'][0]
    assert en['lodge_email'] == 'enosis16@example.com' and any(m['s'] == 'Ζαχαρίου' and m['mm'] == 0 for m in en['members'])
    assert 'z@example.com' not in _j.dumps(pushed) and '6944000016' not in _j.dumps(pushed)
    assert app.page.locator('.navdrop-menu a[href="#/lodge-secretaries"]').count() == 1


def test_lodge_emails_paste_register_format(app):
    # Συμβολικές Στοές → Εισαγωγή: πίνακας «ΣΤΟΑ ΥΠ. ΑΡΙΘΜ. · email · Low1» — το email γίνεται email Στοάς (είσοδος στην Πύλη)·
    # κενό email δεν σβήνει, το όνομα της στήλης Low1 δεν αλλάζει τα ονόματα του καταλόγου, και η «Φ» ταυτίζεται
    app.connect_local()
    app.go('/lodges')
    app.page.evaluate("document.querySelector('#imp').closest('details').open = true")
    app.page.fill('#imp [name=paste]', 'ΣΤΟΑ ΥΠ. ΑΡΙΘΜ.\temail\tLow1\n2\takropolis.test@example.com\tΑκρόπολις\n6\t\tΟμόνοια Στοά Μεγάλου Διδασκάλου\n104\takro104.test@example.com\tΑκρόπολις\nΦ\tphoenix.test@example.com\tΦοίνιξ Κέρκυρας')
    app.page.click('#imp button.primary')
    app.wait_saved()
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const g = (n) => db.all('lodges').find((x) => x.number === n);
      const {loginEmail} = await import('./modules/lodge-portal.js');
      return [g('2').email, g('104').email, g('Φ').email, g('6') ? g('6').email || '' : '', g('2').name, loginEmail(g('104'))]; }""")
    assert r == ['akropolis.test@example.com', 'akro104.test@example.com', 'phoenix.test@example.com', '', 'ΑΚΡΟΠΟΛΙΣ', 'akro104.test@example.com'], r


def test_registry_audit_announcements(app):
    # Αναγγελίες: η αλλαγή Γραμματέα (από την Πύλη) περνά στο Μητρώο και φαίνεται στον «ΕΛΕΓΧΟ ΑΛΛΑΓΩΝ» ανά μέλος, με είδος, πριν → τώρα, αναγγελία, έκδοση
    import json as _j
    app.connect_local()
    add_member(app, surname='Ανυψωμένος', first='Γεώργιος', email='an@example.com', mobile='6944000031', lodges='ΣΩΚΡΑΤΗΣ | 31 | 1. ΤΑΚΤΙΚΟ')
    mid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((x) => x.surname === 'Ανυψωμένος').id")
    API = 'https://script.google.com/macros/s/TESTAUD/exec'
    pushed = []
    change = {'id': 'ΑλλαγήΣτοά31έκδοση2-28Οκτ26', 'lodge': '31', 'lodge_name': 'ΣΩΚΡΑΤΗΣ', 'version': 2, 'version_name': 'ΑλλαγήΣτοά31έκδοση2-28Οκτ26', 'at': '2026-10-28T09:30:00Z',
              'source': 'lodge', 'note_type': 'Αναγγελία Διδασκάλου Τέκτονος', 'note': '', 'by': 'Γραμματέας (sokr@example.com)',
              'changes': [{'id': mid, 'name': 'Ανυψωμένος Γεώργιος', 'fields': {'degree': ['Εταίρος', 'Διδάσκαλος'], 'date_mm': ['', '2026-10-20'], 'fee_rank': ['1', '2']}}],
              'announced': [{'id': mid, 'subject': 'Αναγγελία μέλους Ανυψωμένος Γεώργιος — Στοά ΣΩΚΡΑΤΗΣ 31 — Ανύψωση σε Διδάσκαλο · Στοά συνδρομής: 2η'}], 'announced_to': ['piraeus.secretary@nglgreece.gr', 'gs@example.com']}
    pending = [change]

    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        a = b.get('action')
        if a == 'admin_pull': return route.fulfill(json={'ok': True, 'changes': pending})
        if a == 'admin_ack': pending.clear(); return route.fulfill(json={'ok': True})
        if a == 'admin_push': pushed.append(b); return route.fulfill(json={'ok': True, 'written': 1, 'skipped': []})
        return route.fulfill(json={'ok': True, 'changes': [], 'provinces': 0, 'lodges': 0})
    app.page.route(API, api)
    app.page.evaluate(f"""async () => {{ const {{db}} = await import('./core/store.js'); await db.save('x', (tx) => {{ tx.setting('lodge_portal_url', '{API}'); tx.setting('lodge_portal_key', 'k');
      tx.update('lodges', tx.all('lodges').find((l) => l.number === '31').id, {{ email: 'sokr@example.com' }}); }}); }}""")
    app.go('/lodge-portal')
    app.page.click('[data-act=pull]')
    app.page.wait_for_selector('text=Πέρασαν στο Μητρώο 1 αλλαγή')
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.surname === 'Ανυψωμένος');
      const l = db.all('member_lodges').find((x) => x.member_id === m.id); return [m.degree, m.date_mm, String(l.fee_rank)]; }""")
    assert r == ['Διδάσκαλος', '2026-10-20', '2'], r
    meta = [L['meta'] for p in pushed for L in p.get('lodges', []) if L['meta']['number'] == '31'][-1]
    assert meta['province_email'] == 'piraeus.secretary@nglgreece.gr' and meta['login_email'] == 'sokr@example.com', meta
    app.go('/registry-audit')
    app.page.wait_for_selector('h1:has-text("ΕΛΕΓΧΟΣ ΑΛΛΑΓΩΝ")')
    t = app.text('table')
    assert 'Ανυψωμένος Γεώργιος' in t and 'Ανύψωση σε Διδάσκαλο' in t and 'Στοά συνδρομής: 2η' in t and 'Βαθμός: Εταίρος → Διδάσκαλος' in t and '✓ αναγγέλθηκε' in t, t
    app.go('/registry-audit?kind=Διαγραφή')
    assert 'Ανυψωμένος' not in app.text('table')
    assert app.page.locator('.navdrop-menu a[href="#/registry-audit"]').count() == 1


def test_concurrent_saves_do_not_lose_data(app):
    # Δύο αποθηκεύσεις ταυτόχρονα (π.χ. συγχρονισμός στο παρασκήνιο + χρήστης): καμία δεν γράφει πάνω στην άλλη με παλιό αντίγραφο πίνακα
    app.connect_local()
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      const slow = db.save('αργή', async (tx) => { tx.all('member_registry'); await new Promise((ok) => setTimeout(ok, 300)); tx.insert('member_registry', { surname: 'Ταυτόχρονος', first_name: 'Α' }); });
      const fast = db.save('γρήγορη', (tx) => { tx.insert('member_registry', { surname: 'Ταυτόχρονος', first_name: 'Β' }); });
      await Promise.all([slow, fast]);
      return db.all('member_registry').filter((m) => m.surname === 'Ταυτόχρονος').map((m) => m.first_name).sort(); }""")
    assert r == ['Α', 'Β'], r


def test_every_decree_has_protocol_number(app):
    # Κάθε Διάταγμα έχει αριθμό πρωτοκόλλου στην ενιαία αρίθμηση (Βιβλίο Πρωτοκόλλου)· τα παλαιά χωρίς αριθμό τον παίρνουν
    # από το Αρχείο, τη σελίδα του Διατάγματος ή την Επεξεργασία («… ημερ. … και με αριθμ. πρωτ. …»)
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('decree_documents', { decree_no: 517, decree_year: 2026, decree_date: '2026-10-20', matter: 'παλαιό', body: 'x', template_key: 'decree-general', rules: '{"action":"general"}', status: 'ready' });
        tx.insert('decree_documents', { decree_no: 518, decree_year: 2026, decree_date: '2026-10-29', matter: 'δεύτερο', body: 'y', template_key: 'decree-general', rules: '{"action":"general"}' });
        tx.insert('letters', { subject: 'Επιστολή', body: 'z', status: 'ready', protocol_seq: 20600, protocol_no: '20600', letter_date: '2026-10-28' }); }); }""")
    app.go('/database/protocol')
    assert '2 Διατάγματα χωρίς αριθμό πρωτοκόλλου' in app.text()
    assert app.page.locator('a.btn:has-text("ΑΡΧΕΙΟ ΕΞΕΡΧΟΜΕΝΩΝ")').get_attribute('href') == 'https://drive.google.com/drive/folders/1kKR7v86jjs5QJE9-K5uUebvS6nZd9J03?usp=sharing'
    app.go('/decrees')
    assert app.page.locator('[data-act=addproto]').count() == 2
    app.page.evaluate("window.prompt = (m, d) => d")  # ο προτεινόμενος
    app.page.locator('[data-act=addproto]').nth(1).click()  # 517/2026 (ταξινόμηση: νεότερο πρώτα)
    app.page.wait_for_selector('text=πήρε αριθμό πρωτοκόλλου 20601')
    assert app.page.evaluate("async () => (await import('./core/store.js')).db.get('decree_documents', 1).status") == 'ready'
    # Επεξεργασία: προτείνεται ο επόμενος (20602), ο χρήστης γράφει τον τελικό
    app.go('/decrees/2/edit')
    assert app.page.input_value('[name=protocol_seq]') == '20602'
    app.page.fill('[name=protocol_seq]', '20610')
    app.page.click('button:visible:has-text("Αποθήκευση Διατάγματος")')
    app.page.wait_for_url('**/#/decrees/2')
    assert 'υπ’ αριθμ. 518/2026, ημερ. 29/10/2026 και με αριθμ. πρωτ. 20610' in app.text('.paper')
    # η αρίθμηση συνεχίζει από εκεί· η επεξεργασία χωρίς αλλαγή κρατά τον αριθμό
    app.go('/decrees/2/edit')
    assert app.page.input_value('[name=protocol_seq]') == '20610'
    app.page.click('button:visible:has-text("Αποθήκευση Διατάγματος")')
    app.page.wait_for_url('**/#/decrees/2')
    st = app.page.evaluate("async () => { const m = await import('./modules/protocol.js'); return [m.suggestedProtocol(), m.protocolBook().map((r) => [r.cat, r.protocol_seq])]; }")
    assert st == [20611, [['Διάταγμα', 20610], ['Διάταγμα', 20601], ['Επιστολή', 20600]]], st
    app.go('/database/protocol')
    assert '20610' in app.text() and '20601' in app.text() and 'χωρίς αριθμό πρωτοκόλλου' not in app.text()


def test_epeteirida_active_office_above_former_holders(app):
    # Επετηρίδα (Πίνακας): ο εν ενεργεία Πρώτος Μέγας Επόπτης μπαίνει πάνω από τους Πρώην Πρώτους Μεγάλους Επόπτας —
    # με τη διόρθωση της σειράς (γραμμές εκτός σειράς) και με τη νέα εγγραφή από Διάταγμα· κουμπί «📂 ΑΡΧΕΙΟ ΕΞΕΡΧΟΜΕΝΩΝ»
    app.connect_local()
    order = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = await import('./modules/decree-sync.js');
      await db.save('x', (tx) => { const r = (aa, rank, full_name) => tx.insert('epeteirida', { aa, active: 0, title: rank, honorific: '', full_name, rank });
        r(1, 'Πρώην Πρώτος Μέγας Επόπτης', 'Α'); r(2, 'Πρώην Πρώτος Μέγας Επόπτης', 'Β'); r(3, 'Δεύτερος Μέγας Επόπτης', 'Γ'); r(4, 'Μέλος Συμβουλίου', 'Δ'); r(70, 'Πρώτος Μέγας Επόπτης', 'Ε'); });
      await db.save('fix', (tx) => m.fixPrecedenceOrder(tx));
      return db.all('epeteirida').slice().sort((a, b) => a.aa - b.aa).map((r) => `${r.aa}:${r.full_name}`); }""")
    assert order == ['1:Ε', '2:Α', '3:Β', '4:Γ', '70:Δ'], order
    # νέος Πρώτος Μέγας Επόπτης από Διάταγμα: μετά τον υπάρχοντα εν ενεργεία, πάνω από τους Πρώην
    add_member(app)
    app.go('/decrees/new')
    app.fill(matter='διορισμού Μεγάλων Αξιωματικών')
    app.page.select_option('#dOffice', 'Πρώτος Μέγας Επόπτης')
    app.pick('.registry-search', 'Παπαδ')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/1')
    order = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida').slice().sort((a, b) => a.aa - b.aa).map((r) => r.full_name)")
    assert order[:3] == ['Ε', 'Παπαδόπουλος Γεώργιος', 'Α'], order
    app.go('/epeteirida/pinakas')
    assert app.page.locator('a.btn.protogreen:has-text("ΑΡΧΕΙΟ ΕΞΕΡΧΟΜΕΝΩΝ")').count() == 1
    assert app.page.locator('#epg tbody tr').nth(1).inner_text().count('Παπαδόπουλος Γεώργιος') == 1
    app.go('/letters')
    assert app.page.locator('a.btn.protogreen:has-text("ΑΡΧΕΙΟ ΕΞΕΡΧΟΜΕΝΩΝ")').get_attribute('href').endswith('1kKR7v86jjs5QJE9-K5uUebvS6nZd9J03?usp=sharing')


def test_letter_date_editable_and_kept_after_protocol(app):
    # Η Ημερομηνία της επιστολής αλλάζει στη φόρμα και μένει και μετά την απόδοση αρ. πρωτοκόλλου
    app.connect_local()
    app.go('/letters/new')
    app.fill(subject='Με ημερομηνία', body='Κείμενο', letter_date='2026-10-20')
    app.click('💾 Αποθήκευση')
    app.page.wait_for_url('**/#/letters/1')
    app.click('✅ Έτοιμη: απόδοση αρ. πρωτοκόλλου')
    app.page.wait_for_selector('text=πήρε αριθμό πρωτοκόλλου')
    assert '20/10/2026' in app.text() or '20.10.2026' in app.text()
    app.go('/letters/1/edit')
    assert app.page.locator('[name=letter_date]').input_value() == '2026-10-20'
    app.page.fill('[name=letter_date]', '2026-10-22')
    app.click('💾 Αποθήκευση')
    app.page.wait_for_url('**/#/letters/1')
    d = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.get('letters', 1).letter_date; }")
    assert d == '2026-10-22', d


def test_kanonismos_template_text(app):
    # Το πρότυπο «Έγκριση Εσωτερικού Κανονισμού» έχει το κείμενο του κανόνα 136, με {Αριθμός Πρωτοκόλλου} και {Ημερομηνία επιστολής}
    app.connect_local()
    app.go('/letters/new?template=kanonismos')
    app.page.wait_for_selector('.approval-app canvas')
    app.page.click('.approval-app .gprev-bar [data-no]')
    body = app.page.input_value('[name="body"]')
    assert body.startswith('Φίλτατε Αδ. Γραμματέα,') and 'κανόνα 136' in body and 'Ιωάννη Μπενετάτου[/b]' in body, body[:200]
    assert body.count('{Αριθμός Πρωτοκόλλου}') == 2 and body.count('{Ημερομηνία επιστολής}') == 2
    assert 'Ο Μέγας Γραμματεύς' in body and 'Σεβτ. Αδ. Ιωάννης Μπενετάτος' in body


def test_kanonismos_date_editable_and_synced_with_stamp(app):
    # Νέα «Έγκριση Εσωτερικού Κανονισμού»: η Ημερομηνία αλλάζει στη φόρμα και ακολουθεί την ημερομηνία του ΕΙΔΙΚΟΥ ΣΗΜΑΤΟΣ
    app.connect_local()
    app.go('/letters/new?template=kanonismos')
    app.page.wait_for_selector('.approval-app canvas')
    app.page.fill('.approval-app [data-k="date"]', '2026-11-05')
    app.page.dispatch_event('.approval-app [data-k="date"]', 'change')
    app.page.click('.approval-app .gprev-bar [data-no]')
    d = app.page.locator('#lf [name=letter_date]')
    assert d.is_enabled() and d.input_value() == '2026-11-05'
    d.fill('2026-11-06')
    assert d.input_value() == '2026-11-06'


def test_declarations_tick_in_app_with_old_apps_script(app):
    # ✓ στη σελίδα Δηλώσεων μέσα στην εφαρμογή, με παλιό Code.gs (χωρίς «decide»): η απόφαση γράφεται απευθείας στην Επίσκεψη
    import json as _j
    # μελλοντική Εργασία (η Αναφορά δείχνει μόνο ό,τι δεν έχει περάσει): ημερομηνία σχετική με τη σημερινή
    fut = date.today() + timedelta(days=10)
    mid, vdate = f"l118_{fut:%Y%m%d}", fut.isoformat()
    app.connect_local()
    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        if b.get('action') == 'report':
            return route.fulfill(json={'ok': b.get('key') == 'test-key', 'decisions': {}, 'data': {mid: [{'officer': 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)', 'rank': 283}]}})
        if b.get('action') == 'decisions':
            return route.fulfill(json={'ok': True, 'decisions': {}})
        return route.fulfill(json={'ok': False, 'error': 'unknown_action'})
    app.page.route('https://script.google.com/**', api)
    app.page.route('https://accounts.google.com/**', lambda r: r.abort())
    # τα δημόσια αρχεία (GitHub Pages) είναι παλιά: μέσα στην εφαρμογή η σελίδα παίρνει τα δεδομένα ζωντανά
    app.page.route('**/declarations/meetings.json*', lambda r: r.fulfill(json={'meetings': []}))
    app.page.route('**/programme/programme.json*', lambda r: r.fulfill(json={'rows': []}))
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []);
        tx.insert('reps', { name: 'Χρήστος', surname: 'Διαβάτης', office: 'Βοηθός Μέγας Γραμματεύς', email: '', mobile: '' });
        tx.insert('visits', { visit_date: '__VDATE__', lodge: 'ΑΤΛΑΣ', lodge_number: '118', location: '', province: 'ΕπΜΣτ. Πειραιώς', rep_id: null, notes: '' }); }); }""".replace('__VDATE__', vdate))
    app.go('/declarations?view=report')
    fr = app.page.frame_locator('#declFrame')
    fr.locator('#auth-alt').evaluate("d => d.open = true")
    fr.locator('#admin-pass').fill('test-key')
    fr.locator('#auth-btn').click()
    row = fr.locator('#report-table-body tr', has_text='ΑΤΛΑΣ')
    row.locator('.decl-pick').click()
    fr.locator('.decide-state.ok').wait_for()
    assert 'στην Επίσκεψη' in fr.locator('.decide-state.ok').inner_text()
    rep = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const v = db.all('visits')[0]; return [(db.get('reps', v.rep_id) || {}).surname, v.decl_decision]; }")
    assert rep == ['Διαβάτης', 'Διαβάτης Χρήστος (Βοηθός Μέγας Γραμματεύς)'], rep
    # νέο άνοιγμα της σελίδας: η απόφαση φαίνεται (από το Πρόγραμμα της εφαρμογής, όχι από τα παλιά δημόσια αρχεία)
    app.go('/visits')
    app.go('/declarations?view=report')
    fr = app.page.frame_locator('#declFrame')
    fr.locator('#auth-alt').evaluate("d => d.open = true")
    fr.locator('#admin-pass').fill('test-key')
    fr.locator('#auth-btn').click()
    row = fr.locator('#report-table-body tr', has_text='ΑΤΛΑΣ')
    row.locator('.decide-select').wait_for()
    assert 'Διαβάτης' in row.locator('.decide-select').input_value()


def test_decl_decision_unknown_officer_creates_rep(app):
    # Απόφαση για αξιωματικό που δεν υπάρχει στους Εκπροσώπους/Επετηρίδα: νέος Εκπρόσωπος και ορισμός στην Επίσκεψη
    app.connect_local()
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []); tx.insert('visits', { visit_date: '2026-11-03', lodge: 'ΜΕΓΑΛΟΙ ΕΠΙΜΕΛΗΤΑΙ', lodge_number: '74', location: '', province: 'ΕπΜΣτ. Αθηνών', rep_id: null, notes: '' }); });
      const g = await import('./modules/gm-decisions.js'); await g.applyDeclDecision('l74_20261103', 'Ζζζωτάκης Νικόλαος (Μέγας Γραμματεύς Εκπαιδεύσεως)');
      const v = db.all('visits')[0], rep = db.get('reps', v.rep_id) || {}; return [rep.surname, rep.name, rep.office, v.decl_decision]; }""")
    assert r == ['Ζζζωτάκης', 'Νικόλαος', 'Μέγας Γραμματεύς Εκπαιδεύσεως', 'Ζζζωτάκης Νικόλαος (Μέγας Γραμματεύς Εκπαιδεύσεως)'], r


def test_letter_form_outgoing_archive_button_and_last_protocol(app):
    # Νέα Επιστολή: κουμπί «ΑΡΧΕΙΟ ΕΞΕΡΧΟΜΕΝΩΝ ΜΕΓΑΛΗΣ ΓΡΑΜΜΑΤΕΙΑΣ» (φάκελος Drive) και δίπλα ο τελευταίος αρ. πρωτοκόλλου·
    # «🔄 Έλεγχος στο Drive» διαβάζει τον μεγαλύτερο αριθμό από τα ονόματα των αρχείων του φακέλου
    def gapi(route, request):
        assert '1kKR7v86jjs5QJE9-K5uUebvS6nZd9J03' in request.url
        return route.fulfill(json={'files': [{'name': '20575 - ΔΙΑΤΑΓΜΑ 518 2026 ΕΥΘΥΜΙΟΣ ΤΣΙΓΚΑΣ.pdf'}, {'name': '20561 - ΕΠΙΣΤΟΛΗ Χ.pdf'}, {'name': 'Σημειώσεις.docx'}]})
    app.page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_FAKE, content_type='text/javascript'))
    app.page.route('https://www.googleapis.com/**', gapi)
    app.connect_local()
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => tx.setting('google_client_id', 'test.apps.googleusercontent.com')); }")
    app.go('/letters/new').fill(subject='Α', body='Κείμενο')
    app.click('Αποθήκευση & απόδοση')
    app.page.wait_for_url('**/#/letters/1')
    app.go('/letters/new')
    a = app.page.locator('.outgoing-bar a.protogreen')
    assert 'ΑΡΧΕΙΟ ΕΞΕΡΧΟΜΕΝΩΝ ΜΕΓΑΛΗΣ ΓΡΑΜΜΑΤΕΙΑΣ' in a.inner_text() and '1kKR7v86jjs5QJE9-K5uUebvS6nZd9J03' in a.get_attribute('href')
    assert app.page.inner_text('#lastProto') == '20545'
    app.page.click('[data-act=driveLast]')
    app.page.wait_for_function("document.querySelector('#lastProto').textContent === '20575'")
    assert 'φάκελος Drive' in app.page.inner_text('#lastProtoSrc')


def test_visits_report_protocol_and_email_columns(app):
    # Αναφορά επισκέψεων: στήλες «Αρ. Πρωτ.» (επιστολή της Επίσκεψης) και «Email» (στάλθηκε ή όχι)
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.replace('visits', []);
        const a = tx.insert('visits', { visit_date: '2026-11-03', lodge: 'ΜΕΓΑΛΟΙ ΕΠΙΜΕΛΗΤΑΙ', lodge_number: '74', location: '', province: 'ΕπΜΣτ. Αθηνών', rep_id: null, notes: '' });
        tx.insert('visits', { visit_date: '2026-11-04', lodge: 'ΑΤΛΑΣ', lodge_number: '118', location: '', province: 'ΕπΜΣτ. Πειραιώς', rep_id: null, notes: '' });
        tx.insert('letters', { subject: 'Εκπροσώπηση', body: 'x', status: 'ready', protocol_seq: 20576, protocol_no: '20576', letter_date: '2026-10-30', visit_id: a.id, sent_at: '2026-10-30T10:00:00Z' }); }); }""")
    app.go('/visits/report?frm=2026-11-01&to=2026-11-30')
    t = app.text('.print-area')
    assert 'Αρ. Πρωτ.' in t and 'Email' in t
    epi = app.page.locator('.print-area tr', has_text='ΜΕΓΑΛΟΙ ΕΠΙΜΕΛΗΤΑΙ').inner_text()
    assert '20576' in epi and '✓ Στάλθηκε 30/10/2026' in epi, epi
    atl = app.page.locator('.print-area tr', has_text='ΑΤΛΑΣ').inner_text()
    assert 'Όχι' in atl and '20576' not in atl, atl


def test_home_sgy_report_tile(app):
    # Αρχική: πλακίδιο «ΣΓΥ · Ροή Συνεδρίασης & Αναφορά Μεγάλου Γραμματέως» με συνδέσμους σε νέα καρτέλα (αυτόνομη σελίδα)
    app.page.route('**/SGY-report-NGLG-/latest.json*', lambda r: r.abort())  # χωρίς δίκτυο: οι προεπιλογές
    app.connect_local()
    app.go('/')
    t = app.page.locator('.dtile', has_text='ΣΓΥ · Ροή Συνεδρίασης')
    assert 'Τακτική Συνεδρίαση 02/11/2026' in t.text_content()
    hrefs = t.locator('a').evaluate_all("as => as.map((a) => [a.getAttribute('href'), a.getAttribute('target')])")
    assert ['https://dskiad.github.io/SGY-report-NGLG-/', '_blank'] in hrefs
    assert any(h.endswith('Anafora_MGram_SGY_301026_v20.pdf') for h, _ in hrefs) and any('TokGbLGVAzWv6V5Nz1TFSb' in h for h, _ in hrefs)
    assert all(tg == '_blank' for _, tg in hrefs)


def test_home_sgy_report_tile_follows_latest_json(app):
    # Το πλακίδιο ΣΓΥ ενημερώνεται αυτόματα από το latest.json του αποθετηρίου dskiad/SGY-report-NGLG-
    latest = {'title': 'Τακτική Συνεδρίαση ΣΓΥ · Δευτέρα 7 Δεκεμβρίου 2026', 'summary': 'ροή θεμάτων',
              'page': 'https://dskiad.github.io/SGY-report-NGLG-/', 'report_pdf': 'https://dskiad.github.io/SGY-report-NGLG-/Anafora_NEW.pdf',
              'session_pdf': 'javascript:alert(1)'}
    app.page.route('**/SGY-report-NGLG-/latest.json*', lambda r: r.fulfill(json=latest, headers={'Access-Control-Allow-Origin': '*'}))
    app.connect_local()
    app.go('/')
    t = app.page.locator('[data-tile="sgy-report"]')
    expect(t).to_contain_text('Δευτέρα 7 Δεκεμβρίου 2026')
    t.locator('summary').click()
    t.locator('text=Δευτέρα 7 Δεκεμβρίου 2026').wait_for()
    hrefs = t.locator('a').evaluate_all("as => as.map((a) => a.getAttribute('href'))")
    assert 'https://dskiad.github.io/SGY-report-NGLG-/Anafora_NEW.pdf' in hrefs
    assert not any(h.startswith('javascript:') for h in hrefs) and any(h.endswith('SGY_Synedriasi_021126_v20.pdf') for h in hrefs)  # μόνο https, αλλιώς η προεπιλογή


def test_home_sgy_report_tile_no_duplicate_live_button(app):
    # όταν το «Άνοιγμα» είναι ήδη η ζωντανή σελίδα, δεν εμφανίζεται δεύτερο κουμπί για την ίδια σελίδα
    live = 'https://claude.ai/artifact/TokGbLGVAzWv6V5Nz1TFSb'
    app.page.route('**/SGY-report-NGLG-/latest.json*', lambda r: r.fulfill(json={'title': 'Τακτική Συνεδρίαση ΣΓΥ · Δοκιμή', 'page': live, 'live': live}, headers={'Access-Control-Allow-Origin': '*'}))
    app.connect_local()
    app.go('/')
    t = app.page.locator('[data-tile="sgy-report"]')
    expect(t).to_contain_text('Δοκιμή')
    t.locator('summary').click()
    t.locator('text=Δοκιμή').wait_for()
    hrefs = t.locator('.acts a').evaluate_all("as => as.map((a) => a.getAttribute('href'))")
    assert hrefs.count(live) == 1 and 'Ζωντανή σελίδα' not in t.text_content() and 'Αρχείο GitHub' in t.text_content()
    b = t.locator('a.goldflash')  # χρυσό κουμπί με παλμό για τη Ροή Συνεδρίασης
    assert b.count() == 1 and b.get_attribute('href') == live and 'Άνοιγμα Ροής ΣΓΥ' in b.inner_text()
    assert b.evaluate("(e) => getComputedStyle(e).animationName") == 'goldflash'
    assert 'linear-gradient' in b.evaluate("(e) => getComputedStyle(e).backgroundImage")  # χρυσό, όχι το μπλε του .primary


def test_decree_former_kind_lists_all_former_offices(app):
    # Διάταγμα «ΠΡΩΗΝ»: η πράξη γίνεται «ΑΠΟΝΕΜΕΙ» και η λίστα έχει όλα τα πρώην αξιώματα, με σειρά προβαδίσματος
    app.connect_local()
    app.go('/decrees/new')
    app.page.select_option('#dTemplate', 'decree-provincial')
    assert app.page.input_value('#dAction') == 'award'
    assert app.page.input_value('[name=matter]') == 'Απονομής Αξιώματος Πρώην Μεγάλου Αξιωματικού'  # «Περί» του Πρώην
    app.page.select_option('#dAction', 'appoint')
    assert app.page.input_value('[name=matter]') == 'Διορισμού Μεγάλων Αξιωματικών'
    app.page.select_option('#dAction', 'award')
    assert app.page.input_value('[name=matter]') == 'Απονομής Αξιώματος Πρώην Μεγάλου Αξιωματικού'
    opts = app.page.locator('#dOffice option').all_inner_texts()[1:]
    assert len(opts) >= 30 and opts[0] == 'Πρώην Αντικαταστάτης Μέγας Διδάσκαλος', opts[:5]
    for o in ['Πρώην Αναπληρωτής Μέγας Διδάσκαλος', 'Πρώην Βοηθός Μέγας Διδάσκαλος', 'Πρώην Επαρχιακός Μέγας Διδάσκαλος', 'Πρώην Πρώτος Μέγας Επόπτης', 'Πρώην Μέγας Γραμματεύς', 'Πρώην Μέγας Στεγαστής']:
        assert o in opts, o
    assert opts.index('Πρώην Βοηθός Μέγας Διδάσκαλος') < opts.index('Πρώην Πρώτος Μέγας Επόπτης') < opts.index('Πρώην Μέγας Γραμματεύς') < opts.index('Πρώην Μέγας Στεγαστής')


def test_letter_import_ready_pdf_with_protocol(app, tmp_path):
    # «📎 Καταχώριση έτοιμης επιστολής (PDF)»: επιστολή εκτός εφαρμογής με PDF, αρ. πρωτοκόλλου και ημερομηνία → Αρχείο, Βιβλίο Πρωτοκόλλου,
    # λήψη του πρωτότυπου PDF· ο αριθμός και το θέμα από το όνομα αρχείου· η αρίθμηση συνεχίζει από εκεί
    app.connect_local()
    pdf = tmp_path / '20575 - ΕΠΙΣΤΟΛΗ Ενημέρωση Στοών.pdf'
    pdf.write_bytes(b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')
    assert app.page.locator('.navdrop-menu a[href="#/letter-import"]').count() == 1
    app.go('/letters')
    app.page.click('.hero a[href="#/letter-import"]')
    app.page.wait_for_selector('#xf')
    app.page.set_input_files('#xFile', str(pdf))
    app.page.wait_for_function("document.querySelector('[name=protocol_seq]').value === '20575'")
    assert app.page.input_value('[name=subject]') == 'Ενημέρωση Στοών'
    app.page.fill('[name=letter_date]', '2026-10-15')
    app.page.fill('[name=recipient_name]', 'ΕπΜΓρ. Αθηνών')
    app.page.check('[name=sent]')
    app.click('💾 Καταχώριση στο Αρχείο & στο Πρωτόκολλο')
    app.page.wait_for_url('**/#/letters/1')
    assert 'Έτοιμη επιστολή από εκτός εφαρμογής' in app.text() and '20575' in app.text()
    r = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const x = db.get('letters', 1); return [x.protocol_seq, x.letter_date, x.status, x.sent_at, !!x.ext_pdf, db.hasFile(x.ext_pdf)]; }")
    assert r == [20575, '2026-10-15', 'ready', '2026-10-15', True, True], r
    with app.page.expect_download() as dl:
        app.click('⬇ PDF (πρωτότυπο)')
    assert dl.value.suggested_filename == '20575 - ΕΠΙΣΤΟΛΗ Ενημέρωση Στοών.pdf'
    assert open(dl.value.path(), 'rb').read().startswith(b'%PDF')
    # Βιβλίο Πρωτοκόλλου και επόμενος αριθμός
    app.go('/database/protocol')
    assert 'Ενημέρωση Στοών' in app.text() and '20575' in app.text()
    app.go('/letters')
    assert app.page.inner_text('#protonext') == '20576'


def test_award_former_deacon_shows_dove_jewel(app):
    # Απονομή «Πρώην Πρώτου / Δευτέρου Μεγάλου Διακόνου»: το κόσμημα του Διακόνου (περιστέρι) δίπλα στη γραμμή του τίτλου· όχι σε άλλα αξιώματα
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    app.page.select_option('#dTemplate', 'decree-provincial')
    app.pick('.registry-search', 'Παπαδ')
    for office in ['Πρώτος Μέγας Διάκονος', 'Δεύτερος Μέγας Διάκονος']:
        app.page.select_option('#dOffice', office)
        app.page.wait_for_selector('#dprev img.dec-jewel[src="img/jewels/diakonos-peristeri.png"]')
        # η φράση «τον Τίτλον του Πρώην … Μεγάλου Διακόνου» 4 χαρακτήρες αριστερά, ώστε το περιστέρι να μην κρύβει το τέλος της
        assert app.page.evaluate("() => document.querySelector('#dprev .dec-office').style.left") == '-4ch'
        gap = app.page.evaluate("() => { const t = document.querySelector('#dprev .dec-office').getBoundingClientRect(), i = document.querySelector('#dprev img.dec-jewel').getBoundingClientRect(); return [Math.round(t.right), Math.round(i.left)]; }")
        assert gap[0] <= gap[1], gap  # το κείμενο τελειώνει πριν από το περιστέρι
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.page.wait_for_timeout(400)
    assert app.page.locator('#dprev img[src="img/jewels/diakonos-peristeri.png"]').count() == 0
    # και στον διορισμό εν ενεργεία Πρώτου / Δευτέρου Μεγάλου Διακόνου (στο live preview)
    app.page.select_option('#dAction', 'appoint')
    app.page.select_option('#dTemplate', 'decree-appoint')
    for office in ['Πρώτος Μέγας Διάκονος', 'Δεύτερος Μέγας Διάκονος']:
        app.page.select_option('#dOffice', office)
        app.page.wait_for_selector('#dprev img.dec-jewel[src="img/jewels/diakonos-peristeri.png"]')
        assert 'ΜΕΓΑΝ ΔΙΑΚΟΝΟΝ' in app.page.inner_text('#dprev .dec-office')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.page.wait_for_timeout(400)
    assert app.page.locator('#dprev img[src="img/jewels/diakonos-peristeri.png"]').count() == 0


def test_award_former_worshipful_master(app):
    # «Πρώην Σεβάσμιος Διδάσκαλος» στη λίστα των Πρώην (τελευταίο, εκτός τάξεως προβαδίσματος της Μεγάλης Στοάς)
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    app.page.select_option('#dTemplate', 'decree-provincial')
    opts = app.page.locator('#dOffice option').all_inner_texts()
    assert opts[-1] == 'Πρώην Σεβάσμιος Διδάσκαλος', opts
    app.pick('.registry-search', 'Παπαδ')
    app.page.select_option('#dOffice', 'Σεβάσμιος Διδάσκαλος')
    app.page.wait_for_function("document.querySelector('#dprev') && document.querySelector('#dprev').innerText.includes('Πρώην Σεβασμίου Διδασκάλου')")
    # το κόσμημα του Πρώην Σεβασμίου δίπλα στον τίτλο, χωρίς να κρύβει το κείμενο
    app.page.wait_for_selector('#dprev img.dec-jewel[src="img/jewels/sevasmios-proin-asimi.png"]')
    assert app.page.evaluate("() => document.querySelector('#dprev img.dec-jewel').naturalWidth") > 0
    gap = app.page.evaluate("() => { const t = document.querySelector('#dprev .dec-office').getBoundingClientRect(), i = document.querySelector('#dprev img.dec-jewel').getBoundingClientRect(); return [Math.round(t.right), Math.round(i.left)]; }")
    assert gap[0] <= gap[1], gap
    # οριζόντιο κόσμημα: πλατύτερο πλαίσιο (όχι τετράγωνο), μέσα στο δεξί περιθώριο της σελίδας (16mm)
    wh = app.page.evaluate("() => { const i = document.querySelector('#dprev img.dec-jewel').getBoundingClientRect(), p = document.querySelector('#dprev .paper').getBoundingClientRect(); const e = document.querySelector('#dprev .paper'), k = p.width / e.offsetWidth; return [i.width / i.height, Math.round(p.right - 16 * 96 / 25.4 * k - i.right)]; }")
    assert wh[0] > 1.15 and wh[1] >= 0, wh
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.page.wait_for_timeout(400)
    assert app.page.locator('#dprev img[src="img/jewels/sevasmios-proin-asimi.png"]').count() == 0


def test_member_page_sets_epeteirida_honorific_everywhere(app):
    # Σελίδα μέλους → «✏ Προσθήκη Προσφώνησης / Ανώτατου αξιώματος» → Επετηρίδα (μία πηγή) → λίστες επιλογής Αδελφών και «Προς»
    app.connect_local()
    add_member(app, surname='Δοκιμόπουλος', first='Ευάγγελος', email='ed@example.com', mobile='6944000095')
    mid = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').find((x) => x.surname === 'Δοκιμόπουλος').id")
    app.go(f'/members/{mid}')
    app.page.click('.ep-edit summary')
    app.page.select_option('#epHon', 'Πσεβ. Αδ.')
    app.page.fill('#epRank', 'Πρώην Δεύτερος Μέγας Επόπτης')
    app.page.click('[data-act=epSave]')
    app.page.wait_for_selector('text=Η Προσφώνηση ενημερώθηκε')
    t = app.text('.ep-member')
    assert 'Πρώην Δεύτερος Μέγας Επόπτης' in t and 'Πσεβ. Αδ.' in t, t
    r = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida').filter((x) => x.full_name === 'Δοκιμόπουλος Ευάγγελος')")
    assert len(r) == 1 and r[0]['member_id'] == mid and r[0]['honorific'] == 'Πσεβ. Αδ.'
    # λίστα επιλογής Αδελφών (π.χ. Διάταγμα) και «Προς» Επιστολής
    app.go('/decrees/new')
    app.page.fill('.registry-search', 'Δοκιμόπ')
    app.page.wait_for_selector('.picker-list button')
    assert 'Πσεβ. Αδ. Δοκιμόπουλος Ευάγγελος' in app.page.locator('.picker-list:not([hidden])').inner_text()
    app.go('/letters/new')
    app.pick('#rcptPick', 'Δοκιμόπ')
    assert app.page.input_value('[name=recipient_name]') == 'Πσεβ. Αδ. Ευάγγελος Δοκιμόπουλος'
    # αλλαγή της ίδιας γραμμής (όχι νέα)
    app.go(f'/members/{mid}')
    app.page.click('.ep-edit summary')
    app.page.select_option('#epHon', 'Σεβτ. Αδ.')
    app.page.click('[data-act=epSave]')
    app.page.wait_for_selector('text=Η Προσφώνηση ενημερώθηκε')
    n = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida').filter((x) => x.member_id === %d).length" % mid)
    assert n == 1


def test_new_letter_default_recipients_and_bcc_from_settings(app):
    # Κάθε νέα επιστολή: σταθεροί παραλήπτες (Προς) και Bcc από τις Ρυθμίσεις (ιδιωτικά δεδομένα)· δεν διπλασιάζονται
    app.connect_local()
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => { tx.setting('letter_default_to', 'a@example.com, b@example.com'); tx.setting('letter_default_bcc', 'x@example.com, y@example.com'); }); }")
    app.go('/letters/new?to_email=b@example.com,%20c@example.com')
    assert app.page.input_value('[name=recipient_email]') == 'b@example.com, c@example.com, a@example.com'
    app.go('/settings')
    assert 'Παραλήπτες (Προς) που μπαίνουν σε κάθε νέα επιστολή' in app.text() and 'Κρυφή κοινοποίηση (Bcc) σε κάθε επιστολή' in app.text()


def test_letter_bcc_field_saved_sent_not_printed(app):
    # «Κρυφή Κοιν. (BCC)» κάτω από την «Κοιν.»: προεπιλογή από τις Ρυθμίσεις, επεξεργάσιμο, αποθηκεύεται, περνά ως bcc= στο Gmail, όχι στο έντυπο/PDF
    app.connect_local()
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => { tx.setting('letter_default_bcc', 'x@example.com, y@example.com'); }); }")
    app.go('/letters/new')
    assert app.page.input_value('[name=bcc_email]') == 'x@example.com, y@example.com'
    assert app.page.evaluate("() => { const b = document.querySelector('[name=bcc_email]').closest('div'), c = document.querySelector('[name=cc_name]').closest('div'); return c.nextElementSibling === b; }")
    app.pick('#rcptPick', 'Αθην')
    app.fill(subject='Δοκιμή Bcc', body='Κείμενο.', bcc_email='x@example.com, z@example.com')
    app.page.click('[data-act=preview]')
    assert 'z@example.com' not in app.page.locator('#pv').inner_text()
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    lid = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const l = db.all('letters').find((x) => x.subject === 'Δοκιμή Bcc'); return [l.id, l.bcc_email]; }")
    assert lid[1] == 'x@example.com, z@example.com', lid
    app.go(f'/letters/{lid[0]}')
    from urllib.parse import unquote
    href = unquote(app.page.get_attribute('a.btn[href*="mail.google.com"]', 'href'))
    assert 'z@example.com' in href and 'y@example.com' not in href and 'bcc=' in href, href
    assert 'z@example.com' not in app.page.locator('.paper').first.inner_text()
    app.go(f'/letters/{lid[0]}/edit')
    assert app.page.input_value('[name=bcc_email]') == 'x@example.com, z@example.com'
    app.go(f'/letters/new?copy_from={lid[0]}')
    assert app.page.input_value('[name=bcc_email]') == 'x@example.com, z@example.com'
    assert not app.errors, app.errors


def test_deacon_dove_wins_over_template_office_image(app):
    # Το περιστέρι του Μεγάλου Διακόνου μπαίνει και όταν το πρότυπο έχει δική του «εικόνα αξιώματος» (εκείνη μένει για τα άλλα αξιώματα)·
    # και σε εκδομένο Διάταγμα με γραμμή αξιώματος που έχει μορφοποίηση
    app.connect_local()
    add_member(app)
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => {
      const t = tx.all('letter_templates').find((x) => x.key === 'decree-appoint'); tx.putFile('decrees/office-test.png', new Uint8Array([137,80,78,71]));
      tx.update('letter_templates', t.id, { layout: JSON.stringify({ office: { file: 'decrees/office-test.png', size: 90, x: 150, dy: 0 } }) }); }); }""")
    app.go('/decrees/new')
    app.page.select_option('#dTemplate', 'decree-appoint')
    app.pick('.registry-search', 'Παπαδ')
    app.page.select_option('#dOffice', 'Πρώτος Μέγας Διάκονος')
    app.page.wait_for_selector('#dprev img.dec-jewel[src="img/jewels/diakonos-peristeri.png"]')
    assert app.page.locator('#dprev img.dec-office-img').count() == 1  # μόνο το κόσμημα, όχι και η εικόνα του προτύπου
    app.page.select_option('#dOffice', 'Αντικαταστάτης Μέγας Διδάσκαλος')  # αξίωμα χωρίς κόσμημα στον κατάλογο
    app.page.wait_for_function("!document.querySelector('#dprev img.dec-jewel') && !!document.querySelector('#dprev img.dec-office-img[data-dfile]')")
    # εκδομένο Διάταγμα με μορφοποιημένη γραμμή αξιώματος
    html = app.page.evaluate("""async () => { const m = await import('./modules/decrees.js');
      return m.officeImage('ως\\n<b>ΔΕΥΤΕΡΟΝ ΜΕΓΑΝ ΔΙΑΚΟΝΟΝ</b> \\nτον Αδελφόν', {}, {}); }""")
    assert 'diakonos-peristeri.png' in html and '<span class="dec-office">ΔΕΥΤΕΡΟΝ ΜΕΓΑΝ ΔΙΑΚΟΝΟΝ</span>' in html, html


def test_all_mail_from_info(app):
    # Όλα τα email της εφαρμογής (Επιστολές και Διατάγματα) φεύγουν από το info@nglgreece.gr
    app.connect_local()
    r = app.page.evaluate("async () => { const m = await import('./core/mail.js'); return [m.senderFor('official'), m.senderFor('general')]; }")
    assert r == ['info@nglgreece.gr', 'info@nglgreece.gr'], r


def test_decree_intent_letters_per_brother(app):
    # «📨 Πρόθεση» δίπλα σε κάθε Διάταγμα στο Αρχείο: μία επιστολή «Πρόθεση Διορισμού – Απονομής» για κάθε Αδελφό,
    # με κείμενο από το Διάταγμα (αξίωμα στη γενική, τεκτονικό έτος, τέλη και Κανόνα 270) και επιλογή «Είδους πρόθεσης» που αποθηκεύεται
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => {
        tx.insert('decree_documents', { decree_no: 950, decree_year: 2026, decree_date: '2026-11-01', protocol_seq: 20601, protocol_no: '20601', matter: 'Διορισμού Μεγάλων Αξιωματικών', body: 'x', template_key: 'decree-appoint',
          rules: JSON.stringify({ action: 'appoint', decree_office: 'Μέγας Γραμματεύς', period: '2026 - 2027' }),
          appointments: JSON.stringify([{ first_name: 'Γεώργιος', last_name: 'Δοκιμαστής', email: 'g@example.com', honorific: 'ΛΣεβ. Αδ.', office: 'Μέγας Γραμματεύς' }]) });
        tx.insert('decree_documents', { decree_no: 951, decree_year: 2026, decree_date: '2026-11-02', matter: 'Απονομής', body: 'y', template_key: 'decree-provincial',
          rules: JSON.stringify({ action: 'award', award_office: 'Σεβάσμιος Διδάσκαλος' }), appointments: JSON.stringify([{ first_name: 'Νίκος', last_name: 'Δοκιμος' }]) });
        tx.insert('decree_documents', { decree_no: 952, decree_year: 2026, decree_date: '2026-11-03', matter: 'γενικό', body: 'z', template_key: 'decree-general', rules: JSON.stringify({ action: 'general' }) }); }); }""")
    app.go('/decrees')
    assert app.page.locator('tr', has_text='950/2026').locator('a:has-text("📨 Πρόθεση")').count() == 1
    assert app.page.locator('tr', has_text='952/2026').locator('a:has-text("📨 Πρόθεση")').count() == 0
    app.page.locator('tr', has_text='950/2026').locator('a:has-text("📨 Πρόθεση")').click()
    app.page.wait_for_selector('.print-area .paper')
    t = app.text('.print-area')
    # ίδιος αριθμός πρωτοκόλλου με το Διάταγμα, με «ΠΡΟΘΕΣΗ» δίπλα
    assert 'Αρ. Πρωτ.: 20601 ΠΡΟΘΕΣΗ' in t and 'Ημερομηνία: 01/11/2026' in t, t[:400]
    for s in ['Πρόθεση Διορισμού — Μέγας Γραμματεύς (2026-2027)', 'Λίαν Σεβάσμιε Αδελφέ', 'Σεβτ. Αδ. Ιωάννης Μπενετάτος, προτίθεται να σας διορίσει πρώτη φορά εις την θέσιν του Μεγάλου Γραμματέως διά τό τεκτονικόν έτος 2026-2027 Ε.Κ.\n',
              '150€', 'Κανόνας 270.1', 'ΑΠΟΔΟΧΗ', 'αποδέχομαι τον διορισμό μου εις την θέση του Μεγάλου Γραμματέως', 'Γεώργιος Δοκιμαστής ΜΓραμματεύς', 'Grand Secretary for the masonic year 2026-2027 A.D.']:
        assert s in t, s
    # αλλαγή είδους → Επαναδιορισμός (80€, 270.2), αποθηκεύεται στο Διάταγμα
    app.page.select_option('select.intent-type', '2')
    app.page.wait_for_function("() => document.querySelector('.print-area').innerText.includes('επαναδιορίσει')")
    assert '80€' in app.text('.print-area') and 'Κανόνας 270.2 - επαναδιορισμός' in app.text('.print-area')
    saved = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('decree_documents').find((d) => d.decree_no === 950).intent; }")
    assert '"0":2' in saved, saved
    # Ευχαριστίες: χωρίς τέλη / αποδοχή
    app.page.select_option('select.intent-type', '8')
    app.page.wait_for_function("() => document.querySelector('.print-area').innerText.includes('ευχαριστίες του Μεγάλου Διδασκάλου')")
    assert 'ΑΠΟΔΟΧΗ' not in app.text('.print-area') and 'Σεβτ. Αδ. Ιωάννη Μπενετάτου, για το έργο' in app.text('.print-area')
    assert '..' not in app.text('.print-area')
    # Απονομή Πρώην Σεβασμίου: χωρίς τεκτονικό έτος, πρώτη φορά → 150€
    app.go('/decrees')
    app.page.locator('tr', has_text='951/2026').locator('a:has-text("📨 Πρόθεση")').click()
    app.page.wait_for_selector('.print-area .paper')
    t = app.text('.print-area')
    assert 'ΠΡΟΘΕΣΗ — το Διάταγμα δεν έχει ακόμη αρ. πρωτοκόλλου' in t
    assert 'απονείμει διά πρώτην φοράν το αξίωμα του Πρώην Σεβασμίου Διδασκάλου' in t and 'Πρόθεση Απονομής' in t and '150€' in t, t
    assert app.page.locator('select.intent-type option').count() == 3  # 5, 7, 8 (μόνο είδη απονομής + ευχαριστίες)


def test_decree_archive_shows_email_sent(app):
    # Αρχείο Διαταγμάτων: στήλη «Email» — «✓ Στάλθηκε email <ημερ.>» ή «✉ Δεν έχει σταλεί email» (+ «✓ Στάλθηκε» για αποστολή εκτός εφαρμογής)
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('decree_documents', { decree_no: 960, decree_year: 2026, decree_date: '2026-11-01', matter: 'α', body: 'x', template_key: 'decree-appoint', sent_at: '2026-11-05' });
        tx.insert('decree_documents', { decree_no: 961, decree_year: 2026, decree_date: '2026-11-02', matter: 'β', body: 'y', template_key: 'decree-appoint' }); }); }""")
    app.go('/decrees')
    assert '✓ Στάλθηκε email 05/11/2026' in app.page.locator('tr', has_text='960/2026').inner_text()
    row = app.page.locator('tr', has_text='961/2026')
    assert '✉ Δεν έχει σταλεί email' in row.inner_text()
    row.locator('button:has-text("✓ Στάλθηκε")').click()
    app.page.wait_for_function("() => [...document.querySelectorAll('tr')].some((r) => r.innerText.includes('961/2026') && r.innerText.includes('✓ Στάλθηκε email'))")
    # σελίδα Διατάγματος: ένδειξη, αναίρεση και φόρμα αποστολής (Gmail) με PDF
    app.page.locator('tr', has_text='960/2026').locator('a:has-text("Άνοιγμα")').click()
    app.page.wait_for_selector('.mailsheet [data-ms=send]')
    assert '✓ Στάλθηκε email 05/11/2026' in app.text('.decree-sent')
    app.click('↺ Αναίρεση «Στάλθηκε»')
    app.page.wait_for_selector('text=✉ Δεν έχει σταλεί email')


def test_intent_free_and_tracking(app):
    # «Επί τιμή ΜΔ» (0€): στο έντυπο της Πρόθεσης το ποσό με κόκκινη διαγώνια γραμμή + «ΜΔ»· ίδιο πεδίο στο Αρχείο Διαταγμάτων,
    # στη σελίδα «Πρόθεση» και στην «ΕΝΗΜΕΡΩΣΗ ΠΡΟΘΕΣΗΣ ΔΙΟΡΙΣΜΩΝ» (απάντηση, κατάθεση, υπόλοιπο)
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('decree_documents', { decree_no: 970, decree_year: 2026, decree_date: '2026-11-01', protocol_seq: 20700, protocol_no: '20700', matter: 'Διορισμού', body: 'x', template_key: 'decree-appoint',
        rules: JSON.stringify({ action: 'appoint', decree_office: 'Μέγας Ξιφοφόρος', period: '2026 - 2027' }),
        appointments: JSON.stringify([{ first_name: 'Πέτρος', last_name: 'Πρώτος', email: 'p@example.com', mobile: '6900000001', office: 'Μέγας Ξιφοφόρος' }, { first_name: 'Παύλος', last_name: 'Δεύτερος', office: 'Μέγας Ξιφοφόρος' }]) }); }); }""")
    app.go('/decrees')
    row = app.page.locator('tr', has_text='970/2026')
    assert '0€ επί τιμή ΜΔ' in row.inner_text()
    row.locator('input[data-free]').check()
    app.page.wait_for_selector('text=επί τιμή από ΜΔ — μηδενική χρέωση')
    tr = app.page.evaluate("async () => JSON.parse((await import('./core/store.js')).db.all('decree_documents').find((d) => d.decree_no === 970).intent_track)")
    assert tr['0']['free'] and tr['1']['free'], tr
    app.go('/decrees')
    app.page.locator('tr', has_text='970/2026').locator('a:has-text("📨 Πρόθεση")').click()
    app.page.wait_for_selector('.print-area .fee-free')
    t = app.text('.print-area')
    assert 'επί τιμή από τον Μέγα Διδάσκαλο' in t and 'IBAN' not in t
    st = app.page.evaluate("() => { const s = document.querySelector('.print-area .fee-struck'), a = getComputedStyle(s, '::after'), m = document.querySelector('.print-area .fee-md'); return [s.innerText, a.borderTopColor, a.transform !== 'none', m.innerText, getComputedStyle(m).color]; }")
    assert st[0] == '150€' and st[1] == 'rgb(221, 0, 0)' and st[2] and st[3] == 'ΜΔ' and st[4] == 'rgb(221, 0, 0)', st
    # ο πρώτος σε κανονική χρέωση από τη σελίδα «Πρόθεση»
    app.page.locator('input.intent-free[data-i="0"]').uncheck()
    app.page.wait_for_function("() => document.querySelectorAll('.print-area .fee-free').length === 1")
    # καταγραφή: απάντηση ΝΑΙ, κατάθεση 100 → υπόλοιπο 50€
    app.go('/intents')
    assert 'ΕΝΗΜΕΡΩΣΗ ΠΡΟΘΕΣΗΣ ΔΙΟΡΙΣΜΩΝ' in app.text('h1')
    r0 = app.page.locator('tr[data-i="0"]')
    assert '20700 ΠΡΟΘΕΣΗ' in r0.inner_text() and r0.locator('[data-k=mobile]').input_value() == '6900000001'
    r0.locator('[data-k=answer]').select_option('yes')
    r0.locator('[data-k=paid]').fill('100')
    r0.locator('[data-k=paid_at]').fill('2026-11-19')
    r0.locator('[data-act=saveRow]').click()
    app.page.wait_for_function("() => document.querySelector('tr[data-i=\"0\"] td[data-label=Υπόλοιπο]').innerText.trim() === '50€'")
    c = app.text('.intent-stats')
    assert 'ΝΑΙ 1' in c and 'επί τιμή ΜΔ 1' in c and 'οφειλόμενα 150€' in c and 'κατατέθηκαν 100€' in c and 'υπόλοιπο 50€' in c, c
    # δημοσίευση στον server: διατάγματα, προθέσεις και email πρόσβασης
    pl = app.page.evaluate("async () => { const m = await import('./modules/intent-portal.js'); return m.decreePayload(); }")
    p0 = pl[0]['people'][0]
    assert pl[0]['protocol'] == '20700 ΠΡΟΘΕΣΗ' and p0['answer'] == 'yes' and p0['paid'] == 100 and p0['fee'] == 150 and not p0['free'] and pl[0]['people'][1]['free'], pl


def test_intent_public_page(browser, base_url):
    # Δημόσια σελίδα prothesi/: email → κωδικός SKIADO#### → Αρχείο Διαταγμάτων + πίνακας καταγραφής → αποθήκευση γραμμής
    import json as _j
    API = 'https://script.google.com/macros/s/TESTINTENT/exec'
    dec = {'id': 7, 'no': '520', 'year': '2026', 'date': '2026-11-01', 'matter': 'Διορισμού', 'protocol': '20601 ΠΡΟΘΕΣΗ', 'kind': 'ΕΝ ΕΝΕΡΓΕΙΑ', 'sent': '2026-11-02',
           'people': [{'i': 0, 'name': 'Γεώργιος Δοκιμαστής', 'honorific': 'ΛΣεβ. Αδ.', 'office': 'Μέγας Γραμματεύς', 'label': 'Πρόθεση Διορισμού', 'fee': 150, 'answer': '', 'paid': 0, 'paid_at': '', 'mobile': '', 'email': '', 'free': False},
                      {'i': 1, 'name': 'Νίκος Δεύτερος', 'honorific': '', 'office': 'Μέγας Ξιφοφόρος', 'label': 'Πρόθεση Διορισμού', 'fee': 80, 'answer': '', 'paid': 0, 'paid_at': '', 'mobile': '', 'email': '', 'free': True}]}
    saved = []

    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        if b.get('action') == 'intent_otp_send':
            return route.fulfill(json={'ok': True, 'sent': True})
        if b.get('action') == 'intent_otp_verify':
            return route.fulfill(json={'ok': True, 'session': 's' * 40, 'email': 'v@example.com', 'decrees': [dec]} if b.get('code') == 'SKIADO1234' else {'ok': False, 'error': 'otp_wrong'})
        if b.get('action') == 'intent_save':
            saved.append(b)
            p = dict(dec['people'][b['i']]); p.update({k: b[k] for k in ('answer', 'paid_at', 'mobile', 'email', 'free')}); p['paid'] = float(b['paid'] or 0)
            return route.fulfill(json={'ok': True, 'person': p})
        return route.fulfill(json={'ok': False, 'error': 'unknown_action'})
    page = browser.new_page()
    page.route('**/lodge/portal.json*', lambda r: r.fulfill(json={'api_url': API, 'lodges': []}))
    page.route(API, api)
    page.goto(base_url + 'prothesi/')
    assert 'ΕΝΗΜΕΡΩΣΗ ΠΡΟΘΕΣΗΣ ΔΙΟΡΙΣΜΩΝ' in page.inner_text('h1')
    page.fill('#email', 'v@example.com'); page.click('#send')
    page.wait_for_selector('#step2:not([hidden])')
    page.fill('#code', 'SKIADO0000'); page.click('#verify')
    page.wait_for_selector('text=Λάθος κωδικός')
    page.fill('#code', 'SKIADO1234'); page.click('#verify')
    page.wait_for_selector('#work:not([hidden])')
    assert '520/2026' in page.inner_text('#archive') and '20601 ΠΡΟΘΕΣΗ' in page.inner_text('#archive') and '✓ 02/11/2026' in page.inner_text('#archive')
    s = page.inner_text('#stats')
    assert 'Οφειλόμενα 150€' in s and 'Επί τιμή ΜΔ 1' in s, s
    assert page.locator('tr[data-i="1"] .struck').inner_text() == '80€' and page.locator('tr[data-i="1"] .md').inner_text() == 'ΜΔ'
    r = page.locator('tr[data-i="0"]')
    r.locator('[data-k=answer]').select_option('yes'); r.locator('[data-k=paid]').fill('150'); r.locator('[data-k=paid_at]').fill('2026-11-19')
    r.locator('[data-k=mobile]').fill('6900000000'); r.locator('[data-save]').click()
    page.wait_for_selector('tr[data-i="0"] .saved:has-text("✓ Αποθηκεύτηκε")')
    assert saved[0]['session'] == 's' * 40 and saved[0]['decree_id'] == 7 and saved[0]['answer'] == 'yes' and saved[0]['paid'] == '150' and saved[0]['free'] is False
    assert '✓ 0€' in page.inner_text('tr[data-i="0"] .rem') and 'Κατατέθηκαν 150€' in page.inner_text('#stats')
    page.close()


def test_decree_dress_page_single_brother(app):
    # 👔 Ενδυμασία: σε Διάταγμα με ΕΝΑΝ Αδελφό, σελίδα με τον Οδηγό Ενδυμασίας ανοιχτό στο αξίωμα του Διατάγματος (PDF / Email / WhatsApp)
    app.connect_local()
    app.page.route('https://webappngdsib.github.io/NGLG-DRESS-CODE/**', lambda r: r.fulfill(body='<html><body>dress</body></html>', content_type='text/html'))
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => {
        tx.insert('decree_documents', { decree_no: 980, decree_year: 2026, decree_date: '2026-11-01', matter: 'Απονομής', body: 'x', template_key: 'decree-provincial',
          rules: JSON.stringify({ action: 'award', award_office: 'Σεβάσμιος Διδάσκαλος' }), appointments: JSON.stringify([{ first_name: 'Νίκος', last_name: 'Δοκιμος', honorific: 'Σεβ. Αδ.', email: 'n@example.com' }]) });
        tx.insert('decree_documents', { decree_no: 981, decree_year: 2026, decree_date: '2026-11-02', matter: 'Διορισμού', body: 'y', template_key: 'decree-appoint',
          rules: JSON.stringify({ action: 'appoint', decree_office: 'Μέγας Ξιφοφόρος' }), appointments: JSON.stringify([{ first_name: 'Α', last_name: 'Β', office: 'Μέγας Ξιφοφόρος' }, { first_name: 'Γ', last_name: 'Δ', office: 'Μέγας Ξιφοφόρος' }]) }); }); }""")
    app.go('/decrees')
    assert app.page.locator('tr', has_text='981/2026').locator('a:has-text("👔 Ενδυμασία")').count() == 0  # δύο Αδελφοί
    app.page.locator('tr', has_text='980/2026').locator('a:has-text("👔 Ενδυμασία")').click()
    app.page.wait_for_selector('iframe.dress-frame')
    src = app.page.get_attribute('iframe.dress-frame', 'src')
    assert src.startswith('https://webappngdsib.github.io/NGLG-DRESS-CODE/?') and 'category=craft' in src and 'role=past_wm' in src and 'embed=1' in src, src
    t = app.text()
    assert 'Σεβ. Αδ. Νίκος Δοκιμος · Πρώην Σεβάσμιος Διδάσκαλος' in t and 'PDF / Εκτύπωση' in t and 'WhatsApp μήνυμα' in t
    href = app.page.locator('a:has-text("Αποστολή με Email")').first.get_attribute('href')
    assert 'n%40example.com' in href and 'NGLG-DRESS-CODE' in href, href
    m = app.page.evaluate("""async () => { const x = await import('./modules/decree-dress.js'), {db} = await import('./core/store.js');
      const d = (no, rules, people) => ({ decree_no: no, decree_year: 2026, template_key: 'decree-appoint', rules: JSON.stringify(rules), appointments: JSON.stringify(people) });
      return [x.dressRole(d(1, { action: 'appoint', decree_office: 'Μέγας Γραμματεύς' }, [{}])), x.dressRole(d(2, { action: 'appoint' }, [{ office: 'Επαρχιακός Μέγας Διδάσκαλος' }])),
        x.dressRole(d(3, { action: 'award', award_office: 'Μέγας Ξιφοφόρος' }, [{}])), x.dressRole(d(4, { action: 'appoint' }, [{ office: 'Μέγας Ευχέτης' }])),
        x.dressRole(d(5, { action: 'appoint' }, [{ office: 'Μέγας Επιμελητής του Έτους' }])), x.dressRole(d(6, { action: 'appoint' }, [{ office: 'Μέγας Επιμελητής του Έτους', honorific: 'Σεβ. Αδ.' }]))]; }""")
    assert m == [['grand', 'grand_secretary'], ['province', 'pgm'], ['past', 'past_grand_officer'], ['grand', 'grand_chaplain'], ['stewards', 'steward_bro'], ['stewards', 'steward_wm']], m
    # Τα πλακίδια αριθμούνται κατά ενότητα. Ταυτοποίηση από τη λειτουργία, ανεξάρτητα από την αρίθμηση.
    app.go('/')
    tiles = app.page.locator('.topic .dash > details.dtile')
    assert tiles.count() == 29
    assert app.page.locator('.dash > .dtile:not(.topsecret)').count() == 29
    assert app.page.locator('.topic[data-topic=members] .dash').get_by_text('📜 Επετηρίδα', exact=True).count() == 1
    dress = app.page.locator('[data-topic=decrees] .dress-tile')
    assert '👔 Ενδυμασία' in dress.inner_text()
    assembly = app.page.locator('[data-topic=events] [data-tile=grand-lodge-2026]')
    assert 'ΣΥΝΕΛΕΥΣΗ GALA- ΞΕΝ- ΜΕΤΑΚΙΝΗΣΗ' in assembly.inner_text()
    ext = [('ROYAL ARCH', 'https://webappngdsib.github.io/RA/#latest-updates'), ('GM DATES', 'https://webappngdsib.github.io/Grand-Chancellor/calendar-2027.html'),
           ('SAINT PATRICK', 'https://webappngdsib.github.io/St-Patrick/'), ('PILGRIM', 'https://webappngdsib.github.io/Masonic-Order-of-Pilgrim-Preceptors/'),
           ('DRESS CODE', 'https://webappngdsib.github.io/NGLG-DRESS-CODE/'), ('HISTORY OF NGLG', 'https://webappngdsib.github.io/ORIGIN-AND-REGULARITY-NGLG-CHANCELLOR/'),
           ('MASONIC HISTORY', 'masonic-history/'),
           ('COLLECTION BANNERS', 'https://webappngdsib.github.io/BEYOND-THE-CRAFT-BANNERS/'), ('AMITY PLANET', 'https://nglg-amity-planet.pages.dev/'), ('NGLG LIBRARY', 'https://library.nglgreece.org/')]
    for (name, url), topic in zip(ext, ('bodies', 'events', 'bodies', 'bodies', 'decrees', 'library', 'library', 'library', 'bodies', 'library'), strict=True):
        tile = app.page.locator(f'[data-topic={topic}] .dtile').filter(has_text=name)
        assert tile.count() == 1 and tile.locator('a.dchip-open').get_attribute('href') == url, name
    gs = app.page.locator('[data-topic=members] [data-tile=grand-stewards-site]')
    assert 'GRAND STEWARDS' in gs.inner_text() and gs.locator('a.gs-site').get_attribute('href') == 'https://webappngdsib.github.io/' and gs.locator('a.dchip-open').get_attribute('href') == '#/members/stewards'
    epd = app.page.locator('[data-topic=decrees] [data-tile=epd]')
    assert 'ΕΠΕΤΗΡΙΔΑ ΚΑΙ ΔΙΑΤΑΓΜΑΤΑ' in epd.inner_text() and epd.locator('a.dchip-open').get_attribute('href') == '#/epeteirida-diatagmata'
    ts = app.page.locator('.dash > *').first  # TOP SECRET: πρώτο στην Αρχική, ολόκληρο κόκκινο με χρυσά γράμματα, χωρίς αριθμό (★)
    assert 'TOP SECRET' in ts.inner_text() and ts.locator('a.dchip-open').get_attribute('href') == 'https://webappngdsib.github.io/RA/briefing/' and ts.locator('a.dchip-open').get_attribute('target') == '_blank'
    assert ts.evaluate("(e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e.querySelector('h3')).color, getComputedStyle(e.querySelector('h3'), '::before').content]") == ['rgb(163, 22, 26)', 'rgb(243, 217, 139)', '"★"']
    assert app.page.evaluate("() => { const x = document.querySelectorAll('.dash > *')[1].querySelector('h3'); const c = getComputedStyle(x, '::before'); return c.content; }") == 'counter(dt)'  # τα υπόλοιπα κρατούν την αρίθμησή τους από το 1
    assembly.locator(':scope > summary').click()
    gala = assembly.locator('details.gala-category')
    assert gala.locator('summary').inner_text() == 'ΔΗΛΩΣΗ GALA'
    gala.locator('summary').click()
    assert gala.get_by_role('link', name='Εξαγωγή δηλώσεων').is_visible()
    assert gala.get_by_role('link', name='Φόρμα συμμετοχής').is_visible()
    assert gala.get_by_role('link', name='✎ Διορθώσεις δηλώσεων (admin)').get_attribute('href') == 'https://nglg-gala-registrations.dskiad.workers.dev/admin'
    assert assembly.evaluate('tile => tile.open')
    assert assembly.get_by_role('link', name='Σύνοψη μετακίνησης και διαμονής').get_attribute('href') == 'corfu-2026/#synopsi'
    quick = assembly.locator('.gl-quick')
    quick.get_by_text('Γρήγορη σύνοψη', exact=True).click()
    quick.locator('dd').first.wait_for()
    assert quick.locator('dd').count() == 3
    assert assembly.evaluate('tile => tile.open')
    assert dress.locator('a[href="https://webappngdsib.github.io/NGLG-DRESS-CODE/"]').count() >= 1
    assert dress.locator('a[href="https://webappngdsib.github.io/NGLG-DRESS-CODE/builder.html"]').count() == 1 and 'Builder' in dress.text_content()
    # μενού και Πύλη: σύνδεσμος στον Οδηγό Ενδυμασίας (νέα καρτέλα)
    assert app.page.locator('a[href="https://webappngdsib.github.io/NGLG-DRESS-CODE/"][target=_blank]').count() >= 1


GS_TSV = 'Μιχάλης\tΠαραλλάκτης\t30 Μέγας Επιμελητής\tΗράκλειτος 10\nΑνδρέας\tΔοκιμάκης\t30 Μέγας Επιμελητής\tΔοκιμή 12\nΒασίλειος\tΠαράδειγμος\t30 Μέγας Επιμελητής\tΤεστ 1882 97\nΓεώργιος\tΆγνωστάκης\t30 Μέγας Επιμελητής\tΔοκιμή 12 12\n'


def test_grand_stewards_from_epeteirida_and_registry(app):
    app.connect_local()
    ids = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      return db.save('x', (tx) => {
        const a = tx.insert('member_registry', { surname: 'Δοκιμάκης', first_name: 'Ανδρέας', email: 'a@example.com', mobile: '6900000001', active: 1 });
        const a2 = tx.insert('member_registry', { surname: 'Δοκιμάκης', first_name: 'Ανδρέας', email: 'other@example.com', active: 1 });
        const b = tx.insert('member_registry', { surname: 'Παράδειγμος', first_name: 'Βασίλειος', active: 1 });
        const old = tx.insert('member_registry', { surname: 'Παλαιός', first_name: 'Δημήτριος', active: 1 });
        const c = tx.insert('member_registry', { surname: 'Παραλλάκτης', first_name: 'Μιχαήλ', active: 1 });
        tx.insert('member_lodges', { member_id: c.id, seq: 1, lodge_name: 'ΗΡΑΚΛΕΙΤΟΣ', lodge_number: '10', member_status: 'ΕΝΕΡΓΟ' });
        tx.insert('epeteirida', { aa: 9, member_id: c.id, full_name: 'Παραλλάκτης Μιχαήλ', title: 'Πρώην Μέγας Σημαιοφόρος', active: 0, province: '', current: '' });
        tx.insert('member_lodges', { member_id: a.id, seq: 1, lodge_name: 'ΔΟΚΙΜΗ', lodge_number: '12', member_status: 'ΕΝΕΡΓΟ' });
        tx.insert('member_lodges', { member_id: a2.id, seq: 1, lodge_name: 'ΑΛΛΗ', lodge_number: '5', member_status: 'ΕΝΕΡΓΟ' });
        tx.insert('member_lodges', { member_id: b.id, seq: 1, lodge_name: 'ΤΕΣΤ 1882', lodge_number: '97', member_status: 'ΕΝΕΡΓΟ' });
        tx.insert('epeteirida', { aa: 1, member_id: b.id, full_name: 'Παράδειγμος Βασίλειος', title: 'Μέγας Επιμελητής', active: 0, province: '', current: '' });
        tx.insert('epeteirida', { aa: 2, member_id: old.id, full_name: 'Παλαιός Δημήτριος', title: 'Μέγας Επιμελητής', active: 1, province: 'Χ 1', current: 'Μέγας Επιμελητής 2025–2026' });
        return [a.id, b.id, old.id, c.id]; }); }""")
    a, b, old, c = ids
    n0 = app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').length")
    app.go('/members')
    app.page.click('#gsBtn')
    app.page.wait_for_selector('#gsimp')
    assert 'Παλαιός' in app.text('#gstab')
    app.page.locator('#gsimp summary').click()
    app.page.fill('#gsYear', '2026–2027')
    app.page.fill('#gsPaste', GS_TSV)
    app.page.click('[data-act=save]')
    app.page.wait_for_selector('text=4 · 3 συνδέθηκαν με το Μητρώο')
    t = app.text('#gstab')
    assert 'Δοκιμάκης' in t and ' 12' in t and '1882 97' in t and '2026–2027' in t and 'a@example.com' in t
    assert 'Παλαιός' not in t and 'χωρίς σύνδεση' in t  # ο Άγνωστάκης μένει με το όνομα
    rows = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida')")
    ro = [r for r in rows if r['member_id'] == old][0]
    # «Μιχάλης» = «Μιχαήλ» μέσα στη Στοά 10· χωρίς διπλή γραμμή: το παλιό «Πρώην …» μένει στο Ανώτατο αξίωμα
    rc = [r for r in rows if r['member_id'] == c]
    assert len(rc) == 1 and rc[0]['title'] == 'Μέγας Επιμελητής' and rc[0]['rank'] == 'Πρώην Μέγας Σημαιοφόρος' and rc[0]['active'] == 1
    assert 'ΕπΜΣτ. Αθηνών' in t
    assert app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').length") == n0  # κανένα νέο μέλος
    assert ro['active'] == 0 and ro['title'] == 'Πρώην Μέγας Επιμελητής'
    rb = [r for r in rows if r['member_id'] == b]
    assert len(rb) == 1 and rb[0]['active'] == 1 and rb[0]['province'].endswith('1882 97') and rb[0]['current'] == 'Μέγας Επιμελητής 2026–2027'
    # στο μέλος: κουμπί προς τον κατάλογο· ο συνώνυμος σε άλλη Στοά δεν επηρεάζεται
    app.go(f'/members/{a}')
    assert 'Μέγας Επιμελητής 2026–2027' in app.text('.gs-member')
    app.page.click('#gsMemberBtn')
    app.page.wait_for_selector('#gstab')
    assert [r for r in rows if r['full_name'] == 'Δοκιμάκης Ανδρέας'][0]['member_id'] == a
    # ΕΝ ΕΝΕΡΓΕΙΑ ΜΕΓΑΛΟΙ ΑΞΙΩΜΑΤΙΚΟΙ: ίδια Επετηρίδα, κατά τάξη προβαδίσματος, χωρίς τους Πρώην
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.save('y', (tx) => {"
      " tx.insert('epeteirida', { aa: 3, full_name: 'Γραμματικός Ευάγγελος', title: 'Μέγας Γραμματεύς', active: 1 });"
      " tx.insert('epeteirida', { aa: 4, full_name: 'Πρώτιστος Ζήσης', title: 'Βοηθός Μέγας Διδάσκαλος', active: 0 });"
      " tx.insert('epeteirida', { aa: 5, full_name: 'Πρωηνίδης Ηλίας', title: 'Πρώην Μέγας Ξιφοφόρος', active: 0 }); }); }")
    app.go('/members')
    app.page.click('#goBtn')
    app.page.wait_for_selector('#gotab')
    t = app.text('#gotab')
    assert 'Πρωηνίδης' not in t and 'Παλαιός' not in t and 'Δοκιμάκης' in t
    assert t.index('Πρώτιστος') < t.index('Γραμματικός') < t.index('Δοκιμάκης')
    assert not app.errors, app.errors


def test_grand_steward_set_from_member_page(app):
    app.connect_local()
    mid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      return db.save('x', (tx) => { const m = tx.insert('member_registry', { surname: 'Καρτελάκης', first_name: 'Νικόλαος', active: 1 });
        tx.insert('member_lodges', { member_id: m.id, seq: 1, lodge_name: 'ΘΕΜΙΣΤΟΚΛΗΣ', lodge_number: '96', member_status: 'ΕΝΕΡΓΟ' });
        tx.insert('epeteirida', { aa: 1, member_id: m.id, full_name: 'Καρτελάκης Νικόλαος', title: 'Πρώην Μέγας Οργανιστής', active: 0 });
        return m.id; }); }""")
    app.go(f'/members/{mid}')
    assert app.page.locator('#gsLodge').is_visible()  # πάντα ανοιχτό, μπορντό
    assert app.page.input_value('#gsYearM')
    app.page.fill('#gsYearM', '2026–2027')
    app.page.click('[data-act=gsSet]')
    app.page.wait_for_selector('#gsMemberBtn')
    assert 'Μέγας Επιμελητής 2026–2027' in app.text('.gs-member') and '96' in app.text('.gs-member')
    rows = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida')")
    mine = [r for r in rows if r['member_id'] == mid]
    assert len(mine) == 1 and mine[0]['title'] == 'Μέγας Επιμελητής' and mine[0]['rank'] == 'Πρώην Μέγας Οργανιστής' and mine[0]['active'] == 1
    app.go('/members/stewards')
    assert 'Καρτελάκης' in app.text('#gstab') and '2026–2027' in app.text('#gstab')
    app.go(f'/members/{mid}')
    app.page.click('[data-act=gsOff]')
    app.page.wait_for_selector('.gs-set')
    rows = app.page.evaluate("async () => (await import('./core/store.js')).db.all('epeteirida')")
    mine = [r for r in rows if r['member_id'] == mid]
    assert len(mine) == 1 and mine[0]['title'] == 'Πρώην Μέγας Επιμελητής' and mine[0]['active'] == 0
    assert not app.errors, app.errors


@pytest.mark.parametrize('width', [1280, 1024, 390])
def test_corfu_page_fits_comments_rows_and_pinakio(browser, base_url, width):
    """Κέρκυρα 2026: καμία στήλη δεν κόβεται, σχόλια σε γραμμή πλήρους πλάτους, Πινάκιο ΜΑΞ πράσινο/κόκκινο, PDF A4."""
    ctx = browser.new_context(viewport={'width': width, 'height': 850}, accept_downloads=True)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_selector('#mainTable td.name')
    box = page.evaluate("""() => { const tb = document.querySelector('#mainTable').closest('.tablebox');
      return { scroll: tb.scrollWidth - tb.clientWidth, page: document.documentElement.scrollWidth - innerWidth,
               cols: document.querySelectorAll('#mainTable thead th').length,
               comments: [...document.querySelectorAll('#mainTable tr.crow td')].every(td => td.colSpan === 7) } }""")
    assert box['scroll'] <= 1 and box['page'] <= 1 and box['cols'] == 7 and box['comments'], box
    price = page.evaluate("""() => { records = [{ name: 'ΔΟΚΙΜΑΣΤΗΣ ΕΝΑ', room: 'Δίκλινο' }, { name: 'ΔΟΚΙΜΑΣΤΗΣ ΔΥΟ', room: 'Μονόκλινο' }]; render();
      const p = [...document.querySelectorAll('#mainTable b.price')]; return { n: p.length, text: p[0] && p[0].textContent, weight: p[0] && getComputedStyle(p[0]).fontWeight } }""")
    assert price['n'] == 1 and price['text'] == '45€' and int(price['weight']) >= 700, price
    lbl = page.evaluate("""() => { records = [{ name: 'ΔΟΚΙΜΑΣΤΗΣ ΤΡΙΑ', room: 'Δίκλινο', price_label: 'Ιδιοκτήτης Ξενοδοχείου' }]; render();
      return [...document.querySelectorAll('#mainTable b.price')].map(b => b.textContent) }""")
    assert lbl == ['Ιδιοκτήτης Ξενοδοχείου'], lbl
    # Μακριά επωνυμία Στοάς δίπλα στο αξίωμα: αναδιπλώνεται, δεν ανοίγει τον πίνακα σε κύλιση
    long_lodge = page.evaluate("""() => { records = [{ name: 'ΔΟΚΙΜΑΣΤΗΣ ΤΕΣΣΕΡΑ', title: 'Μέγας Επιμελητής', lodge: 'ΕΛΛΗΝΟΓΛΩΣΣΟΝ ΞΕΝΟΔΟΧΕΙΟΝ 67', room: 'Δίκλινο' }]; render();
      const tb = document.querySelector('#mainTable').closest('.tablebox'); return tb.scrollWidth - tb.clientWidth }""")
    assert long_lodge <= 1, long_lodge
    page.evaluate('load()')
    page.wait_for_function("() => document.querySelectorAll('#mainTable td.name').length > 2")
    # Πινάκιο ΜΑΞ: συνθετικές δηλώσεις → ο πρώτος εν ενεργεία πράσινος (και με υποκοριστικό), οι υπόλοιποι κόκκινοι έντονοι
    page.click('#maxBtn')
    page.wait_for_selector('#maxTable tr.bad')
    res = page.evaluate("""() => { const act = officers.filter(isActive).sort((a, b) => a.rank - b.rank);
      const [sur, first] = act[1].name.split(' ');
      records = [{ name: (first + ' ' + sur).toUpperCase(), declaration_date: '2026-11-20' }, { name: 'ΑΓΝΩΣΤΟΣ ΔΟΚΙΜΑΣΤΙΚΟΣ' }];
      renderMax(); const ok = [...document.querySelectorAll('#maxTable tr.ok')], bad = document.querySelector('#maxTable tr.bad td');
      return { active: act.length, ok: ok.length, okName: ok[0] && ok[0].cells[2].textContent, want: act[1].name,
               bad: document.querySelectorAll('#maxTable tr.bad').length, weight: getComputedStyle(bad).fontWeight,
               red: getComputedStyle(bad).color, extra: document.querySelector('#maxExtra').textContent,
               exc: document.querySelectorAll('#maxTable tr.exc').length,
               excColor: document.querySelector('#maxTable tr.exc td') && getComputedStyle(document.querySelector('#maxTable tr.exc td')).color,
               nick: matchKind({ name: 'ΤΑΣΟΣ ΑΛΜΠΑΝΗΣ' }, { name: 'Αλμπάνης Αναστάσιος' }) } }""")
    assert res['active'] >= 20 and res['ok'] == 1 and res['okName'] == res['want'] and res['bad'] == res['active'] - 1 - res['exc'], res
    assert res['exc'] >= 1 and res['excColor'] == 'rgb(180, 83, 9)', res
    assert int(res['weight']) >= 700 and res['red'] == 'rgb(192, 29, 29)' and 'ΑΓΝΩΣΤΟΣ ΔΟΚΙΜΑΣΤΙΚΟΣ' in res['extra'], res
    assert res['nick'] == 'full', res
    if width == 1280:
        for btn, name in (('#maxPdfBtn', 'Pinakio-MAX'), ('#pdfBtn', 'Metakinisi-Diamoni')):
            with page.expect_download() as dl:
                page.click(btn)
            d = dl.value
            assert name in d.suggested_filename and open(d.path(), 'rb').read(5) == b'%PDF-'
            box = page.locator(btn).locator('xpath=ancestor::section[1]').locator('.pdfready')
            assert box.is_visible() and box.locator('a[download]').count() == 1 and 'έτοιμο' in box.inner_text()
    assert not errors, errors
    ctx.close()


def test_corfu_sync_local_uses_code_gs_rules(tmp_path):
    """Το corfu-2026/tools/sync-local.js εφαρμόζει τους κανόνες του Code.gs (χωρίς να γράψει με --dry-run)."""
    import json as _json, subprocess as _sp
    body = ('Πσεβ. Αδ. Μεγάλε Γραμματέα,\n\nΕπιθυμώ να σας ενημερώσω ότι δεν θα κάνω χρήση του λεωφορείου, θα μεταβώ με δικό μου μέσο.\n'
            'Επιθυμώ να παραμείνω μόνος μου σε δίκλινο δωμάτιο.\n\nΜε αδελφικούς χαιρετισμούς,\n\nΔοκιμαστής Δοκιμαστικός')
    msgs = [
        {'subject': 'Μετακίνηση και διαμονή', 'from': 'GS <grand.secretary@nglgreece.gr>', 'cc': 'test@example.org', 'body': body, 'date': '2026-11-21T08:00:00Z'},
        {'subject': 'ΜΕΤΑΚΙΝΗΣΗ ΚΕΡΚΥΡΑ ΑΡΝΗΤΗΣ ΔΟΚΙΜΑΣΤΙΚΟΣ', 'from': 'a <no@example.org>', 'cc': '', 'body': 'Δυστυχώς δεν θα μπορέσω.', 'date': '2026-11-21T08:00:00Z'},
        {'subject': 'ΜΕΤΑΚΙΝΗΣΗ ΚΕΡΚΥΡΑ Τάδε Δείνα', 'from': 'GS <grand.secretary@nglgreece.gr>', 'cc': '', 'body': 'Σας έχω συμπεριλάβει στη μετακίνηση.', 'date': '2026-11-21T08:00:00Z'},
        {'subject': 'Re: ΜΕΤΑΚΙΝΗΣΗ ΚΕΡΚΥΡΑ', 'from': 'b <yes@example.org>', 'cc': '', 'body': 'Δηλώνω συμμετοχή', 'date': '2026-11-21T08:00:00Z'},
    ]
    f = tmp_path / 'messages.json'
    f.write_text(_json.dumps(msgs, ensure_ascii=False), encoding='utf-8')
    out = _sp.run(['node', str(ROOT / 'corfu-2026' / 'tools' / 'sync-local.js'), str(f), '--dry-run'], capture_output=True, text=True, check=True)
    r = _json.loads(out.stdout)
    assert r['added'] == ['ΔΟΚΙΜΑΣΤΗΣ ΔΟΚΙΜΑΣΤΙΚΟΣ'] and r['written'] is False, r


def test_corfu_reminder_subject_pattern_is_recognised(tmp_path):
    """Το μοτίβο της υπενθύμισης «Διαμονή - Μετακίνηση Ονοματεπώνυμο» αναγνωρίζεται σωστά (όνομα, μέσο, δωμάτιο)."""
    import json as _json, subprocess as _sp
    msgs = [
        {'subject': 'Διαμονή - Μετακίνηση Δοκιμαστής Πρώτος', 'from': 'a <a1@example.org>', 'cc': '', 'date': '2026-11-22T08:00:00Z',
         'body': 'Επιθυμώ να έρθω με το λεωφορείο της ΕΜΣτΕ. Θα διαμείνω φιλοξενούμενος της ΕΜΣτΕ σε δίκλινο με άλλον αδελφό.'},
        {'subject': 'ΔΙΑΜΟΝΗ-ΜΕΤΑΚΙΝΗΣΗ ΔΟΚΙΜΑΣΤΗΣ ΔΕΥΤΕΡΟΣ', 'from': 'b <b2@example.org>', 'cc': '', 'date': '2026-11-22T08:00:00Z',
         'body': 'Θα έρθω με ιδιωτικό μέσο. Επιθυμώ να μείνω σε δίκλινο αποκλειστικά για εμένα, με κόστος 45€ ανά βραδιά.'},
    ]
    f = tmp_path / 'messages.json'
    f.write_text(_json.dumps(msgs, ensure_ascii=False), encoding='utf-8')
    script = ROOT / 'corfu-2026' / 'Code.gs'
    js = """const fs=require('fs'),vm=require('vm');const M=JSON.parse(fs.readFileSync(process.argv[1],'utf8')).map(m=>({getSubject:()=>m.subject,getFrom:()=>m.from,getCc:()=>m.cc,getPlainBody:()=>m.body,getDate:()=>new Date(m.date)}));
const sb={console,Map,Set,Date,JSON,String,Number,Array,Object,Error,RegExp,GmailApp:{search:(q,s)=>s?[]:[{getMessages:()=>M}]},Utilities:{formatDate:d=>d.toISOString().slice(0,10)}};
vm.createContext(sb);vm.runInContext(fs.readFileSync(process.argv[2],'utf8')+';this.r=extractDeclarations_({});',sb);console.log(JSON.stringify(sb.r));"""
    out = _sp.run(['node', '-e', js, str(f), str(script)], capture_output=True, text=True, check=True)
    r = {x['name']: x for x in _json.loads(out.stdout)}
    assert set(r) == {'ΔΟΚΙΜΑΣΤΗΣ ΠΡΩΤΟΣ', 'ΔΟΚΙΜΑΣΤΗΣ ΔΕΥΤΕΡΟΣ'}, r
    one, two = r['ΔΟΚΙΜΑΣΤΗΣ ΠΡΩΤΟΣ'], r['ΔΟΚΙΜΑΣΤΗΣ ΔΕΥΤΕΡΟΣ']
    assert one['room'] == 'Δίκλινο' and 'Ιδιωτικό' not in one['travel'] and 'Μόνος' not in one['comments'], one
    assert two['room'] == 'Δίκλινο' and 'Ιδιωτικό' in two['travel'] and 'Μόνος σε δίκλινο' in two['comments'], two


def test_corfu_reminder_page_lists_undeclared_officers(app):
    """Εφαρμογή → #/corfu: εν ενεργεία ΜΑΞ χωρίς δήλωση, email από το Μητρώο, ένα email με όλους σε Bcc."""
    app.connect_local().go('/corfu')
    app.page.wait_for_selector('text=Υπενθύμιση σε όσους δεν δήλωσαν')
    t = app.text()
    assert 'Ευγενική Υπενθύμιση' in app.page.input_value('#cfSubj')
    assert 'Διαμονή - Μετακίνηση' in app.page.input_value('#cfBody') and '45€' in app.page.input_value('#cfBody')
    assert 'όλοι σε Bcc' in t and 'εν ενεργεία' in t and 'Προσθήκη παραλήπτη από το Μητρώο' in t
    rows = app.page.evaluate("""async () => { const m = await import('./modules/corfu-remind.js');
      const offs = [{ name: 'Δοκιμαστής Πρώτος', title: 'Μέγας Α', group: 'Μέγας Α' }, { name: 'Δοκιμαστής Δεύτερος', title: 'Μέγας Β', group: 'Μέγας Β' },
                    { name: 'Παλαιός Τρίτος', title: 'Πρώην Μέγας Γ', group: 'Πρώην Μέγας Γ' }];
      offs.push({ name: 'Απών Τέταρτος', title: 'Μέγας Δ', group: 'Μέγας Δ' });
      return m.remindRows([{ name: 'ΠΡΩΤΟΣ ΔΟΚΙΜΑΣΤΗΣ' }], offs, [{ name: 'Απών Τέταρτος', reason: 'Εξωτερικό' }]).map(x => [x.name, x.status]) }""")
    assert rows == [['Δοκιμαστής Πρώτος', 'ok'], ['Δοκιμαστής Δεύτερος', 'pending'], ['Απών Τέταρτος', 'exc']], rows
    # ο επίσημος κατάλογος (30 εν ενεργεία — ο Ασπιώτης απεβίωσε) φορτώνεται· ο Νικολαΐδης (δικαιολογημένα απών) δεν είναι προεπιλεγμένος παραλήπτης
    app.page.wait_for_selector('#cfRows tr')
    info = app.page.evaluate("""() => ({ n: document.querySelectorAll('#cfRows tr').length,
      nik: [...document.querySelectorAll('#cfRows tr')].filter(t => t.textContent.includes('Νικολαΐδης')).map(t => [t.textContent.includes('Δικαιολογημένη'), t.querySelector('input').checked]) })""")
    assert info['n'] == 30 and info['nik'] == [[True, False]], info


def test_grand_lodge_tile_related_letters(app):
    """Πλακίδιο «Μεγάλη Συνέλευση 19 Δεκεμβρίου 2026»: σχετικές επιστολές 20599 / 20597 με όνομα αρχείου και άνοιγμα με κλικ."""
    app.connect_local()
    app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      await db.save('δοκιμή', (tx) => { tx.insert('letters', { subject: 'Μετακίνηση ΜΑΞ Κέρκυρα', protocol_no: '20599', protocol_seq: 20599, letter_date: '2026-11-17', status: 'ready' }); }); }""")
    app.go('/')
    tile = app.page.locator('[data-tile="grand-lodge-2026"]')
    tile.locator(':scope > summary').click()
    links = tile.locator('.gl-letters a')
    assert links.count() == 2, tile.inner_text()
    first = links.nth(0)
    assert 'Επιστολή 20599' in first.inner_text() and 'Μετακίνηση ΜΑΞ Κέρκυρα' in first.inner_text() and first.get_attribute('href').startswith('#/letters/')
    assert links.nth(1).get_attribute('href') == '#/letters?q=20597'  # δεν υπάρχει στο τοπικό Αρχείο → αναζήτηση
    first.click()
    app.page.wait_for_url(re.compile(r'.*#/letters/\d+$'))
    app.page.wait_for_selector('main h1, .lbar, .print-area')
    assert 'Η σελίδα δεν βρέθηκε' not in app.text()


def test_nameday_second_date_marios(app):
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      return db.save('x', (tx) => { tx.insert('member_registry', { surname: 'Εορτάκης', first_name: 'Μάριος', email: 'm@example.com', active: 1 });
        tx.insert('namedays', { name: 'Μάριος-θρασυβουλος', name_key: 'μαριοσ', official: 'Μάριος', md: '01-19', easter: null, rule: '' }); }); }""")
    r = app.page.evaluate("""async () => { const n = await import('./modules/namedays.js'); const y = new Date().getFullYear();
      const f = (md) => n.celebrants(`${y}-${md}`, `${y}-${md}`).flatMap((g) => g.members.map((m) => m.surname));
      return [f('11-21'), f('03-13'), f('01-19')]; }""")
    assert 'Εορτάκης' in r[0] and 'Εορτάκης' in r[1] and 'Εορτάκης' not in r[2], r
    assert not app.errors, app.errors



def test_nameday_second_date_iakovos(app):
    """Ιάκωβος (και James): εορτάζει 23/10 και 22/11 (Όσιος Ιάκωβος ο εν Ευβοία)."""
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      return db.save('x', (tx) => { tx.insert('member_registry', { surname: 'Ιακωβάκης', first_name: 'Ιάκωβος', email: 'i@example.com', active: 1 });
        tx.insert('member_registry', { surname: 'Greenakis', first_name: 'James Francis', email: 'j@example.com', active: 1 }); }); }""")
    r = app.page.evaluate("""async () => { const n = await import('./modules/namedays.js'); const y = new Date().getFullYear();
      const f = (md) => n.celebrants(`${y}-${md}`, `${y}-${md}`).flatMap((g) => g.members.map((m) => m.surname));
      return [f('11-22'), f('10-23')]; }""")
    assert {'Ιακωβάκης', 'Greenakis'} <= set(r[0]) and {'Ιακωβάκης', 'Greenakis'} <= set(r[1]), r
    assert not app.errors, app.errors


def test_greeting_feast_reference(app):
    """Ευχές: αναφορά στην εορτή της ημέρας — «Σήμερα, 22 Νοεμβρίου, είναι η μνήμη του Οσίου Ιακώβου του εν Ευβοία.»"""
    app.connect_local()
    r = app.page.evaluate("""async () => { const n = await import('./modules/namedays.js'); const { db } = await import('./core/store.js');
      const { today } = await import('./core/util.js'); const y = today().slice(0, 4);
      await db.save('x', (tx) => { tx.insert('namedays', { name: 'Δοκιμάσιος', name_key: 'δοκιμασιοσ', official: 'Δοκιμάσιος', md: '05-05', feast: 'η μνήμη του Αγίου Δοκιμασίου' }); });
      return [n.feastSentence('Ιάκωβος', `${y}-11-22`), n.feastSentence('Δοκιμάσιος', `${y}-05-05`), n.feastSentence('Άγνωστος', `${y}-05-05`),
              n.feastSentence('Ιάκωβος', today().slice(5) === '11-22' ? today() : 'x'), db.setting('greet_body')]; }""")
    assert r[0].endswith('22 Νοεμβρίου είναι η μνήμη του Οσίου Ιακώβου του εν Ευβοία.') or r[0].endswith('22 Νοεμβρίου ήταν η μνήμη του Οσίου Ιακώβου του εν Ευβοία.') or r[0].startswith('Σήμερα, 22 Νοεμβρίου, είναι'), r
    assert 'η μνήμη του Αγίου Δοκιμασίου.' in r[1] and r[2] == '', r
    assert '{Αναφορά Εορτής}' in r[4], r[4]
    assert not app.errors, app.errors

def test_corfu_correction_email_replaces_declaration(tmp_path):
    """«… - διόρθωση» από υπηρεσιακή διεύθυνση: ίδιο πρόσωπο (όχι νέο όνομα), email από το cc, σημειώσεις της διόρθωσης."""
    import json as _json, subprocess as _sp
    base = 'Σας ενημερώνω ότι θα μετακινηθώ με ιδιωτικό όχημα και δεν θα κάνω χρήση του λεωφορείου.\nΕπιθυμώ να διαμείνω '
    msgs = [
        {'subject': 'ΔΙΑΜΟΝΗ – ΜΕΤΑΚΙΝΗΣΗ ΔΟΚΙΜΑΣΤΗΣ ΠΕΜΠΤΟΣ', 'from': 'GS <grand.secretary@nglgreece.gr>', 'cc': 'grand.chancellor@nglgreece.gr',
         'body': base + 'μόνος σε δίκλινο δωμάτιο.', 'date': '2026-11-21T07:00:00Z'},
        {'subject': 'ΔΙΑΜΟΝΗ – ΜΕΤΑΚΙΝΗΣΗ ΔΟΚΙΜΑΣΤΗΣ ΠΕΜΠΤΟΣ -διόρθωση', 'from': 'GC <grand.chancellor@nglgreece.gr>', 'cc': 'pemptos@example.org, grand.chancellor@nglgreece.gr',
         'body': base + 'σε δίκλινο δωμάτιο μαζί με την σύντροφό μου.', 'date': '2026-11-21T11:00:00Z'},
        {'subject': 'ΜΕΤΑΚΙΝΗΣΗ ΚΕΡΚΥΡΑ ΔΟΚΙΜΑΣΤΗΣ ΕΚΤΟΣ', 'from': 'x <x@example.org>', 'cc': '',
         'body': 'Δηλώνω συμμετοχή. Θα είμαι μόνος (χωρίς συνοδό), σε δίκλινο.', 'date': '2026-11-21T08:00:00Z'},
    ]
    f = tmp_path / 'messages.json'
    f.write_text(_json.dumps(msgs, ensure_ascii=False), encoding='utf-8')
    js = """const fs=require('fs'),vm=require('vm');const M=JSON.parse(fs.readFileSync(process.argv[1],'utf8')).map(m=>({getSubject:()=>m.subject,getFrom:()=>m.from,getCc:()=>m.cc,getPlainBody:()=>m.body,getDate:()=>new Date(m.date)}));
const sb={console,Map,Set,Date,JSON,String,Number,Array,Object,Error,RegExp,GmailApp:{search:(q,s)=>s?[]:[{getMessages:()=>M}]},Utilities:{formatDate:d=>d.toISOString().slice(0,10)}};
vm.createContext(sb);vm.runInContext(fs.readFileSync(process.argv[2],'utf8')+';this.r=extractDeclarations_({});',sb);console.log(JSON.stringify(sb.r));"""
    out = _sp.run(['node', '-e', js, str(f), str(ROOT / 'corfu-2026' / 'Code.gs')], capture_output=True, text=True, check=True)
    r = {x['name']: x for x in _json.loads(out.stdout)}
    assert set(r) == {'ΔΟΚΙΜΑΣΤΗΣ ΠΕΜΠΤΟΣ', 'ΔΟΚΙΜΑΣΤΗΣ ΕΚΤΟΣ'}, list(r)
    p = r['ΔΟΚΙΜΑΣΤΗΣ ΠΕΜΠΤΟΣ']
    assert p['email'] == 'pemptos@example.org' and 'Με συνοδό' in p['comments'] and 'Μόνος' not in p['comments'], p
    assert 'Με συνοδό' not in r['ΔΟΚΙΜΑΣΤΗΣ ΕΚΤΟΣ']['comments'], r['ΔΟΚΙΜΑΣΤΗΣ ΕΚΤΟΣ']


def test_corfu_check_member_reports_epeteirida_registry_and_stewards(tmp_path):
    """Κάθε νέος δηλών ελέγχεται σε Επετηρίδα, Γενικό Μητρώο και λίστα Επιμελητών (υποκοριστικά: Φώτης → Φώτιος)."""
    import subprocess
    d = tmp_path / 'data'
    d.mkdir()
    (d / 'epeteirida.json').write_text(json.dumps([
        {'full_name': 'Δοκιμάκης Φώτιος', 'title': 'Μέγας Επιμελητής', 'active': 1, 'province': 'ΔΟΚΙΜΗ 1',
         'current': 'Μέγας Επιμελητής 2026–2027', 'member_id': 7}], ensure_ascii=False), encoding='utf-8')
    (d / 'member_registry.json').write_text(json.dumps([
        {'id': 7, 'registry_no': 1, 'surname': 'Δοκιμάκης', 'first_name': 'Φώτιος', 'degree': 'ΔΙΔΑΣΚΑΛΟΣ', 'active': 1}],
        ensure_ascii=False), encoding='utf-8')
    (d / 'member_lodges.json').write_text(json.dumps([
        {'member_id': 7, 'lodge_name': 'ΔΟΚΙΜΗ', 'lodge_number': '1', 'member_status': '1. ΤΑΚΤΙΚΟ'}], ensure_ascii=False), encoding='utf-8')
    root = Path(__file__).resolve().parent.parent
    out = subprocess.run(['python3', str(root / 'corfu-2026/tools/check-member.py'), '--data', str(d), 'ΔΟΚΙΜΑΚΗΣ ΦΩΤΗΣ', 'ΑΓΝΩΣΤΟΣ ΚΑΠΟΙΟΣ'],
                         capture_output=True, text=True, check=True).stdout
    first, second = out.split('━━ ΑΓΝΩΣΤΟΣ')
    assert 'Λίστα Επιμελητών : Μέγας Επιμελητής — Στ. ΔΟΚΙΜΗ 1' in first
    assert 'Γενικό Μητρώο    : #1 Δοκιμάκης Φώτιος' in first and 'ΔΟΚΙΜΗ 1 (1. ΤΑΚΤΙΚΟ)' in first
    assert '⇒ Ιδιότητα       : Μέγας Επιμελητής — Στ. ΔΟΚΙΜΗ 1' in first
    assert 'ΟΧΙ εν ενεργεία ΜΑΞ' in second and 'δεν βρέθηκε' in second


def test_corfu_shared_double_without_charge_hides_45():
    """Δίκλινο που μοιράζονται δύο Μεγάλοι Αξιωματικοί (no_charge) — χωρίς «45€» δίπλα στο όνομα."""
    ov = json.loads((Path(__file__).resolve().parent.parent / 'corfu-2026/overrides.json').read_text(encoding='utf-8'))
    shared = {x.get('name_fix') or x['name'] for x in ov['overrides'] if x.get('no_charge')}
    assert {'ΦΩΤΙΟΣ ΛΑΓΙΟΣ', 'ΚΩΝΣΤΑΝΤΙΝΟΣ ΑΔΑΜΑΚΟΣ'} <= shared


def test_corfu_reminder_uses_only_primary_registry_email(app):
    """Υπενθύμιση Κέρκυρας: μόνο το κύριο email του Μητρώου — όχι τα «Άλλα email» (π.χ. εταιρικό)."""
    app.connect_local().go('/corfu')
    app.page.wait_for_selector('text=Υπενθύμιση σε όσους δεν δήλωσαν')
    rows = app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('member_registry', { surname: 'Δοκιμάκος', first_name: 'Ευάγγελος', email: 'kyrio@example.com',
        other_emails: 'etairiko@example.com', active: 1 }); });
      const m = await import('./modules/corfu-remind.js');
      return m.remindRows([], [{ name: 'Δοκιμάκος Ευάγγελος', title: 'Μέγας Δοκιμαστής' }], []).map(x => x.emails) }""")
    assert rows == [['kyrio@example.com']], rows


def test_letter_cc_provinces_and_centre_lodges(app):
    # Έτοιμη κοινοποίηση (Κοιν.): Επαρχιακές Μεγάλες Γραμματείες (χωρίς την Εθνική) και Στοές Κέντρου (Ρυθμίσεις: αριθμοί)
    app.connect_local()
    g = app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('lodges', { number: '9', name: 'ΙΣΙΣ', email: 'isis@example.com', status: 'Ενεργή' });
        tx.insert('lodges', { number: '91', name: 'ΕΛΛΗΝΩΝ ΗΡΩΩΝ', secretary_email: 'heroes@example.com', status: 'Ενεργή' });
        tx.insert('lodges', { number: '92', name: 'ΑΛΛΗ', email: 'other@example.com', status: 'Ενεργή' }); });
      const p = await import('./core/pickers.js'); const a = p.recipientGroup('prov_secretariats'), c = p.recipientGroup('centre_lodges');
      return [a.field, a.emails, c.field, c.emails]; }""")
    assert g[0] == 'cc' and 'athens.secretary@nglgreece.gr' in g[1] and 'ionian.secretary@nglgreece.gr' in g[1] and 'grand.secretary@nglgreece.gr' not in g[1], g
    assert g[2] == 'cc' and sorted(g[3]) == ['heroes@example.com', 'isis@example.com'], g
    app.page.evaluate("""async () => { const gm = await import('./core/gmail.js');
      window.__res = gm.confirmSend({ from: 'info@example.com', msg: { to: 'x@example.com', cc: '', bcc: '', subject: 'Θ', body: 'Κ' }, editable: true }); }""")
    app.page.wait_for_selector('.send-edit [data-group="centre_lodges"]')
    assert 'Κοιν.: 🏛 Στοές Κέντρου' in app.page.inner_text('.send-edit [data-group="centre_lodges"]')
    app.page.click('.send-edit [data-group="prov_secretariats"]'); app.page.click('.send-edit [data-group="centre_lodges"]')
    app.page.click('.send-edit [data-yes]')
    r = app.page.evaluate('() => window.__res')
    assert 'isis@example.com' in r['cc'] and 'piraeus.secretary@nglgreece.gr' in r['cc'] and 'isis@example.com' not in r['bcc'], r


def test_officers_notify_groups_and_editable_send_preview(app):
    """📣 Ενημέρωση Μεγάλων Αξιωματικών: ομάδες από Επετηρίδα + κύριο email Μητρώου· η προεπισκόπηση διορθώνει διευθύνσεις/θέμα/κείμενο."""
    app.connect_local().go('/notify-officers')
    app.page.wait_for_selector('#onSubj')
    app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      await db.save('x', (tx) => {
        const a = tx.insert('member_registry', { surname: 'Θησαυράκης', first_name: 'Παύλος', email: 'kyrio@example.com', other_emails: 'allo@example.com', active: 1 }).id;
        const b = tx.insert('member_registry', { surname: 'Επιμελάκης', first_name: 'Στέφανος', email: 'epim@example.com', active: 1 }).id;
        tx.insert('epeteirida', { aa: 1, active: 1, title: 'Μέγας Θησαυροφύλαξ', full_name: 'Θησαυράκης Παύλος', member_id: a });
        tx.insert('epeteirida', { aa: 2, active: 1, title: 'Μέγας Επιμελητής', full_name: 'Επιμελάκης Στέφανος', province: 'ΔΟΚΙΜΗ 1', member_id: b }); }); }""")
    g = app.page.evaluate("""async () => { const p = await import('./core/pickers.js');
      return [p.recipientGroup('officers').emails, p.recipientGroup('stewards').emails] }""")
    assert g == [['kyrio@example.com'], ['epim@example.com']], g
    # επεξεργάσιμη προεπισκόπηση: + ομάδα Επιμελητών, νέο θέμα, νέο κείμενο → το μήνυμα που επιστρέφει έχει τις διορθώσεις
    app.page.evaluate("""async () => { const g = await import('./core/gmail.js');
      window.__res = g.confirmSend({ from: 'info@example.com', msg: { to: '', cc: '', bcc: 'kyrio@example.com', subject: 'Αρχικό', body: 'Κείμενο' }, editable: true }); }""")
    app.page.wait_for_selector('.send-edit [data-group="stewards"]')
    app.page.click('.send-edit [data-group="stewards"]')
    app.page.fill('.send-edit .ms-input[data-f="subject"]', 'Νέο θέμα')
    app.page.fill('.send-edit .ms-body', 'Νέο κείμενο')
    app.page.fill('.send-edit .ms-input[data-f="cc"]', 'xeirografo@example.com')
    app.page.click('.send-edit [data-yes]')
    r = app.page.evaluate('() => window.__res')
    assert r['subject'] == 'Νέο θέμα' and r['body'] == 'Νέο κείμενο' and r['cc'] == 'xeirografo@example.com', r
    assert 'epim@example.com' in r['bcc'] and 'kyrio@example.com' in r['bcc'] and r['to'] == 'info@example.com', r
    assert not app.errors, app.errors


def test_corfu_bus_seats_counter(browser, base_url):
    """Κέρκυρα: μετρητής «🚌 Θέσεις λεωφορείου» στην κορυφή — χωρίς ιδιωτικά μέσα, κατοίκους και όσους δεν δήλωσαν μέσο."""
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_selector('#mainTable td.name')
    r = page.evaluate("""() => { records = [{ name: 'Α Α', travel: '18–20/12/2026' }, { name: 'Β Β', travel: '18–20/12/2026' },
        { name: 'Γ Γ', travel: 'Ιδιωτικό όχημα (όχι πούλμαν)' }, { name: 'Δ Δ', travel: 'Κάτοικος Κέρκυρας' },
        { name: 'Ε Ε', travel: 'Δεν δηλώθηκε τρόπος μετακίνησης' }]; render();
      return [document.querySelector('#nBus').textContent, document.querySelector('#nCar').textContent, document.querySelector('#nUnknown').textContent,
              document.querySelector('#mUnknown').hidden, [...document.querySelectorAll('#mainTable td.tr')].map(td => td.textContent)] }""")
    assert r[:4] == ['2', '1', '1', False], r
    assert '❓ Δεν δηλώθηκε' in r[4] and r[4].count('🚌 Λεωφορείο') == 2, r
    summary = page.evaluate("""() => {
      records[0] = {...records[0], room: 'Δίκλινο', no_charge: true};
      records[1] = {...records[1], room: 'Δίκλινο', no_charge: true};
      records[2] = {...records[2], room: 'Δίκλινο — μόνος'};
      records[3] = {...records[3], room: 'Δίκλινο — με αδελφό', shared_room_pending: true};
      render();
      return logisticsSummary();
    }""")
    assert summary == {'bus': 2, 'privateRoom': 1, 'sharedBeds': 2, 'shared': 1, 'paid': 1, 'special': 1}
    assert page.locator('#nShared').inner_text() == '1'
    assert page.locator('#nPaid').inner_text() == '1'
    assert page.locator('#mainTable .price').all_text_contents() == ['45€']

    assert not errors, errors
    page.close()


def test_corfu_room_plan_groups_roommates_and_totals(browser, base_url):
    """Κέρκυρα: «Πίνακας Διαμονής» — ζεύγη συγκατοίκων σε ένα δωμάτιο, 45€ στα δωμάτια με 1 αδελφό, σύνολα ΕΜΣτΕ/διαμενόντων."""
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_selector('#roomTable td.who')
    r = page.evaluate("""() => { records = [
        { name: 'Α Α', travel: '18–20/12/2026', room: 'Δίκλινο', no_charge: true, roommate: 'Β Β' },
        { name: 'Β Β', travel: '18–20/12/2026', room: 'Δίκλινο', no_charge: true, roommate: 'Α Α' },
        { name: 'Γ Γ', travel: 'Ιδιωτικό όχημα', room: 'Δίκλινο — μόνος' },
        { name: 'Δ Δ', travel: 'Κάτοικος Κέρκυρας', room: 'Δεν χρειάζεται' }]; render();
      return { rows: [...document.querySelectorAll('#roomTable tbody tr')].map(tr => tr.textContent),
               totals: document.querySelector('#roomTotals') && document.querySelector('#roomTotals').textContent } }""")
    assert r['rows'] == ['Δωμάτιο 1Α Α κ. Β Β18/1220/122ΕΜΣτΕ 180 €2 × 90 €', 'Δωμάτιο 2Γ Γ18/1220/122ΕΜΣτΕ 90 € · 2 × 45 €αδελφός 90 €2 × 45 €'], r
    # σύνολα: 1) ΕΜΣτΕ (συγκατοίκηση 180 € + μερίδιο 45 € × 2 = 90 €), 2) διαμένοντες 90 €, 3) εισπράξεις ξενοδοχείου
    t = r['totals']
    assert t is None  # «Σύνολα διαμονής» καταργήθηκαν (15/12/2026)
    bus = page.evaluate("() => [...document.querySelectorAll('#busTable td.name')].map(td => td.textContent)")
    assert bus == ['Α Α', 'Β Β'], bus
    mob = page.evaluate("""() => { localStorage.setItem('corfu2026-registry-emails', JSON.stringify({ map: {}, mobiles: { 'Α Α': '6900000000' } }));
      loadRegEmails(); render(); const t = document.querySelector('#busTable tbody').textContent; localStorage.removeItem('corfu2026-registry-emails'); return t }""")
    assert '6900000000' in mob and '🔎 Μητρώο' in mob, mob
    assert not errors, errors
    page.close()

def test_decree_catalog_affiliation_logo_and_edit(app):
    app.connect_local()
    seeded = app.page.evaluate("""async () => {
      const { db } = await import('./core/store.js');
      const bytes = new Uint8Array(await (await fetch('./img/seal.png')).arrayBuffer());
      return db.save('test', (tx) => {
        tx.insert('letter_templates', { name: 'Επιστολή σχετικά με διατάγματα', active: 1 });
        tx.insert('letter_templates', { name: 'Ανενεργό διάταγμα', active: 0 });
        const tpl = tx.insert('letter_templates', { name: 'Διάταγμα δοκιμής', active: 1, subject: 'Για {Κωδικός}', body: '{Περί}: {Κωδικός}' });
        tx.putFile('lodges/test-logo.png', bytes);
        const lodge = tx.insert('lodges', { name: 'Δοκιμαστική', number: '998', orient: 'Αθηνών', email: 'lodge@example.com', logo_file: 'lodges/test-logo.png' });
        return { tpl: tpl.id, lodge: lodge.id };
      });
    }""")
    app.go('/decrees/new?kind=decree-general')
    options = app.page.locator('#dTemplate option').all_text_contents()
    assert 'Διάταγμα δοκιμής' in options
    assert 'Ανενεργό διάταγμα' not in options and 'Επιστολή σχετικά με διατάγματα' not in options
    app.page.select_option('#dTemplate', f'template-{seeded["tpl"]}')
    app.page.fill('[data-decree-field="Κωδικός"]', 'ΚΔ-10')
    app.page.wait_for_function("document.querySelector('#dprev').textContent.includes('Για ΚΔ-10: ΚΔ-10')")
    app.page.select_option('#dTemplate', label='ΔΙΑΤΑΓΜΑ ΥΠΑΓΩΓΗΣ ΣΤΟΑΣ')
    app.page.select_option('#dLodge', str(seeded['lodge']))
    app.page.fill('[data-decree-field="Νέα υπαγωγή"]', 'Επαρχία Δοκιμής')
    assert app.page.input_value('[name=g_to_email]') == 'lodge@example.com'
    app.page.wait_for_selector('#dprev img.decree-lodge-logo[src]')
    logo = app.page.locator('#dprev .decree-lodge-logo')
    logo.scroll_into_view_if_needed()
    box = logo.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    app.page.mouse.move(x, y)
    app.page.mouse.down()
    app.page.mouse.move(x - 15, y + 10, steps=3)
    app.page.mouse.up()
    left = float(app.page.input_value('[name=logo_x]'))
    top = float(app.page.input_value('[name=logo_y]'))
    assert left < 170 and top > 15
    app.page.select_option('#dLogoMode', 'upload')
    app.page.set_input_files('#dLogoFile', 'img/header_emblem.png')
    app.page.wait_for_selector('#dprev img.decree-lodge-logo[src^="data:"]')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/1')
    assert 'Δοκιμαστική» υπ’ αριθμ. 998' in app.text('.print-area')
    saved_logo = app.page.locator('.print-area .decree-lodge-logo')
    assert saved_logo.get_attribute('data-dfile').startswith('decrees/logos/')
    with app.page.expect_download() as docx:
        app.click('Word')
    from zipfile import ZipFile
    with ZipFile(docx.value.path()) as archive:
        assert b'wp:anchor' in archive.read('word/document.xml')
    app.go('/decrees/1/edit')
    assert app.page.input_value('#dLodge') == str(seeded['lodge'])
    assert float(app.page.input_value('[name=logo_x]')) == left
    assert float(app.page.input_value('[name=logo_y]')) == top
    app.page.fill('[data-decree-field="Νέα υπαγωγή"]', 'Διορθωμένη Επαρχία')
    app.page.get_by_role('button', name='Αποθήκευση Διατάγματος').click()
    app.page.wait_for_url('**/#/decrees/1')
    assert 'Διορθωμένη Επαρχία' in app.text('.print-area')


def test_decree_characterize_artwork_positions_and_persistence(app):
    app.connect_local()
    lodge_id = app.page.evaluate("""async () => {
      const { db } = await import('./core/store.js');
      return db.save('test', (tx) => tx.insert('lodges', { name: 'ΔΟΚΙΜΗ', number: '998' }).id);
    }""")
    app.go('/decrees/new')
    app.page.select_option('#dAction', 'characterize')
    assert app.page.input_value('#dTemplate') == 'decree-general'
    assert app.page.locator('#appointPart').is_hidden()
    intro = app.page.locator('#dPreambleText')
    assert 'Κανόνας 61, 62 και 128' in intro.input_value()
    assert app.page.locator('#dPreamble .richbar [data-w=clear]').is_visible()
    intro_text = intro.input_value().replace('των Συνταγμάτων και Κανονισμών,', '[i]των Συνταγμάτων και Κανονισμών,[/i]')
    intro.fill(intro_text)
    app.page.select_option('[name=preamble_align]', 'left')
    app.page.fill('[name=preamble_top]', '4')
    app.page.fill('[name=preamble_left]', '8')
    app.page.fill('[name=preamble_right]', '12')
    labels = app.page.locator('#dLodge option').all_text_contents()
    assert all(label.startswith('Συμβολική Στοά') for label in labels[1:])
    app.page.select_option('#dLodge', str(lodge_id))
    assert 'ΔΟΚΙΜΗ · αρ. 998' == app.text('#dCharacterizationLodge')
    wording = app.page.input_value('#dCharacterizationText')
    assert 'την Στοάν ΔΟΚΙΜΗ υπ’ αρ. 998' in wording
    wording = wording.replace('ΔΟΚΙΜΗ υπ’ αρ. 998', '{Στοά} υπ’ αρ. {Αρ. Στοάς}').replace('Στοάν Κέντρου.', 'Στοάν Κέντρου για τη δοκιμή.')
    field = app.page.locator('#dCharacterizationText')
    field.fill(wording)
    bar = app.page.locator('#dCharacterization .richbar')
    phrase = 'Στοάν Κέντρου για τη δοκιμή.'
    field.evaluate("(el, phrase) => { const start = el.value.indexOf(phrase); el.setSelectionRange(start, start + phrase.length); }", phrase)
    bar.locator('[data-w=b]').click()
    bar.locator('[data-w=i]').click()
    bar.locator('[data-w=size]').select_option('16')
    formatted = field.input_value()
    assert '[b][i][size=16]' + phrase in formatted
    preview_phrase = app.page.locator('#dprev .decree-characterization b i span')
    preview_phrase.wait_for()
    assert preview_phrase.inner_text() == phrase
    assert preview_phrase.evaluate('el => el.style.fontSize') == '16pt'
    field.evaluate('el => el.setSelectionRange(0, 0)')
    bar.locator('[data-w=clear]').click()
    assert field.input_value() == wording
    field.fill(formatted)
    wording = formatted
    app.page.select_option('#dLogoMode', 'upload')
    app.page.set_input_files('#dLogoFile', 'img/seal.png')
    app.page.fill('[name=logo_x]', '150')
    app.page.fill('[name=logo_w]', '45')
    app.page.fill('[name=hmeis_width]', '25')
    app.page.fill('[name=hmeis_offset]', '-4')
    app.page.fill('[name=g_matter]', 'Δοκιμής χαρακτηρισμού')
    preview = app.page.locator('#dprev')
    preview.locator('[aria-label=ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ] img[src$="charaktirizomen.png"]').wait_for()
    app.page.set_input_files('[data-decree-art=hmeis]', 'img/hmeis.png')
    app.page.set_input_files('[data-decree-art=characterize]', 'img/header_emblem.png')
    for word in ['ΗΜΕΙΣ', 'ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ']:
        preview.locator(f'[aria-label={word}] img[src^="data:"]').wait_for()
    assert preview.locator('.decbody').evaluate("""el => {
      const [opening, act] = el.querySelectorAll('.dec-form-art');
      return el.firstChild === opening && act.previousElementSibling.textContent.trimEnd().endsWith('και Κανονισμών,');
    }""")
    assert 'την Στοάν ΔΟΚΙΜΗ υπ’ αρ. 998 με έδραν την πόλιν των Αθηνών, ως' in preview.inner_text()
    assert 'Στοάν Κέντρου για τη δοκιμή.' in preview.inner_text()
    sentence = preview.locator('.decree-characterization')
    assert 'max-width:82mm' in sentence.get_attribute('style')
    assert sentence.evaluate("el => getComputedStyle(el).textAlign") == 'center'
    app.page.fill('[name=logo_x]', '15')
    app.page.wait_for_function("document.querySelector('#dprev .decree-characterization')?.style.maxWidth === '82mm' && document.querySelector('#dprev .decree-lodge-logo')?.style.left === '15mm'")
    assert '2.5cm' in preview.locator('[aria-label=ΗΜΕΙΣ] img').get_attribute('style')
    intro_preview = preview.locator('.decree-preamble')
    assert intro_preview.evaluate('el => [el.style.textAlign, el.style.marginTop, el.style.marginLeft, el.style.marginRight]') == ['left', '4mm', '8mm', '12mm']
    assert intro_preview.locator('i').inner_text() == 'των Συνταγμάτων και Κανονισμών,'
    assert 'top:-4mm' in preview.locator('[aria-label=ΗΜΕΙΣ] img').get_attribute('style')
    app.page.locator('#saveCharacterization').click()
    app.page.wait_for_url('**/#/decrees/1')
    images = app.page.locator('.print-area .dec-form-art img[data-dfile]')
    assert images.count() == 2
    assert app.page.locator('.print-area .decsig .t').first.inner_text() == 'Ο ΜΕΓΑΣ ΓΡΑΜΜΑΤΕΥΣ'
    with app.page.expect_download() as docx:
        app.page.get_by_role('button', name='Word').click()
    from zipfile import ZipFile
    with ZipFile(docx.value.path()) as archive:
        xml = archive.read('word/document.xml').decode()
        assert 'Ο ΜΕΓΑΣ ΓΡΑΜΜΑΤΕΥΣ' in xml
        assert 'Κανονισμών,' in xml and 'ΑΠΟΦΑΣΙΖΟΜΕΝ' not in xml
        assert xml.index('<w:drawing', xml.index('Κανονισμών,')) < xml.index('περί Δοκιμής')
        assert 'την Στοάν ΔΟΚΙΜΗ υπ’ αρ. 998' in xml and 'Στοάν Κέντρου για τη δοκιμή.' in xml
        assert '<w:ind w:left=' in xml
        assert '<w:b/><w:i/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr><w:t xml:space="preserve">' + phrase in xml
        assert '<w:ind w:left="454" w:right="680"/><w:jc w:val="left"/>' in xml
        assert 'cx="900000"' in xml
        assert '<wp:positionV relativeFrom="paragraph"><wp:posOffset>-144000</wp:posOffset>' in xml
    app.go('/decrees/1/edit')
    assert app.page.input_value('#dLodge') == str(lodge_id)
    assert intro.input_value() == intro_text
    assert app.page.input_value('[name=preamble_left]') == '8'
    assert app.page.input_value('#dCharacterizationText') == wording
    assert app.page.input_value('[name=hmeis_width]') == '25'
    assert app.page.input_value('[name=hmeis_offset]') == '-4'
    assert app.page.input_value('#dAction') == 'characterize'
    app.page.get_by_role('button', name='Αφαίρεση εικόνας «ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ»').click()
    preview.locator('[aria-label=ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ] img[src$="charaktirizomen.png"]').wait_for()


def test_corfu_roommate_is_mutual_and_hotel_column_has_no_pending(browser, base_url):
    """Κέρκυρα: στήλη «Ξενοδοχείο» = συγκάτοικος (αμοιβαίος), χωρίς «Εκκρεμεί»· «👥 Συγκάτοικοι» αποθηκεύει και στους δύο."""
    ov = json.loads((ROOT / 'corfu-2026/overrides.json').read_text(encoding='utf-8'))
    mates = {x['name']: x.get('roommate') for x in ov['overrides']}
    assert mates['ΣΚΑΡΠΑΣ ΔΗΜΗΤΡΙΟΣ'] == 'ΓΕΩΡΓΙΟΣ ΠΑΝΤΟΥΛΑΣ' and mates['ΠΑΝΤΟΥΛΑΣ ΓΕΩΡΓΙΟΣ'] == 'ΔΗΜΗΤΡΙΟΣ ΣΚΑΡΠΑΣ'  # name_fix 14/12: όνομα πρώτα
    fixes = {x['name']: x.get('name_fix') for x in ov['overrides']}
    assert fixes['ΡΟΗΣ ΣΠΥΡΙΔΩΝ'] == 'ΣΠΥΡΙΔΩΝ ΡΟΗΣ' and fixes['ΓΡΙΣΠΟΣ ΑΓΓΕΛΟΣ'] == 'ΑΓΓΕΛΟΣ ΓΡΙΣΠΟΣ'
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    saved = {}
    def gh(route):
        if route.request.method == 'PUT':
            saved.update(json.loads(route.request.post_data))
            return route.fulfill(json={})
        import base64
        doc = {'overrides': [{'name': 'Α ΑΛΦΑ', 'roommate': 'Β ΒΗΤΑ'}]}
        return route.fulfill(json={'sha': 'x', 'content': base64.b64encode(json.dumps(doc).encode()).decode()})
    page.route('https://api.github.com/**', gh)
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_selector('#mainTable td.name')
    assert 'Εκκρεμ' not in page.inner_text('main')
    hosted = 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό'
    cells = page.evaluate("""(hosted) => { rawAttendees = [{ name: 'Α ΑΛΦΑ', room: hosted, hotel_status: 'Εκκρεμεί' },
        { name: 'Β ΒΗΤΑ', room: hosted }, { name: 'Γ ΓΑΜΜΑ', room: hosted }, { name: 'Δ ΔΕΛΤΑ', room: 'Δίκλινο' }];
      overrideRows = [{ name: 'Α ΑΛΦΑ', roommate: 'Β ΒΗΤΑ' }]; applyRecords(); render();
      return [[...document.querySelectorAll('#mainTable td.st')].map(td => td.textContent), logisticsSummary().shared] }""", hosted)
    assert cells[0][:2] == ['👥 Β ΒΗΤΑσυγκάτοικος', '👥 Α ΑΛΦΑσυγκάτοικος'] and cells[0][3] == '—', cells
    assert cells[1] == 1, cells
    page.evaluate("localStorage.setItem('corfu2026-gh-token', 'test')")
    page.click('#mateBtn')
    assert page.locator('select.matesel').count() == 3
    page.select_option('select[data-name="Γ ΓΑΜΜΑ"]', 'Α ΑΛΦΑ')
    page.wait_for_function("document.querySelector('#manualSyncStatus').textContent.includes('Αποθηκεύτηκε')")
    page.click('#mateBtn')
    st = page.evaluate("[...document.querySelectorAll('#mainTable td.st')].map(td => td.textContent)")
    assert st[0] == '👥 Γ ΓΑΜΜΑσυγκάτοικος' and st[1] == '—' and st[2] == '👥 Α ΑΛΦΑσυγκάτοικος', st
    import base64
    doc = json.loads(base64.b64decode(saved['content']).decode())
    assert {o['name']: o.get('roommate') for o in doc['overrides']} == {'Α ΑΛΦΑ': 'Γ ΓΑΜΜΑ', 'Γ ΓΑΜΜΑ': 'Α ΑΛΦΑ'}, doc
    assert not errors, errors


def test_corfu_hosted_email_uses_registry_and_send_preview(app):
    """#/corfu-hosted: email από δήλωση ή κύριο email Μητρώου· «📤 Send» → προεπισκόπηση επίσημου email φιλοξενίας με τον συγκάτοικο."""
    app.connect_local().go('/corfu-hosted')
    app.page.wait_for_selector('text=Ενημέρωση φιλοξενίας ΕΜΣτΕ')
    r = app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('member_registry', { surname: 'Σκαρπάκης', first_name: 'Δημήτριος', email: 'skarp@example.com', other_emails: 'allo@example.com', active: 1 }); });
      const m = await import('./modules/corfu-remind.js');
      const rows = m.attendeeMails([{ name: 'ΣΚΑΡΠΑΚΗΣ ΔΗΜΗΤΡΙΟΣ', room: 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό', roommate: 'ΔΟΚΙΜΟΣ ΑΛΛΟΣ' },
        { name: 'ΔΟΚΙΜΟΣ ΑΛΛΟΣ', email: 'dok@example.com', room: 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό', roommate: 'ΣΚΑΡΠΑΚΗΣ ΔΗΜΗΤΡΙΟΣ' },
        { name: 'ΑΓΝΩΣΤΟΣ ΚΑΠΟΙΟΣ', room: 'Δίκλινο' }]);
      return [rows.map(x => [x.emails, x.source, x.hosted]), m.hostedBody('ΣΚΑΡΠΑΚΗΣ ΔΗΜΗΤΡΙΟΣ', 'ΔΟΚΙΜΟΣ ΑΛΛΟΣ')] }""")
    assert r[0] == [[['skarp@example.com'], 'Μητρώο', True], [['dok@example.com'], 'δήλωση', True], [[], '', False]], r
    assert 'Παρασκευής 18 και του Σαββάτου 19 Δεκεμβρίου 2026' in r[1] and 'Συγκάτοικός σας θα είναι ο Αδελφός ΔΟΚΙΜΟΣ ΑΛΛΟΣ' in r[1]
    assert 'Δημήτριος Σκιαδόπουλος' in r[1] and 'Μέγας Γραμματέας' in r[1]
    # ο πραγματικός πίνακας: κουμπιά «📤 Send» μόνο σε όσους έχουν συγκάτοικο
    assert app.page.locator('button[data-send]').count() >= 2
    assert not app.errors, app.errors


def test_corfu_member_id_override_links_registry_mobile(app):
    """overrides.json «member_id»: δηλούντας με υποκοριστικό (ΤΑΣΟΣ → Αναστάσιος) παίρνει κινητό/email από το Μητρώο·
    ο κατάλογος Μεγάλων Επιμελητών (localStorage) κρατά το member_id για ταύτιση στο «Ενημέρωση Μεγάλου Τελετάρχη»."""
    app.connect_local().go('/corfu-hosted')
    app.page.wait_for_selector('text=Ενημέρωση φιλοξενίας ΕΜΣτΕ')
    r = app.page.evaluate("""async () => { const { db } = await import('./core/store.js'); let id;
      await db.save('x', (tx) => { id = tx.insert('member_registry', { surname: 'Δοκιμάνης', first_name: 'Αναστάσιος', email: 'dok@example.com', mobile: '6900000001', active: 1 }); });
      const m = await import('./modules/corfu-remind.js');
      const [plain, linked] = m.attendeeMails([{ name: 'ΒΟΥΛΓΑΡΟΣ ΤΑΚΗΣ' }, { name: 'ΖΑΡΚΟΣ ΤΑΚΗΣ', member_id: typeof id === 'object' ? id.id : id }]);
      return [plain.mobile, linked.mobile, linked.emails] }""")
    assert r == ['', '6900000001', ['dok@example.com']], r
    ov = json.loads((ROOT / 'corfu-2026' / 'overrides.json').read_text(encoding='utf-8'))['overrides']
    ids = {o['name']: o.get('member_id') for o in ov}
    assert ids['ΤΑΣΟΣ ΑΛΜΠΑΝΗΣ'] == 697 and ids['ΛΑΓΙΟΣ ΦΩΤΗΣ'] == 543 and ids['ΓΡΙΣΠΟΣ ΑΓΓΕΛΟΣ'] == 770
    alb = next(o for o in ov if o['name'] == 'ΤΑΣΟΣ ΑΛΜΠΑΝΗΣ')
    assert alb['travel'].startswith('Ιδιωτική') and 'όχι πούλμαν' in alb['travel']  # εκτός λεωφορείων (14/12/2026)
    kal = next(o for o in ov if o['name'] == 'ΚΩΝΣΤΑΝΤΙΝΟΣ ΚΑΛΟΓΕΡΑΚΟΣ')
    assert kal['removed'] is True  # εκτός ξενοδοχείου και δείπνου (14/12/2026)
    assert not app.errors, app.errors


def test_corfu_public_email_column_has_send_link(browser, base_url):
    """Δημόσια λίστα: «📤 Send» δίπλα στο email όσων έχουν συγκάτοικο → εφαρμογή #/corfu-hosted?send=ΟΝΟΜΑ· χωρίς email → «🔎 Μητρώο»."""
    page = browser.new_page()
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_selector('#mainTable td.name')
    links = page.evaluate("""() => { rawAttendees = [{ name: 'Α ΑΛΦΑ', room: 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό', roommate: 'Β ΒΗΤΑ', email: 'a@example.com' },
        { name: 'Β ΒΗΤΑ', room: 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό' }, { name: 'Γ ΓΑΜΜΑ', room: 'Δίκλινο', email: 'g@example.com' }];
      overrideRows = []; applyRecords(); render();
      return [...document.querySelectorAll('#mainTable td.email')].map(td => [td.textContent, [...td.querySelectorAll('a')].map(a => a.getAttribute('href'))]) }""")
    assert links[0] == ['a@example.com 📤 Send', ['../#/corfu-hosted?send=%CE%91%20%CE%91%CE%9B%CE%A6%CE%91']], links
    assert links[1][0] == '🔎 Μητρώο 📤 Send' and links[2] == ['g@example.com', []], links


def test_corfu_name_fix_override_corrects_declared_name():
    """overrides.json «name_fix»: ΔΗΜΗΤΡΙΟΣ ΠΑΠΑΝΑΓΑΚΟΣ (δήλωση) → ΔΗΜΗΤΡΙΟΣ ΠΑΝΑΓΑΚΟΣ σε λίστα, Πινάκιο και email."""
    import subprocess
    js = """import('%s').then(m => console.log(JSON.stringify(m.applyLogisticsOverrides(
      [{ name: 'ΔΗΜΗΤΡΙΟΣ ΠΑΠΑΝΑΓΑΚΟΣ', room: 'Δίκλινο' }],
      [{ name: 'ΔΗΜΗΤΡΙΟΣ ΠΑΠΑΝΑΓΑΚΟΣ', name_fix: 'ΔΗΜΗΤΡΙΟΣ ΠΑΝΑΓΑΚΟΣ', title: 'Πρώτος Μέγας Επόπτης' }]))))""" % (ROOT / 'core/corfu-logistics.js').as_uri()
    out = json.loads(subprocess.run(['node', '--input-type=module', '-e', js], capture_output=True, text=True, check=True).stdout)
    assert out[0]['name'] == 'ΔΗΜΗΤΡΙΟΣ ΠΑΝΑΓΑΚΟΣ' and out[0]['title'] == 'Πρώτος Μέγας Επόπτης', out
    ov = json.loads((ROOT / 'corfu-2026/overrides.json').read_text(encoding='utf-8'))
    assert any(o.get('name_fix') == 'ΔΗΜΗΤΡΙΟΣ ΠΑΝΑΓΑΚΟΣ' for o in ov['overrides'])


def test_corfu_public_list_shows_registry_email_only_from_device_cache(browser, base_url):
    """Δημόσια λίστα: email Μητρώου μόνο από την προσωρινή μνήμη της συσκευής (γράφεται από την εφαρμογή) — ποτέ από το αποθετήριο."""
    page = browser.new_page()
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_selector('#mainTable td.name')
    assert '@example.com' not in page.inner_text('#mainTable')
    page.evaluate("""() => { localStorage.setItem('corfu2026-registry-emails', JSON.stringify({ map: { 'Β ΒΗΤΑ': 'b@example.com' } })); loadRegEmails();
      rawAttendees = [{ name: 'Α ΑΛΦΑ', email: 'a@example.com' }, { name: 'Β ΒΗΤΑ' }, { name: 'Γ ΓΑΜΜΑ' }]; overrideRows = []; applyRecords(); render(); }""")
    cells = page.eval_on_selector_all('#mainTable td.email', 'tds => tds.map(t => t.textContent)')
    assert cells == ['a@example.com', 'b@example.com Μητρώο', '🔎 Μητρώο'], cells
    page.evaluate("localStorage.removeItem('corfu2026-registry-emails')")


def test_corfu_email_summary_gs_matches_page_logistics(tmp_path):
    """corfu-2026/email-summary.gs (πρωινό email): ίδιοι αριθμοί με τη σελίδα + σύνδεσμος ζωντανής λίστας, χωρίς email."""
    import subprocess
    js = r"""
const fs=require('fs');const base=process.argv[1];
global.UrlFetchApp={fetch:u=>{const f=u.replace(/^.*corfu-2026\//,'').replace(/\?.*/,'');const t=fs.readFileSync(base+f,'utf8');return{getResponseCode:()=>200,getContentText:()=>t}}};
eval(fs.readFileSync(base+'email-summary.gs','utf8')+';global.f=corfuSummary_');
import(process.argv[2]).then(L=>{const s=f();const a=JSON.parse(fs.readFileSync(base+'attendees.json')).attendees,o=JSON.parse(fs.readFileSync(base+'overrides.json')).overrides;
const p=L.summarizeLogistics(L.applyLogisticsOverrides(a,o));console.log(JSON.stringify({s,p,n:L.applyLogisticsOverrides(a,o).length}))});"""
    out = json.loads(subprocess.run(['node', '-e', js, str(ROOT / 'corfu-2026') + '/', (ROOT / 'core/corfu-logistics.js').as_uri()],
                                    capture_output=True, text=True, check=True).stdout)
    s, p = out['s'], out['p']
    assert (s['bus'], s['shared'], s['paid'], s['total']) == (p['bus'], p['shared'], p['paid'], out['n'])
    assert s['hostedCost'] == s['shared'] * 90
    assert 'ΣΥΝΟΨΗ ΜΕΤΑΚΙΝΗΣΗΣ ΚΑΙ ΔΙΑΜΟΝΗΣ 19 ΔΕΚΕΜΒΡΙΟΥ ΜΣΥΝ 2026' in s['html'] and 'https://webappngdsib.github.io/NGLG-Grand-Secretary/corfu-2026/' in s['text']
    assert '@' not in s['html'] and 'Συνολικό κόστος φιλοξενίας ΕΜΣΤΕ' in s['html']


def test_award_former_sword_bearer_jewel_offset_and_tables(app):
    # Κόσμημα από τον κατάλογο (Drive: Grand Sword Bearer ↔ Μέγας Ξιφοφόρος) δίπλα στον τίτλο «Πρώην …»,
    # κατακόρυφη μετατόπιση του κοσμήματος από τη φόρμα, πίνακες Προσφωνήσεων (Κανόνας 6) και Κοσμημάτων
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    app.page.select_option('#dTemplate', 'decree-provincial')
    app.pick('.registry-search', 'Παπαδ')
    app.page.select_option('#dOffice', 'Μέγας Ξιφοφόρος')
    sel = '#dprev img.dec-jewel[src="img/jewels/grand-sword-bearer.png"]'
    app.page.wait_for_selector(sel)
    assert 'Πρώην Μεγάλου Ξιφοφόρου' in app.page.inner_text('#dprev .dec-office')
    y0 = app.page.evaluate(f"() => document.querySelector('{sel}').getBoundingClientRect().top")
    assert app.page.input_value('[name=jewel_dy]') == '-16' and app.page.input_value('[name=jewel_size]') == '150'  # προεπιλογές
    app.page.fill('[name=jewel_dy]', '-40')
    app.page.wait_for_function(f"() => document.querySelector('{sel}') && document.querySelector('{sel}').getBoundingClientRect().top < {y0} - 20")
    app.page.select_option('.dec-person .hon', 'Σεβ. Αδ.')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_url('**/#/decrees/*')
    app.page.wait_for_selector('.paper img.dec-jewel[src="img/jewels/grand-sword-bearer.png"]')
    app.page.wait_for_function("() => /#\\/decrees\\/\\d+$/.test(location.hash)")
    did = app.page.url.split('/')[-1]
    app.go(f'/decrees/{did}/edit')
    app.page.wait_for_selector('[name=body_dy]')
    app.page.fill('[name=body_dy]', '-8')  # όλο το κείμενο του Διατάγματος 8 mm πάνω
    app.page.wait_for_function("() => (document.querySelector('#dprev .decbody').style.marginTop || '') === '-8mm'")
    app.go(f'/decrees/{did}')
    app.page.wait_for_selector('.paper img.dec-jewel')
    assert '151.18' in app.page.evaluate("() => document.querySelector('.paper img.dec-jewel').style.transform")  # −10 mm της φόρμας, αποθηκευμένο στο Διάταγμα (κόσμημα δίπλα στη γραμμή του τίτλου)
    app.go('/decrees/new')
    app.page.click('summary:has-text("Προσφωνήσεις ανά βαθμό")')
    t = app.text('#dec-addresses')
    assert 'Σεβασμιώτατος' in t and 'Πανσεβάσμιος' in t and 'Λίαν Σεβάσμιος' in t and 'ένδεκα (11)' in t and '«Αδελφέ»' in t, t
    app.page.click('summary:has-text("Κοσμήματα ↔ Αξιώματα")')
    t = app.text('#dec-jewels')
    assert 'Grand Secretary' in t and 'Μέγας Γραμματεύς' in t and 'Grand Sword Bearer' in t, t
    # κάθε αρχείο του καταλόγου υπάρχει και ανοίγει ως εικόνα
    bad = app.page.evaluate("""async () => { const { JEWEL_CATALOG } = await import('./modules/jewel-catalog.js');
      const r = await Promise.all(JEWEL_CATALOG.map((j) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i.naturalWidth ? '' : j.file); i.onerror = () => ok(j.file); i.src = j.file; })));
      return r.filter(Boolean); }""")
    assert bad == [], bad


def test_intent_salutation_follows_awarded_office(app):
    # Πρόθεση: η προσφώνηση ακολουθεί το αξίωμα του Διατάγματος (Κανόνας 6), όχι τον τρέχοντα τίτλο του Αδελφού
    app.connect_local()
    r = app.page.evaluate("""async () => { const m = await import('./modules/decree-intent.js');
      const d = { decree_no: 1, decree_year: 2026, decree_date: '2026-11-02', rules: JSON.stringify({ action: 'award', award_office: 'Πρώτος Μέγας Διάκονος' }) };
      const a = { first_name: 'Γεώργιος', last_name: 'Νικολάου', honorific: 'Σεβτ. Αδ.' };
      const x = m.intentLetter(d, a, 0);
      const w = m.intentLetter({ ...d, rules: JSON.stringify({ action: 'award', award_office: 'Σεβάσμιος Διδάσκαλος' }) }, a, 0);
      return [x.recipient, x.body.split('\\n')[0], w.body.split('\\n')[0]]; }""")
    assert r[0].startswith('Σεβ. Αδ. ') and r[1] == 'Σεβάσμιε Αδελφέ,' and r[2] == 'Σεβάσμιε Αδελφέ,', r


def test_decree_body_honorific_and_period_only_for_active_officers(app):
    # ΑΠΟΝΕΜΕΙ: προσφώνηση του τίτλου (Κανόνας 6)· «δια την Τεκτονικήν Περίοδον» μόνο σε διορισμό εν ενεργεία Μεγάλου Αξιωματικού,
    # αλλού η γραμμή παραλείπεται (το κείμενο ανεβαίνει μία γραμμή)
    app.connect_local()
    r = app.page.evaluate("""async () => { const m = await import('./modules/decrees.js');
      const p = [{ first_name: 'Σταύρος', last_name: 'Παπασταύρου', office: 'Μέγας Γραμματεύς' }];
      const award = m.decreeBody('Απονομής', p, '2026-12-02', 'award', 'Μέγας Ξιφοφόρος').body;
      const gs = m.decreeBody('Διορισμού', p, '2026-12-02', 'appoint', '', '2026 - 2027').body;
      const sgy = m.decreeBody('Διορισμού', [{ ...p[0], office: 'Μέλος Συμβουλίου Γενικών Υποθέσεων' }], '2026-12-02', 'appoint', '', '2026 - 2027').body;
      return { award, gs, sgy }; }""")
    for line in ['Ο Σεβασμιώτατος Αδελφός Ιωάννης Μπενετάτος, Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος, λαβόντες υπ’ όψιν',
                 'λαβόντες υπ’ όψιν τας διατάξεις του Κανόνος 19 του Βιβλίου των Γενικών Νόμων και Κανονισμών και ενασκούντες τας εκ του Αξιώματος Ημών απορρεούσας εξουσίας,',
                 '\nΑΠΟΝΕΜΟΜΕΝ\n', 'εις τον Λίαν Σεβάσμιον Αδελφόν\nΣταύρον Παπασταύρου\n\nτον τίτλον του\nΠρώην Μεγάλου Ξιφοφόρου\nτης Εθνικής Μεγάλης Στοάς της Ελλάδος.\n\n\nΕγένετο']:
        assert line in r['award'], (line, r['award'])
    assert 'ΑΠΟΝΕΜΕΙ' not in r['award'] and 'κάτωθι' not in r['award']
    assert 'Περίοδον' not in r['award']
    assert 'τον Λίαν Σεβάσμιον Αδελφόν\nΣταύρον Παπασταύρου\nδια την Τεκτονικήν Περίοδον 2026 - 2027.' in r['gs'], r['gs']
    assert 'Περίοδον' not in r['sgy'] and 'Σταύρον Παπασταύρου.\n\n\nΕγένετο' in r['sgy'], r['sgy']


def test_decree_hmeis_centered_on_page(app):
    # «ΗΜΕΙΣ» στο κέντρο της σελίδας (ίδιο κέντρο με τον τίτλο «ΔΙΑΤΑΓΜΑ» και τη σελίδα)
    app.connect_local()
    app.go('/decrees/new')
    app.page.wait_for_selector('#dprev .paper img[src*="hmeis"]')
    c = app.page.evaluate("""() => { const p = document.querySelector('#dprev .paper').getBoundingClientRect(), i = document.querySelector('#dprev .paper img[src*="hmeis"]').getBoundingClientRect();
      return [(p.left + p.right) / 2, (i.left + i.right) / 2]; }""")
    assert abs(c[0] - c[1]) < 2, c


def test_decree_pending_acceptance_band_and_intent_email_cc(app):
    # Διάταγμα με Αδελφούς: κόκκινη διαγώνια ταινία «ΕΚΚΡΕΜΕΙ ΑΠΟΔΟΧΗ» μέχρι «ΝΑΙ» στην Πρόθεση· email Πρόθεσης με Κοιν. (Ρυθμίσεις), τράπεζα και αιτιολογία
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => {
        tx.setting('intent_cc', 'treasurer@example.com'); tx.setting('gm_email', 'gm@example.com'); tx.setting('intent_bank', 'Τράπεζα Δοκιμής'); tx.setting('intent_iban', 'GR00 0000 0000 0000 0000 0000 000'); tx.setting('intent_beneficiary', 'ΣΥΛΛΟΓΟΣ ΔΟΚΙΜΗΣ');
        tx.insert('decree_documents', { decree_no: 960, decree_year: 2026, decree_date: '2026-12-02', protocol_seq: 20700, protocol_no: '20700', matter: 'Απονομής', body: 'ΑΠΟΝΕΜΟΜΕΝ', template_key: 'decree-provincial',
          rules: JSON.stringify({ action: 'award', award_office: 'Πρώτος Μέγας Διάκονος' }), appointments: JSON.stringify([{ first_name: 'Γεώργιος', last_name: 'Νικολάου', email: 'g@example.com' }]) }); }); }""")
    did = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('decree_documents').find((d) => d.decree_no === 960).id; }")
    app.go(f'/decrees/{did}')
    app.page.wait_for_selector('.paper .dec-pending')
    assert app.page.inner_text('.paper .dec-pending') == 'ΕΚΚΡΕΜΕΙ ΑΠΟΔΟΧΗ'
    h = app.page.evaluate("() => document.querySelector('.paper .dec-pending').getBoundingClientRect().height")  # περιστραμμένη ταινία 40 mm
    assert h > 100, h
    # «📤 Αποστολή Πρόθεσης με PDF» → σελίδα της Πρόθεσης του Αδελφού με email (Προς, Κοιν. Μ. Θησαυροφύλαξ) και συνημμένο το PDF της επιστολής
    app.page.click('.intent-panel a:has-text("Αποστολή Πρόθεσης με PDF")')
    app.page.wait_for_selector('.intent-send .mailsheet .ms-input[data-f=to]')
    assert app.page.input_value('.mailsheet .ms-input[data-f=to]') == 'g@example.com' and app.page.input_value('.mailsheet .ms-input[data-f=cc]') == 'treasurer@example.com, gm@example.com'  # + πάντα ο Μέγας Διδάσκαλος
    assert '20700 ΠΡΟΘΕΣΗ' in app.page.inner_text('.mailsheet .mchip.att') and app.page.locator('.mailsheet [data-ms=send]').count() == 1
    body = app.page.evaluate(f"async () => {{ const {{db}} = await import('./core/store.js'); const m = await import('./modules/decree-intent.js'); const d = db.get('decree_documents', {did}); return m.intentMail(d, JSON.parse(d.appointments)[0], 0).body; }}")
    app.go(f'/decrees/{did}')
    app.page.wait_for_selector('.paper')
    assert 'Τράπεζα Δοκιμής' in body and 'GR00 0000 0000 0000 0000 0000 000' in body and 'ΣΥΛΛΟΓΟΣ ΔΟΚΙΜΗΣ' in body and '«Γεώργιος Νικολάου ΠρΑΜΔιάκονος»' in body, body
    # «✓ Αποδέχθηκε» → η ταινία γίνεται «ΕΚΚΡΕΜΕΙ ΕΞΟΦΛΗΣΗ»· «💶 Εξοφλήθηκε» (επιβεβαίωση Μ. Θησαυροφύλακα) → ΤΕΛΙΚΟ, χωρίς ταινία
    app.page.click('.intent-panel [data-act=intentYes]')
    app.page.wait_for_function("() => document.querySelector('.paper .dec-pending') && document.querySelector('.paper .dec-pending').innerText === 'ΕΚΚΡΕΜΕΙ ΕΞΟΦΛΗΣΗ'")
    app.page.once('dialog', lambda dlg: dlg.accept())
    app.page.click('.intent-panel [data-act=intentPaid]')
    app.page.wait_for_function("() => document.querySelector('.intent-panel') && document.querySelector('.intent-panel').innerText.includes('ΤΕΛΙΚΟ')")
    assert app.page.locator('.paper .dec-pending').count() == 0
    assert app.page.locator('.dec-steps li.done').count() >= 4  # Έκδοση · Αποδοχή · Εξόφληση · Τελικό (η Πρόθεση μετρά όταν πατηθεί το email)


def test_issue_decree_opens_intent_automatically(app):
    # Μετά την έκδοση Διατάγματος ανοίγει η σελίδα του με τη «Λίστα ελέγχου»: επόμενο βήμα «Έτοιμο», μετά Drive και Πρόθεση
    app.connect_local()
    add_member(app)
    app.page.evaluate("async () => { const {db} = await import('./core/store.js'); await db.save('t', (tx) => tx.setting('decree_open_intent', 'ναι')); }")
    app.go('/decrees/new')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.pick('.registry-search', 'Παπαδ')
    app.click('Έκδοση Διατάγματος')
    app.page.wait_for_function("() => /#\\/decrees\\/\\d+$/.test(location.hash)")
    app.page.wait_for_selector('.dec-check')
    assert app.page.get_attribute('.dec-check-list li.cur', 'data-step') == 'preview'  # ② Προεπισκόπηση, μετά ④ Έτοιμο — αριθμός πρωτοκόλλου
    assert [x for x in app.page.eval_on_selector_all('.dec-check-list li', 'xs => xs.map((x) => x.dataset.step)')] == ['write', 'preview', 'fix', 'save', 'drive', 'intent', 'accept', 'treasurer', 'ok', 'final', 'send']
    assert 'Πρόθεση' in app.text('main')


def test_decree_appoint_preamble_justified(app):
    # ΔΙΟΡΙΖΟΜΕΝ: ίδιο προοίμιο με την απονομή, σε πλήρη στοίχιση (όλο το πλάτος)· μία κενή γραμμή πριν από το «Εγένετο»
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.pick('.registry-search', 'Παπαδ')
    app.page.wait_for_selector('#dprev .dec-just')
    app.page.wait_for_function("() => document.querySelector('#dprev .decbody').innerText.includes('Κανόνος 22')")
    assert app.page.locator('#dprev .dec-just').count() == 1  # μία παράγραφος
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('#dprev .dec-just')).textAlign") == 'justify'
    t = app.page.inner_text('#dprev .decbody')
    assert 'Ο Σεβασμιώτατος Αδελφός Ιωάννης Μπενετάτος, Μέγας Διδάσκαλος' in t and 'τας διατάξεις του Κανόνος 22' in t and 'περί ' not in t, t
    body = app.page.evaluate("""async () => (await import('./modules/decrees.js')).decreeBody('x', [{ first_name: 'Α', last_name: 'Β', office: 'Μέγας Γραμματεύς' }], '2026-12-02', 'appoint', '', '2026 - 2027').body""")
    assert '2026 - 2027.\n\n\nΕγένετο' in body, body


def test_email_header_emblem_for_info_sender(app):
    # Κεφαλίδα κειμένου email από το info@nglgreece.gr: ο έγχρωμος θυρεός «ΕΓΩ ΕΙΜΙ Ο ΩΝ» (img/email_emblem.png)
    app.connect_local()
    r = app.page.evaluate("""async () => { const g = await import('./core/gmail.js');
      const ok = await new Promise((res) => { const i = new Image(); i.onload = () => res(i.naturalWidth > 0); i.onerror = () => res(false); i.src = 'img/email_emblem.png'; });
      return [g.emailEmblem('info@nglgreece.gr'), g.emailEmblem('Μεγάλη Γραμματεία <info@nglgreece.gr>'), g.emailEmblem('other@example.com'), ok]; }""")
    assert r == ['img/email_emblem.png', 'img/email_emblem.png', 'img/header_emblem.png', True], r


def test_decree_not_sent_before_final_and_archive_status(app):
    # Πριν από το ΤΕΛΙΚΟ: χωρίς αποστολή/«Στάλθηκε» του Διατάγματος· το Αρχείο δείχνει την πορεία της Πρόθεσης
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => {
        tx.insert('decree_documents', { decree_no: 970, decree_year: 2026, decree_date: '2026-12-03', protocol_seq: 20800, protocol_no: '20800', matter: 'Διορισμού', body: 'ΔΙΟΡΙΖΟΜΕΝ', template_key: 'decree-appoint', sent_at: '2026-12-03',
          rules: JSON.stringify({ action: 'appoint', decree_office: 'Μέγας Γραμματεύς' }), appointments: JSON.stringify([{ first_name: 'Αντώνιος', last_name: 'Δοκιμής', email: 'a@example.com', office: 'Μέγας Γραμματεύς' }]) }); }); }""")
    did = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('decree_documents').find((d) => d.decree_no === 970).id; }")
    app.go('/decrees')
    row = app.page.locator('tr', has_text='970/2026')
    t = row.inner_text()
    assert 'ΕΚΚΡΕΜΕΙ ΑΠΟΔΟΧΗ' in t and 'Η Πρόθεση δεν έχει σταλεί' in t and 'Στάλθηκε email' not in t, t
    assert row.locator('[data-act=markSent]').count() == 0
    app.go(f'/decrees/{did}')
    app.page.wait_for_selector('.paper')
    assert app.page.locator('.send-panel .mailsheet').count() == 0 and 'ενεργοποιείται όταν γίνει' in app.text('.send-panel')
    # Κουμπί «📤 Email Πρόθεσης» στο Αρχείο Διαταγμάτων και στην ΕΝΗΜΕΡΩΣΗ ΠΡΟΘΕΣΗΣ ΔΙΟΡΙΣΜΩΝ → η Πρόθεση με την αποστολή (PDF)
    app.go('/decrees')
    app.page.locator('tr', has_text='970/2026').locator('a:has-text("📤 Email Πρόθεσης")').click()
    app.page.wait_for_selector('.intent-send .mailsheet')
    app.go('/intents')
    app.page.wait_for_selector('.intent-track')
    assert app.page.locator('.intent-track a:has-text("📤 Email Πρόθεσης")').count() >= 1 and 'δεν έχει σταλεί' in app.text('.intent-track')


def test_decree_preamble_mentions_previous_decree_and_title(app):
    # «… Κανονισμών και το Διάταγμα 504/2026, ημερ. …, με τον τίτλον του Πρώην Πρώτου Μεγάλου Διακόνου και ενασκούντες …»
    app.connect_local()
    add_member(app)
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => {
        const m = tx.all('member_registry').find((x) => x.surname === 'Παπαδόπουλος');
        tx.insert('decree_documents', { decree_no: 504, decree_year: 2026, decree_date: '2026-03-12', matter: 'Απονομής', body: 'x', template_key: 'decree-provincial', final_at: '2026-03-12',
          rules: JSON.stringify({ action: 'award', award_office: 'Πρώτος Μέγας Διάκονος' }), appointments: JSON.stringify([{ first_name: 'Γεώργιος', last_name: 'Παπαδόπουλος', member_id: m.id }]) });
        tx.insert('member_degrees_offices', { member_id: m.id, record_type: 'award', office: 'Πρώην Πρώτος Μέγας Διάκονος', decree_no: 504, decree_year: 2026, is_current: 1 });
        tx.insert('member_degrees_offices', { member_id: m.id, record_type: 'historical', office: 'Πρώην Μέγας Σημαιοφόρος', decree_no: 401, decree_year: 2023, is_current: 0 }); }); }""")
    app.go('/decrees/new')
    app.page.select_option('#dOffice', 'Δεύτερος Μέγας Διάκονος')
    app.pick('.registry-search', 'Παπαδ')
    app.page.wait_for_function("() => document.querySelector('#dprev .decbody').innerText.includes('504/2026')")
    t = app.page.inner_text('#dprev .decbody')
    assert 'Κανονισμών και το Διάταγμα 504/2026, ημερ. 12/03/2026, με τον τίτλον του Πρώην Πρώτου Μεγάλου Διακόνου και το προηγούμενον Διάταγμα 401/2023, με τον τίτλον του Πρώην Μεγάλου Σημαιοφόρου και ενασκούντες' in t, t


def test_decree_preview_true_a4_on_foldable_width(app):
    # Samsung Fold ανοιχτό (~690px): η προεπισκόπηση είναι πραγματικό Α4 σε σμίκρυνση (υπογραφές σε μία σειρά, χωρά στο πλάτος)
    app.page.set_viewport_size({'width': 690, 'height': 1000})
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    app.page.select_option('#dOffice', 'Μέγας Γραμματεύς')
    app.pick('.registry-search', 'Παπαδ')
    app.page.wait_for_function("() => { const p = document.querySelector('#dprev .paper'); return p && p.classList.contains('a4') && p.style.zoom; }")
    r = app.page.evaluate("""() => { const p = document.querySelector('#dprev .paper'), s = document.querySelectorAll('#dprev .decsig > div');
      return [p.getBoundingClientRect().width <= p.parentElement.getBoundingClientRect().width + 1, Math.abs(s[0].getBoundingClientRect().top - s[2].getBoundingClientRect().top) < 5]; }""")
    assert r == [True, True], r


def test_menu_grid_on_foldable_and_bold_field_values(app):
    # Fold ανοιχτό (690px): οι κατηγορίες του μενού σε πλέγμα, η ανοιχτή σε όλο το πλάτος· τιμές πεδίων έντονες
    app.page.set_viewport_size({'width': 690, 'height': 900})
    app.connect_local()
    app.page.click('.navtoggle')
    tops = app.page.evaluate("() => [...document.querySelectorAll('.top nav > details.navdrop')].slice(0, 3).map((d) => Math.round(d.getBoundingClientRect().top))")
    assert len(set(tops)) == 1, tops  # τρεις κατηγορίες στην ίδια σειρά
    app.page.locator('details.navdrop summary').nth(1).click()
    w = app.page.evaluate("() => [document.querySelector('details.navdrop[open]').getBoundingClientRect().width, document.querySelector('.top nav').getBoundingClientRect().width]")
    assert abs(w[0] - w[1]) < 2, w
    app.page.click('.navtoggle')
    app.go('/members/new')
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('main input:not([type=checkbox])')).fontWeight") == '600'


@pytest.mark.parametrize('width', [390, 1280])
def test_corfu_dashboard_tiles_teletarchis_dinner_and_excel(browser, base_url, width):
    """Κέρκυρα: ένας κεντρικός τίτλος με στατιστικά (δωμάτια · λεωφορείο · δείπνο), 4 τετράγωνα κατηγοριών με Excel,
    «ΕΝΗΜΕΡΩΣΗ ΜΕΓΑΛΟΥ ΤΕΛΕΤΑΡΧΗ» (Μεγάλοι Επιμελητές × ξενοδοχείο × δείπνο) και Excel δείπνου μόνο στη συσκευή."""
    import openpyxl
    ctx = browser.new_context(viewport={'width': width, 'height': 900}, accept_downloads=True)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('https://nglg-gala-registrations.dskiad.workers.dev/**', lambda r: r.abort())
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_selector('#mainTable td.name')
    assert page.locator('h1').count() == 1
    cards = page.locator('nav.cards > article.card h2').all_inner_texts()
    assert cards == ['🛏 Πίνακας Διαμονής', '🎖 ΕΝΗΜΕΡΩΣΗ ΜΕΓΑΛΟΥ ΤΕΛΕΤΑΡΧΗ', '🚌 Πίνακας Λεωφορείων', '📋 Αναλυτικός Πίνακας Δηλωσάντων', '🍽 ΔΕΙΠΝΟ ΤΡΑΠΕΖΙΑ'], cards
    assert page.locator('nav.cards button.xls').count() == 4
    assert int(page.locator('#nRooms').inner_text()) > 0 and page.locator('#nDinner').inner_text() == '—'
    assert page.locator('#nBus').inner_text() == page.locator('#nBus2').inner_text()
    # Excel δείπνου (ίδιες στήλες με την Εξαγωγή του worker) + κατάλογος Μεγάλων Επιμελητών από την εφαρμογή (localStorage)
    r = page.evaluate("""async () => {
      await loadLib('../vendor/xlsx.full.min.js');
      const hdr = ['Ημερομηνία εγγραφής','Όνομα','Επώνυμο','Προσφώνηση','Κατάσταση / Αξίωμα','Επαρχία / Περιφέρεια','Στοά','Συνοδοί','Κινητό','Email'];
      const ws = XLSX.utils.aoa_to_sheet([hdr, ['2026-12-01','Δοκίμιος','Επιμελητόπουλος','Αδ.','Μέγας Επιμελητής','','Δοκιμή 1',1,'690','a@b.c'],
        ['2026-12-02','Άλλος','Δειπνίτης','Αδ.','Μέλος','','Δοκιμή 2',0,'691','c@d.e']]);
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([hdr]), 'MAY 2027'); XLSX.utils.book_append_sheet(wb, ws, 'DEC 2026');
      const n = await importGala(XLSX.write(wb, {type: 'array', bookType: 'xlsx'}), 'test.xlsx');
      const stored = JSON.parse(localStorage.getItem('corfu2026-gala'));
      localStorage.setItem('corfu2026-stewards', JSON.stringify({ts: new Date().toISOString(), list: [
        {name: 'Δοκίμιος Επιμελητόπουλος', lodge: 'Δοκιμή 1'}, {name: 'Κανένας Απών', lodge: 'Δοκιμή 3'}]}));
      records = [...records, {name: 'ΑΠΩΝ ΚΑΝΕΝΑΣ', travel: '18–20/12/2026', room: 'Δίκλινο — μόνος'}];
      loadLocal(); render();
      return {n, phone: JSON.stringify(stored).includes('690') || JSON.stringify(stored).includes('a@b.c'),
        dinner: el('nDinner').textContent, telN: el('telN').textContent, any: el('telAny').textContent, hotel: el('telHotel').textContent,
        tdinner: el('telDinner').textContent, none: el('telNone').textContent,
        rows: [...document.querySelectorAll('#telRows tr')].map(tr => [tr.className, tr.cells[1].textContent, tr.cells[4].textContent]),
        note: el('telNote').hidden, src: el('telSource').textContent} }""")
    assert r['n'] == 2 and not r['phone'] and r['dinner'] == '3', r
    assert [r['telN'], r['any'], r['hotel'], r['tdinner'], r['none']] == ['2', '2', '1', '1', '0'], r
    assert ['ok', 'Δοκίμιος Επιμελητόπουλος', '✔ Ναι (+1 συνοδ.)'] in r['rows'] and ['ok', 'Κανένας Απών', '✖ Όχι'] in r['rows'], r
    assert r['note'] and 'Επετηρίδα' in r['src'], r
    box = page.evaluate("() => document.documentElement.scrollWidth - innerWidth")
    assert box <= 1, box
    if width == 1280:
        for key, name, sheet, cell in (('tel', 'Enimerosi-Megalou-Teletarchi', 'Μεγάλοι Επιμελητές', 'ΕΝΗΜΕΡΩΣΗ ΜΕΓΑΛΟΥ ΤΕΛΕΤΑΡΧΗ'),
                                       ('room', 'Pinakas-Diamonis', 'Πίνακας Διαμονής', 'ΠΙΝΑΚΑΣ ΔΙΑΜΟΝΗΣ'),
                                       ('bus', 'Pinakas-Leoforeion', 'Πίνακας Λεωφορείων', 'ΠΙΝΑΚΑΣ ΛΕΩΦΟΡΕΙΩΝ'),
                                       ('list', 'Analytikos-Pinakas', 'Αναλυτικός Πίνακας', 'ΑΝΑΛΥΤΙΚΟΣ ΠΙΝΑΚΑΣ')):
            with page.expect_download() as dl:
                page.locator(f'nav.cards button[data-xls="{key}"]').click()
            d = dl.value
            assert name in d.suggested_filename and d.suggested_filename.endswith('.xlsx')
            wb = openpyxl.load_workbook(open(d.path(), 'rb'))
            ws = wb[sheet]
            assert cell in str(ws['A1'].value) and ws.max_row > 4, (key, ws['A1'].value, ws.max_row)
            if key == 'tel':
                vals = [[c.value for c in row] for row in ws.iter_rows(min_row=5, max_row=6)]
                assert any(v[1] == 'Δοκίμιος Επιμελητόπουλος' and v[6] == 'ΝΑΙ' and v[7] == 1 for v in vals), vals
        with page.expect_download() as dl:
            page.click('#xlsAllBtn')
        wb = openpyxl.load_workbook(open(dl.value.path(), 'rb'))
        assert wb.sheetnames == ['Σύνοψη', 'Πίνακας Διαμονής', 'Μεγάλοι Επιμελητές', 'Πίνακας Λεωφορείων', 'Αναλυτικός Πίνακας'], wb.sheetnames
    page.evaluate("() => { localStorage.removeItem('corfu2026-gala'); localStorage.removeItem('corfu2026-stewards') }")
    assert not errors, errors
    ctx.close()


def test_corfu_app_caches_active_stewards_only_on_device(app):
    """Η εφαρμογή γράφει τους εν ενεργεία Μεγάλους Επιμελητές (όνομα · Στοά) για την «ΕΝΗΜΕΡΩΣΗ ΜΕΓΑΛΟΥ ΤΕΛΕΤΑΡΧΗ» μόνο στο localStorage."""
    app.connect_local()
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => {
        const a = tx.insert('member_registry', { surname: 'Επιμελητάκης', first_name: 'Δοκίμιος', email: 'e@example.com', mobile: '6900000009', active: 1 });
        const b = tx.insert('member_registry', { surname: 'Πρωινός', first_name: 'Παλαιός', active: 1 });
        tx.insert('epeteirida', { aa: 1, member_id: a.id, full_name: 'Επιμελητάκης Δοκίμιος', title: 'Μέγας Επιμελητής', active: 1, province: 'Δοκιμή 7', current: 'Μέγας Επιμελητής 2026–2027' });
        tx.insert('epeteirida', { aa: 2, member_id: b.id, full_name: 'Πρωινός Παλαιός', title: 'Μέγας Επιμελητής', active: 0, province: 'Χ 1', current: '' }); });
      const m = await import('./modules/corfu-remind.js');
      const n = m.cacheStewards(); const c = JSON.parse(localStorage.getItem(m.STEWARDS_CACHE_KEY));
      localStorage.removeItem(m.STEWARDS_CACHE_KEY);
      return { n, list: c.list, raw: JSON.stringify(c) }; }""")
    assert r['n'] == 1 and len(r['list']) == 1 and isinstance(r['list'][0].pop('member_id'), int), r
    assert r['list'] == [{'name': 'Δοκίμιος Επιμελητάκης', 'surname': 'Επιμελητάκης', 'lodge': 'Δοκιμή 7'}], r
    assert 'e@example.com' not in r['raw'] and '6900000009' not in r['raw'], r


def test_corfu_dinner_total_is_automatic_from_worker_stats(browser, base_url):
    """Κέρκυρα: το «Δείπνο 19/12 μέχρι τώρα» έρχεται αυτόματα από το /api/stats του Worker (μόνο αριθμοί),
    υπερισχύει του Excel και μπαίνει και στη Σύνοψη του Excel· χωρίς Worker μένει «—»."""
    page = browser.new_page()
    calls = []
    def stats(route):
        calls.append(route.request.url)
        route.fulfill(status=200, content_type='application/json',
                      headers={'Access-Control-Allow-Origin': '*'},
                      body='{"ok":true,"updated":"2026-12-07T12:00:00Z","dec2026":{"registrations":120,"partners":45,"total":165},"may2027":{"registrations":0,"partners":0,"total":0}}')
    page.route('https://nglg-gala-registrations.dskiad.workers.dev/api/stats', stats)
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_function("document.getElementById('nDinner').textContent==='165'")
    assert calls
    src = page.locator('#dinnerSrc').inner_text()
    assert '120 δηλώσεις' in src and '45 συνοδοί' in src and 'αυτόματα' in src, src
    rows = page.evaluate("sheetSummary().rows")
    assert ['Δείπνο 19/12 — δηλώσεις', 120] in rows and ['Δείπνο 19/12 — άτομα με συνοδούς', 165] in rows, rows
    page.close()


def test_mailsheet_send_with_only_bcc_fills_to_with_sender(app):
    """Επιστολή μόνο με Bcc (π.χ. #/letters/65): το «📤 Αποστολή τώρα» δεν σταματά σιωπηλά — «Προς» = ο αποστολέας."""
    app.connect_local()
    r = app.page.evaluate("""async () => { const gm = await import('./core/gmail.js');
      const el = document.createElement('div'); el.innerHTML = '<div class="mailsheet"></div>'; document.body.appendChild(el);
      gm.mailSheet(el, { getMsg: () => ({ to: '', cc: '', bcc: 'a@example.com, b@example.com', subject: 'Θ', body: 'Κ' }), getPdf: async () => ({ blob: new Blob(['x']), name: 'x' }), kind: 'general' });
      await new Promise((res) => setTimeout(res, 300));
      el.querySelector('[data-ms=send]').click();
      await new Promise((res) => setTimeout(res, 300));
      return [el.querySelector('.ms-input[data-f="to"]').value, el.querySelector('.ms-state').textContent]; }""")
    assert r[0] == 'info@nglgreece.gr', r
    assert 'παραλήπτη' not in r[1], r


def test_letter_condolence_template_simple_form(app):
    """Πρότυπο συλλυπητηρίων (π.χ. 18): χωρίς «Συμπλήρωση από τη βάση» / ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ, Κοιν. Επαρχίες + Στοές Κέντρου, Αδελφός από το Μητρώο."""
    app.connect_local()
    tid = app.page.evaluate("""async () => { const { db } = await import('./core/store.js'); let id;
      await db.save('x', (tx) => {
        id = tx.insert('letter_templates', { name: 'ΑΝΑΓΓΕΛΙΑ ΜΕΤΑΣΤΑΣΕΩΣ ΕΙΣ ΤΗΝ ΑΙΩΝΙΑΝ ΑΝΑΤΟΛΗΝ', subject: 'Αναγγελία εκδημίας και συλλυπητήρια — Αδ. [Ονοματεπώνυμο]', active: 1, ask_proto_image: '1',
          body: 'Σήμερα, [σημερινή ημερομηνία], [ημέρα και ημερομηνία εκδημίας, π.χ. την Τετάρτη] μετέστη εις την Αιωνίαν Ανατολήν ο αγαπητός μας Αδελφός [Ονοματεπώνυμο], [ιδιότητα / αξίωμα, π.χ. Πρώην Σεβάσμιος Διδάσκαλος] της Στοάς «[Όνομα Στοάς]» υπ’ αρ. [ΧΧ]. Ο Μέγας Διδάσκαλος {Μέγας Διδάσκαλος}.' }).id;
        tx.insert('lodges', { number: '9', name: 'ΙΣΙΣ', email: 'isis@example.com', status: 'Ενεργή' });
        tx.insert('lodges', { number: '85', name: 'RUDYARD KIPLING', status: 'Ενεργή' });
        const m = tx.insert('member_registry', { surname: 'Νεκρολόγου', first_name: 'Φίλιππος', registry_no: 9901, death_date: '2026-12-05', active: 1 }).id;
        tx.insert('member_lodges', { member_id: m, seq: 1, lodge_name: 'RUDYARD KIPLING', lodge_number: '85', member_status: '1. ΤΑΚΤΙΚΟ', wm_date: '2010-06-01' }); });
      return id; }""")
    app.go(f'/letters/new?template_id={tid}')
    app.page.wait_for_selector('#deadPick')
    assert app.page.is_hidden('#fillBox') and app.page.is_hidden('#protoBox')
    cc = app.page.input_value('[name=cc_email]')
    assert 'athens.secretary@nglgreece.gr' in cc and 'isis@example.com' in cc, cc
    app.page.fill('#deadPick', 'Νεκρολόγου')
    app.page.click('.picker-list button')
    body, subj = app.page.input_value('[name=body]'), app.page.input_value('[name=subject]')
    assert 'Αδελφός Φίλιππος Νεκρολόγου, Πρώην Σεβάσμιος Διδάσκαλος της Στοάς «RUDYARD KIPLING» υπ’ αρ. 85.' in body, body
    assert 'το Σάββατο 5 Δεκεμβρίου 2026 μετέστη' in body and '[' not in body and '{' not in body, body
    assert subj.endswith('Αδ. Φίλιππος Νεκρολόγου'), subj


def test_corfu_dinner_names_link_with_token_not_key(browser, base_url):
    """Κέρκυρα: «🔑 Σύνδεση δείπνου» — το κλειδί στέλνεται μία φορά στο /api/dinner-names, αποθηκεύεται ΜΟΝΟ το token,
    η λίστα ονομάτων (χωρίς κινητά/email) ενημερώνει τη στήλη δείπνου και ανανεώνεται με το token σε νέα φόρτωση."""
    import json as _json
    ctx = browser.new_context()
    page = ctx.new_page()
    bodies = []
    def names(route):
        if route.request.method == 'OPTIONS':
            return route.fulfill(status=204, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST'})
        body = _json.loads(route.request.post_data or '{}')
        bodies.append(body)
        ok = body.get('key') == 'SECRET-KEY-123456789012345' or body.get('token') == 'names.9999999999.' + 'a' * 64
        if not ok:
            return route.fulfill(status=403, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body='{"error":"Το κλειδί δεν είναι σωστό."}')
        res = {'ok': True, 'updated': '2026-12-07T15:00:00Z', 'rows': [
            {'name': 'Δοκίμιος', 'surname': 'Επιμελητάκης', 'office': 'Μέγας Επιμελητής', 'lodge': 'Δοκιμή 7', 'partners': 1}]}
        if 'key' in body:
            res.update(token='names.9999999999.' + 'a' * 64, expires=9999999999)
        route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=_json.dumps(res))
    page.route('https://nglg-gala-registrations.dskiad.workers.dev/api/dinner-names', names)
    page.route('https://nglg-gala-registrations.dskiad.workers.dev/api/stats', lambda r: r.abort())
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_selector('#mainTable td.name')
    assert page.locator('#galaLinkBtn').is_visible()
    page.once('dialog', lambda d: d.accept('SECRET-KEY-123456789012345'))
    page.click('#galaLinkBtn')
    page.wait_for_function("document.getElementById('nDinner').textContent==='2'")
    store = page.evaluate("JSON.stringify(localStorage)")
    assert 'SECRET-KEY' not in store and 'names.9999999999' in store, store
    assert page.locator('#galaLinkBtn').is_hidden()
    assert 'αυτόματα' in page.locator('#dinnerSrc').inner_text()
    page.reload()
    page.wait_for_function("document.getElementById('telSource').textContent.includes('αυτόματα από τις εγγραφές')")
    assert bodies[0] == {'key': 'SECRET-KEY-123456789012345'} and bodies[-1] == {'token': 'names.9999999999.' + 'a' * 64}, bodies
    ctx.close()


def test_member_form_special_lodge_adopted_only(app):
    """Φόρμα μέλους: σε Ειδική Στοά η Ιδιότητα γίνεται αυτόματα «Υιοθετημένο»· «Τακτικό μέλος» δεν γίνεται δεκτό."""
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('lodges', { number: '916', name: 'ΕΙΔΙΚΗ ΔΟΚΙΜΗ', kind: 'Ειδική', status: 'Ενεργή' }); }); }""")
    app.go('/members/new').fill(surname='Υιοθέτης', first_name='Άγγελος', email='u@example.com', mobile='6944000001')
    r = app.page.locator('#mlrows .ml-lodge').nth(0)
    r.locator('[data-k=number]').fill('916'); r.locator('[data-k=number]').press('Tab')
    assert r.locator('[data-k=capacity]').input_value() == 'Υιοθετημένο' and r.locator('[data-k=status]').input_value() == '4. ΥΙΟΘΕΤΗΜΕΝΟ'
    assert r.locator('[data-k=name]').input_value() == 'ΕΙΔΙΚΗ ΔΟΚΙΜΗ'
    r.locator('[data-k=capacity]').select_option('Τακτικό')
    app.click('💾 Αποθήκευση')
    assert 'Ειδική Στοά' in app.page.inner_text('body') and 'Υιοθετημένο' in app.page.inner_text('body')
    assert app.page.evaluate("async () => (await import('./core/store.js')).db.all('member_registry').filter((m) => m.email === 'u@example.com').length") == 0
    r.locator('[data-k=capacity]').select_option('Υιοθετημένο')
    app.click('💾 Αποθήκευση')
    app.wait_saved()
    ls = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = db.all('member_registry').find((x) => x.email === 'u@example.com');
      return db.all('member_lodges').filter((l) => l.member_id === m.id).map((l) => [l.lodge_number, l.capacity, l.member_status]); }""")
    assert ls == [['916', 'Υιοθετημένο', '4. ΥΙΟΘΕΤΗΜΕΝΟ']], ls


def test_lodge_portal_apps_script_info_links(app):
    """Πύλη Γραμματέων: πλαίσιο «ℹ Πληροφορίες» με το Apps Script (info@) και τον κώδικα Code.gs· και στο μενού Στοές."""
    app.connect_local().go('/lodge-portal')
    app.page.wait_for_selector('.info-box')
    hrefs = app.page.eval_on_selector_all('.info-box a', 'xs => xs.map((x) => x.href)')
    assert 'https://script.google.com/home?authuser=info@nglgreece.gr' in hrefs and any(h.endswith('/lodge/apps-script/Code.gs') for h in hrefs), hrefs
    assert app.page.locator('a[href="https://script.google.com/home?authuser=info@nglgreece.gr"]').count() >= 2


def test_lodge_portal_tester_mode(browser, base_url):
    """Δοκιμαστής (TEST_EMAILS, Code.gs έκδοση 9): 🧪 ΔΟΚΙΜΗ στον τίτλο· η «Αποθήκευση» δεν καταχωρίζεται — μήνυμα δοκιμής."""
    import json as _j
    API = 'https://script.google.com/macros/s/TESTTESTER/exec'
    members = [{'id': 1, 'surname': 'Αλφαίος', 'first_name': 'Γεώργιος', 'email': 'a@example.com', 'mobile': '690', 'degree': 'Διδάσκαλος', 'date_ea': '2000-01-01', 'date_fc': '2000-02-01', 'date_mm': '2000-03-01',
                'lodge': {'member_status': '1. ΤΑΚΤΙΚΟ', 'capacity': 'Τακτικό'}, 'ro': {}}]

    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        a = b.get('action')
        if a == 'login':
            return route.fulfill(json={'ok': True, 'tester': True, 'lodge': {'number': '118', 'name': 'ΑΤΛΑΣ'}, 'members': members, 'version': 3, 'note_types': []})
        if a == 'save':
            return route.fulfill(json={'ok': True, 'test': True, 'version': 3, 'version_name': 'x', 'changes': 1, 'mailed': 'tester@example.com'})
        return route.fulfill(json={'ok': True})
    page = browser.new_page()
    page.route('**/lodge/portal.json*', lambda r: r.fulfill(json={'api_url': API, 'lodges': [{'number': '118', 'name': 'ΑΤΛΑΣ'}]}))
    page.route(API, api)
    page.add_init_script("sessionStorage.setItem('nglg-lodge-session', JSON.stringify({ lodge: '118', session: 't'.repeat(40) }))")
    page.goto(base_url + 'lodge/')
    page.wait_for_selector('#ltitle:has-text("🧪 ΔΟΚΙΜΗ · Στοά ΑΤΛΑΣ Αρ. 118")')
    page.click('[data-edit="0"]')
    page.fill('#f_mobile', '6900000009')
    page.click('#ef button[value=ok]')
    page.click('#saveBtn')
    page.wait_for_selector('#confirm[open]')
    page.click('#confirm button[value=ok]')
    page.wait_for_selector('text=ΔΟΚΙΜΗ: ελέγχθηκαν 1 μέλος')
    assert 'ΔΕΝ καταχωρίστηκαν' in page.inner_text('#amsg') and 'tester@example.com' in page.inner_text('#amsg')
    page.close()


def test_lodge_portal_secretary_box_and_lodge_info(browser, base_url):
    """Πύλη: Γραμματέας πάνω δεξιά (όνομα, κινητό) · «📋 Στοιχεία Στοάς» με επόμενη Εγκατάσταση, Εσωτερικό Κανονισμό, Χάρτη λειτουργίας."""
    import json as _j, base64 as _b
    API = 'https://script.google.com/macros/s/TESTINFO/exec'
    saved = []
    members = [{'id': 1, 'surname': 'Αλφαίος', 'first_name': 'Γεώργιος', 'email': 'a@example.com', 'mobile': '690', 'degree': 'Διδάσκαλος', 'date_ea': '2000-01-01', 'date_fc': '2000-02-01', 'date_mm': '2000-03-01',
                'lodge': {'member_status': '1. ΤΑΚΤΙΚΟ', 'capacity': 'Τακτικό'}, 'ro': {}}]

    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        if b.get('action') == 'login':
            return route.fulfill(json={'ok': True, 'lodge': {'number': '96', 'name': 'ΘΕΜΙΣΤΟΚΛΗΣ'}, 'members': members, 'version': 2, 'note_types': [], 'info': {}})
        if b.get('action') == 'lodge_info_save':
            saved.append(b)
            return route.fulfill(json={'ok': True, 'info': {**b['info'], 'docs': {'kanonismos': {'name': 'k.pdf', 'original': 'Κανονισμός.pdf', 'at': '2026-12-07T10:00:00Z', 'url': 'https://drive.google.com/x'}}, 'at': '2026-12-07T10:00:00Z'}})
        return route.fulfill(json={'ok': True})
    page = browser.new_page()
    page.route('**/lodge/portal.json*', lambda r: r.fulfill(json={'api_url': API, 'lodges': [{'number': '96', 'name': 'ΘΕΜΙΣΤΟΚΛΗΣ'}]}))
    page.route(API, api)
    page.add_init_script("sessionStorage.setItem('nglg-lodge-session', JSON.stringify({ lodge: '96', session: 's'.repeat(40) }))")
    page.goto(base_url + 'lodge/')
    page.wait_for_selector('#ltitle:has-text("ΘΕΜΙΣΤΟΚΛΗΣ")')
    assert 'δεν έχει δηλωθεί' in page.inner_text('#secbox') and page.locator('#infocard[open]').count() == 1
    assert 'Λείπουν' in page.inner_text('#infostate') and 'Εσωτερικός Κανονισμός' in page.inner_text('#infostate')
    page.fill('#i_name', 'Δοκιμής Γεώργιος'); page.fill('#i_mobile', '6900000111'); page.fill('#i_next', '2027-01-20')
    page.set_input_files('#i_kanonismos', files=[{'name': 'Κανονισμός.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 test'}])
    page.click('#infoSave')
    page.wait_for_selector('#imsg:has-text("αποθηκεύτηκαν")')
    b = saved[0]
    assert {k: b['info'][k] for k in ('secretary_name', 'secretary_mobile', 'next_installation')} == {'secretary_name': 'Δοκιμής Γεώργιος', 'secretary_mobile': '6900000111', 'next_installation': '2027-01-20'}
    assert b['files'][0]['kind'] == 'kanonismos' and _b.b64decode(b['files'][0]['data']).startswith(b'%PDF')
    sb = page.inner_text('#secbox')
    assert 'Δοκιμής Γεώργιος' in sb and '6900000111' in sb
    assert 'Χάρτης λειτουργίας' in page.inner_text('#infostate') and 'Έχει ανέβει' in page.inner_text('#d_kanonismos')
    page.close()


def test_lodge_info_sync_into_lodges(app):
    """Λήψη αλλαγών: τα στοιχεία Στοάς της Πύλης (admin_info) περνούν στις Συμβολικές Στοές."""
    app.connect_local()
    r = app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('lodges', { number: '96', name: 'ΘΕΜΙΣΤΟΚΛΗΣ', status: 'Ενεργή' }); });
      window.fetch = async () => new Response(JSON.stringify({ ok: true, info: { 96: { secretary_name: 'Δοκιμής Γεώργιος', secretary_mobile: '6900000111', next_installation: '2027-01-20',
        docs: { kanonismos: { url: 'https://drive.google.com/k' }, charter: { url: 'https://drive.google.com/c' } }, at: '2026-12-07T10:00:00Z' } } }));
      await db.save('cfg', (tx) => { tx.setting('lodge_portal_url', 'https://script.google.com/macros/s/X/exec'); tx.setting('lodge_portal_key', 'k'); });
      const P = await import('./modules/lodge-portal.js'); const n = await P.syncLodgeInfo();
      const l = db.all('lodges').find((x) => x.number === '96'); return [n, l.secretary, l.secretary_mobile, l.next_installation, l.doc_kanonismos, l.doc_charter]; }""")
    assert r[0] >= 1 and r[1:] == ['Δοκιμής Γεώργιος', '6900000111', '2027-01-20', 'https://drive.google.com/k', 'https://drive.google.com/c'], r
    # έκδοση 10: η δήλωση Σεβασμίου/Γραμματέα μένει «προς έγκριση» — δεν αλλάζει τα στοιχεία της Στοάς
    r = app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      window.fetch = async () => new Response(JSON.stringify({ ok: true, info: { 96: { secretary_name: 'Άλλος Γραμματέας', secretary_mobile: '6900000999', next_installation: '2027-03-03',
        officers: { master: { name: 'Νέος Σεβάσμιος' } }, installation_rule: 'τον Μάρτιο', kanonismos_checked: 'no', docs: {}, at: '2026-12-21T10:00:00Z', by: 'Γρ.' } } }));
      const P = await import('./modules/lodge-portal.js'); await P.syncLodgeInfo();
      const l = db.all('lodges').find((x) => x.number === '96'); return [l.secretary, l.next_installation, l.portal_officers_status, l.portal_officers.officers.master.name, l.portal_officers.installation_rule]; }""")
    assert r == ['Δοκιμής Γεώργιος', '2027-01-20', 'pending', 'Νέος Σεβάσμιος', 'τον Μάρτιο'], r


def test_apps_script_files_have_version_header():
    """Κάθε κώδικας Apps Script (.gs) έχει στην 1η γραμμή τίτλο «ΕΚΔΟΣΗ N · γράφτηκε <ημερομηνία>», ίδιο με VERSION / VERSION_DATE."""
    import re, pathlib, datetime
    MONTHS = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου']
    root = pathlib.Path(__file__).resolve().parent.parent
    files = [p for p in root.rglob('*.gs') if 'node_modules' not in p.parts]
    assert files
    for p in files:
        first = p.read_text(encoding='utf-8').split('\n', 1)[0]
        m = re.match(r'^// ═══ .+ · ΕΚΔΟΣΗ (\d+) · γράφτηκε (\d{1,2}) (\S+) (\d{4}) ═══$', first)
        assert m, f'{p}: λείπει ο τίτλος έκδοσης στην 1η γραμμή'
        src = p.read_text(encoding='utf-8')
        v = re.search(r'^const VERSION = (\d+);', src, re.M)
        if v:
            assert v.group(1) == m.group(1), f'{p}: ΕΚΔΟΣΗ {m.group(1)} ≠ VERSION {v.group(1)}'
            d = re.search(r"^const VERSION_DATE = '(\d{4})-(\d{2})-(\d{2})';", src, re.M)
            assert d, f'{p}: λείπει VERSION_DATE'
            assert (int(d.group(3)), MONTHS[int(d.group(2)) - 1], d.group(1)) == (int(m.group(2)), m.group(3), m.group(4)), f'{p}: η ημερομηνία του τίτλου ≠ VERSION_DATE'


def test_lodge_portal_shows_google_client_id_copy(app):
    """Πύλη → ⚙ Ρύθμιση: το Google Client ID της εφαρμογής, με «📋 Αντιγραφή», για το GOOGLE_CLIENT_ID των Script Properties."""
    app.connect_local()
    app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      await db.save('x', (tx) => { tx.setting('google_client_id', '123-abc.apps.googleusercontent.com'); }); }""")
    app.go('/lodge-portal')
    app.page.wait_for_selector('#gcidv')
    assert app.page.inner_text('#gcidv') == '123-abc.apps.googleusercontent.com'
    assert app.page.locator('[data-act=copyGcid]').count() == 1


def test_visit_letter_20618_migrated_to_new_recipients(app):
    """Εφάπαξ: η ήδη σταλμένη επιστολή Επίσκεψης 20618 παίρνει Προς τη Στοά και Κοιν. την Επαρχιακή Μ. Γραμματεία· το κείμενο μένει."""
    app.connect_local()
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { tx.setting('gm_email', 'gm@example.com');
        const l = tx.find('lodges', (x) => x.number === '32'); tx.update('lodges', l.id, { secretary_email: 'dioni.secretary@example.com' });
        const gm = tx.find('reps', (r) => r.office === 'Μέγας Διδάσκαλος');
        const v = tx.insert('visits', { visit_date: '2099-12-17', lodge: 'ΔΙΩΝΗ', lodge_number: '32', location: '', province: 'ΕπΜΣτ. Πελοποννήσου & Δυτικής Ελλάδας', rep_id: gm.id, notes: '' });
        tx.insert('letters', { protocol_seq: 20618, protocol_no: '20618', status: 'ready', category: 'ΕΠΙΣΚΕΨΗ', visit_id: v.id, subject: 'Θ', body: 'Διορθωμένο κείμενο.',
          recipient_name: 'τον Γραμματέα', recipient_email: 'dioni.secretary@example.com, athens.secretary@nglgreece.gr', cc_name: 'Επαρχιακή Μεγάλη Γραμματεία Δικαιοδοσίας', cc_email: '' });
        tx.setting('_migrations', String(tx.setting('_migrations') || '').split(',').filter((m) => m !== 'visit-letter-20618-recipients-2026-12').join(','));
      });
      await db.runSeeds();
      return db.all('letters').find((l) => l.protocol_seq === 20618); }""")
    assert r['recipient_email'] == 'dioni.secretary@example.com' and r['cc_email'] == 'secretary.pr.pwg.nglgreece@gmail.com, gm@example.com', r
    assert r['cc_name'] == 'Επαρχιακή Μεγάλη Γραμματεία Πελοποννήσου και Δυτικής Ελλάδας' and r['body'] == 'Διορθωμένο κείμενο.'


def test_visit_templates_bullet_period_and_deputy_with_written_gm_name(app):
    """Πρότυπα Επίσκεψης: τελεία στο τέλος των γραμμών με παύλα· ο ΑνΜΔ/ΒθΜΔ αντικαθιστά και όνομα ΜΔ γραμμένο στο πρότυπο."""
    app.connect_local()
    r = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'), F = await import('./modules/letter-fill.js');
      await db.save('x', (tx) => { const t = tx.find('letter_templates', (x) => x.key === 'gm-visit');
        tx.update('letter_templates', t.id, { body: 'Α\\n\\nθα παραστεί επισήμως ο Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος, Σεβασμιώτατος Αδ. Ιωάννης Μπενετάτος.\\n\\nΠαρακαλείσθε \\n-όπως ενημερώσετε της Στοάς \\n-όπως καταχωρισθεί.' });
        tx.setting('_migrations', String(tx.setting('_migrations') || '').split(',').filter((m) => m !== 'visit-templates-bullet-period-2026-12').join(','));
      });
      await db.runSeeds();
      const body = db.all('letter_templates').find((x) => x.key === 'gm-visit').body;
      return { body, dep: F.fillPlaceholders(body, { official: 'Αναπληρωτής Μέγας Διδάσκαλος', officialWho: 'Πανσεβάσμιος Αδ. Τ Ε' }) }; }""")
    assert '-όπως ενημερώσετε της Στοάς.\n-όπως καταχωρισθεί.' in r['body'], r['body']
    assert 'θα παραστεί επισήμως ο Αναπληρωτής Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος, Πανσεβάσμιος Αδ. Τ Ε.' in r['dep'] and 'Μπενετάτος' not in r['dep'], r['dep']


def test_claude_check_settings_page_saves_and_tool_reads(app, tmp_path):
    """🤖 #/claude-check: οι ρυθμίσεις του ελέγχου email αποθηκεύονται στο settings (κλειδί claude_mail_check)
    και το corfu-2026/tools/check-settings.mjs τις διαβάζει και φτιάχνει το Gmail query."""
    app.connect_local().go('/claude-check')
    app.page.wait_for_selector('#ccSubj')
    assert app.page.input_value('#ccAcc') == 'grand.chancellor@nglgreece.gr'
    acc = app.page.inner_text('#ccAccounts')
    assert 'info@nglgreece.gr' in acc and 'grand.chancellor@nglgreece.gr' in acc and '@gmail.com' not in acc.replace('ποτέ @gmail.com', ''), acc
    app.page.uncheck('#ccOn')
    app.page.fill('#ccAfter', '2026-12-01')
    app.page.fill('#ccSubj', 'ΜΕΤΑΚΙΝΗΣΗ\nΔΙΑΜΟΝΗ')
    app.page.fill('#ccNotes', 'δοκιμή')
    app.page.click('[data-act="save"]')
    raw = app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      for (let i = 0; i < 100 && !db.setting('claude_mail_check'); i++) await new Promise((r) => setTimeout(r, 100));
      await db.idle(); return db.setting('claude_mail_check'); }""")
    v = json.loads(raw)
    assert v['enabled'] is False and v['after'] == '2026-12-01' and v['subjects'] == ['ΜΕΤΑΚΙΝΗΣΗ', 'ΔΙΑΜΟΝΗ'] and v['notes'] == 'δοκιμή', v
    (tmp_path / 'settings.json').write_text(json.dumps({'claude_mail_check': raw}), encoding='utf-8')
    out = json.loads(subprocess.run(['node', str(ROOT / 'corfu-2026/tools/check-settings.mjs'), '--data', str(tmp_path)],
                                    capture_output=True, text=True, check=True).stdout)
    assert out['enabled'] is False and out['source'] == 'settings.json', out
    assert out['query'].startswith('after:2026/12/01 subject:(') and 'Μετακίνηση' in out['query'] and 'ΚΕΡΚΥΡΑ' not in out['query'], out['query']


def test_corfu_rokas_not_in_hotel_room_plan():
    """Σπ. Ρόκας: αφαιρέθηκε από τη λίστα διαμονής (overrides) — δεν μπαίνει στο πλάνο δωματίων ξενοδοχείου."""
    r = subprocess.run(['node', '-e', """
import(process.argv[1]).then(L => { const fs = require('fs');
  const a = JSON.parse(fs.readFileSync(process.argv[2])).attendees, o = JSON.parse(fs.readFileSync(process.argv[3])).overrides;
  const rows = L.applyLogisticsOverrides(a, o), plan = L.buildRoomPlan(rows), x = rows.find(r => r.name === 'ΣΠΥΡΙΔΩΝ ΡΟΚΑΣ');
  console.log(JSON.stringify({ inPlan: plan.rooms.some(room => room.names.includes('ΣΠΥΡΙΔΩΝ ΡΟΚΑΣ')), inRows: !!x, inRaw: a.some(r => r.name === 'ΣΠΥΡΙΔΩΝ ΡΟΚΑΣ') })); })""",
        (ROOT / 'core/corfu-logistics.js').as_uri(), str(ROOT / 'corfu-2026/attendees.json'), str(ROOT / 'corfu-2026/overrides.json')],
        capture_output=True, text=True, check=True)
    v = json.loads(r.stdout)
    # 14/12/2026: αφαιρέθηκε εντελώς από τη λίστα (overrides «removed»), ό,τι κι αν φέρει ο συγχρονισμός
    assert v['inPlan'] is False and v['inRows'] is False and v['inRaw'] is True, v


def test_corfu_room_plan_has_check_in_out_and_nights():
    """Πίνακας Διαμονής: check-in / check-out / νύχτες ανά δωμάτιο (από τη δήλωση, το override ή 18→20/12)."""
    r = subprocess.run(['node', '-e', """
import(process.argv[1]).then(L => {
  const rows = [
    { name: 'Α ΑΛΦΑ', room: 'Δίκλινο (45€)', travel: 'Πούλμαν 18–20/12' },
    { name: 'Β ΒΗΤΑ', room: 'Δίκλινο (45€) 19–20/12', travel: '' },
    { name: 'Γ ΓΑΜΜΑ', room: 'Δίκλινο (45€)', check_in: '2026-12-19', check_out: '21' },
  ];
  const plan = L.buildRoomPlan(rows), by = n => plan.rooms.find(x => x.names.includes(n));
  console.log(JSON.stringify({ a: [by('Α ΑΛΦΑ').checkIn, by('Α ΑΛΦΑ').checkOut, by('Α ΑΛΦΑ').nights],
    b: [by('Β ΒΗΤΑ').checkIn, by('Β ΒΗΤΑ').checkOut, by('Β ΒΗΤΑ').nights],
    c: [by('Γ ΓΑΜΜΑ').checkIn, by('Γ ΓΑΜΜΑ').checkOut, by('Γ ΓΑΜΜΑ').nights],
    nights: plan.totals.nights, totalStay: plan.totals.totalStay, date: L.stayDate(9) })); })""",
        (ROOT / 'core/corfu-logistics.js').as_uri()], capture_output=True, text=True, check=True)
    v = json.loads(r.stdout)
    assert v['a'] == [18, 20, 2] and v['b'] == [19, 20, 1] and v['c'] == [19, 21, 2], v
    assert v['nights'] == 5 and v['totalStay'] == 5 * 90 and v['date'] == '09/12/2026', v
    html = (ROOT / 'corfu-2026/index.html').read_text(encoding='utf-8')
    assert '<th style="text-align:center">Check-in</th><th style="text-align:center">Check-out</th><th style="text-align:center">Νύχτες</th>' in html


def test_corfu_early_arrivals_check_in_17():
    """Μεγάλη Γραμματεία 13/12: τέσσερα δωμάτια με διαμονή 17/12 → 20/12 (3 νύχτες) μέσω check_in/check_out στο overrides.json."""
    r = subprocess.run(['node', '-e', """
import(process.argv[1]).then(L => { const fs = require('fs');
  const a = JSON.parse(fs.readFileSync(process.argv[2])).attendees, o = JSON.parse(fs.readFileSync(process.argv[3])).overrides;
  console.log(JSON.stringify(L.buildRoomPlan(L.applyLogisticsOverrides(a, o)).rooms.filter(x => x.checkIn === 17).map(x => [x.checkOut, x.nights]))); })""",
        (ROOT / 'core/corfu-logistics.js').as_uri(), str(ROOT / 'corfu-2026/attendees.json'), str(ROOT / 'corfu-2026/overrides.json')],
        capture_output=True, text=True, check=True)
    assert json.loads(r.stdout) == [[20, 3]] * 4, r.stdout


def test_corfu_bus_mail_composer(browser, base_url):
    """Πίνακας Λεωφορείων: «✉ Email σε επιβάτες» — θέμα «Ενημέρωση», κείμενο με επικεφαλίδα/προσφώνηση/υπογραφή, επιβάτες σε Bcc στο Gmail."""
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("window.__opened = []; window.open = (u) => { window.__opened.push(u); return null };")
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_selector('#roomTable td.who')
    page.evaluate("""() => { localStorage.removeItem('corfu2026-busmail'); records = [
        { name: 'Α Α', travel: 'Πούλμαν 18–20/12/2026', room: 'Δίκλινο', email: 'a@example.com' },
        { name: 'Β Β', travel: 'Πούλμαν 18–20/12/2026', room: 'Δίκλινο', email: 'A@example.com' },
        { name: 'Γ Γ', travel: 'Πούλμαν 18–20/12/2026', room: 'Δίκλινο' },
        { name: 'Δ Δ', travel: 'Ιδιωτικό όχημα', room: 'Δίκλινο', email: 'd@example.com' }]; render(); }""")
    assert page.is_hidden('#busMail')
    page.click('#busMailBtn')
    assert page.input_value('#bmSubject') == 'Ενημέρωση'
    page.fill('#bmText', 'η αναχώρηση είναι στις 08:00.')
    prev = page.text_content('#bmPreview')
    assert prev.startswith('Θέμα: Ενημέρωση\n\nΕθνική Μεγάλη Στοά της Ελλάδος\n\nΑξιότιμοι Αδ.,\nπαρακαλώ λάβετε γνώση ότι η αναχώρηση είναι στις 08:00.'), prev
    assert prev.endswith('Πσεβ. Αδ. Δημήτριος Σκιαδόπουλος\nΜέγας Γραμματεύς'), prev
    to = page.text_content('#bmTo')
    assert 'Bcc): 1 email' in to and 'Γ Γ' in to and 'Δ Δ' not in to, to
    page.click('#bmGmail')
    url = page.evaluate('window.__opened[0]')
    assert url.startswith('https://mail.google.com/mail/?authuser=grand.secretary%40nglgreece.gr&view=cm&fs=1&bcc=a%40example.com&su=%CE%95'), url
    assert not errors, errors
    page.close()



def test_button_help_tooltips(app):
    """❓ Εξήγηση πάνω σε κάθε κουμπί (data-help): τι κάνει + 💡 γιατί· εμφανίζεται με τον δείκτη. Και στους συνδέσμους του μενού."""
    app.connect_local().go('/letters/new')
    btn = app.page.locator('button:has-text("Προεπισκόπηση")').first
    btn.wait_for()
    app.page.wait_for_function("() => document.querySelectorAll('[data-help]').length > 5")
    assert 'Πρόχειρη' not in (btn.get_attribute('data-help') or '') and 'όπως θα τυπωθεί' in btn.get_attribute('data-help')
    assert 'Μητρώο' in (app.page.get_attribute('nav a[href="#/members"]', 'data-help') or '')
    btn.hover()
    app.page.wait_for_selector('.btip .btip-why')
    assert 'τυπωθεί' in app.page.inner_text('.btip')
    assert app.page.locator('.pagehelp').count() == 0
    app.go('/visits')
    app.page.wait_for_function("() => [...document.querySelectorAll('[data-help]')].some((x) => /Επίσκεψη|Εργασία/.test(x.dataset.help))")


def test_corfu_dinner_from_sent_confirmations(app, tmp_path):
    """Δείπνο 19/12: τα απεσταλμένα «Επιβεβαίωση / Ενημέρωση Εγγραφής» → ιδιωτικό files/corfu-2026/dinner-sent.json
    (χωρίς κινητά/email· η Ενημέρωση αντικαθιστά την ίδια εγγραφή, οι δοκιμαστικές εξαιρούνται) → η εφαρμογή το περνά στη
    σελίδα corfu-2026/ μόνο στον browser (localStorage corfu2026-gala)."""
    msgs = [
        {'date': '2026-12-01T10:00:00Z', 'kind': 'confirm', 'assembly': 'dec2026', 'fullname': 'Φώτης Δοκιμάκης', 'salutation': 'Αδελφέ',
         'status_office': 'ΕΝ ΕΝΕΡΓΕΙΑ - Σεβάσμιος', 'province': 'Αττικής', 'lodge': 'ΔΟΚΙΜΗ 1', 'partners': 1, 'mobile': '6900000001', 'email': 'a@example.com'},
        {'date': '2026-12-02T10:00:00Z', 'kind': 'update', 'assembly': 'dec2026', 'fullname': 'Φώτης Δοκιμάκης', 'salutation': 'Αδελφέ',
         'status_office': 'ΕΝ ΕΝΕΡΓΕΙΑ - Σεβάσμιος', 'province': 'Αττικής', 'lodge': 'ΔΟΚΙΜΗ 1', 'partners': 2, 'mobile': '6900000001', 'email': 'a@example.com'},
        {'date': '2026-12-03T10:00:00Z', 'kind': 'confirm', 'assembly': 'dec2026', 'fullname': 'Νίκος Άλλος', 'status_office': 'ΟΥΔΕΝ',
         'lodge': 'ΔΟΚΙΜΗ 2', 'partners': 0, 'mobile': '6900000002', 'email': 'b@example.com'},
        {'date': '2026-12-03T11:00:00Z', 'kind': 'confirm', 'assembly': 'may2027', 'fullname': 'Μάιος Άλλος', 'partners': 0, 'mobile': '6900000003'},
        {'date': '2026-12-03T12:00:00Z', 'kind': 'confirm', 'test': True, 'assembly': 'dec2026', 'fullname': 'ΔΟΚΙΜΗ ΕΓΓΡΑΦΗΣ', 'mobile': '6900000000'},
        {'date': '2026-12-03T13:00:00Z', 'kind': 'confirm', 'assembly': 'dec2026', 'fullname': 'εεε εεε', 'mobile': '6900000009'},
    ]
    f = tmp_path / 'sent.json'; f.write_text(json.dumps(msgs, ensure_ascii=False), encoding='utf-8')
    repo = tmp_path / 'data-repo'
    out = json.loads(subprocess.run(['node', str(ROOT / 'corfu-2026/tools/dinner-from-sent.mjs'), str(f), '--data', str(repo), '--live', '3'],
                                    capture_output=True, text=True, check=True).stdout)
    assert out['registrations'] == 2 and out['partners'] == 2 and out['total'] == 4 and out['difference'] == 1 and out['written'], out
    text = (repo / 'files/corfu-2026/dinner-sent.json').read_text(encoding='utf-8')
    assert '69000' not in text and '@example.com' not in text, text
    data = json.loads(text)
    fotis = next(r for r in data['rows'] if r['surname'] == 'Δοκιμάκης')
    assert fotis['partners'] == 2 and fotis['office'] == 'Σεβάσμιος' and fotis['updated'], fotis
    # σταδιακή ενημέρωση (--merge): μόνο το νέο μήνυμα, η ίδια εγγραφή (ίδιο κινητό) ενημερώνεται
    f2 = tmp_path / 'sent2.json'; f2.write_text(json.dumps([{**msgs[0], 'date': '2026-12-05T10:00:00Z', 'kind': 'update', 'partners': 0}], ensure_ascii=False), encoding='utf-8')
    out2 = json.loads(subprocess.run(['node', str(ROOT / 'corfu-2026/tools/dinner-from-sent.mjs'), str(f2), '--data', str(repo), '--merge', '--dry-run'],
                                     capture_output=True, text=True, check=True).stdout)
    assert out2['registrations'] == 2 and out2['partners'] == 0 and out2['last_message'] == '2026-12-05T10:00:00Z', out2
    app.connect_local()
    n = app.page.evaluate("""async (d) => { const m = await import('./modules/corfu-remind.js');
      localStorage.removeItem('corfu2026-gala'); return [m.cacheDinner(d), JSON.parse(localStorage.getItem('corfu2026-gala'))]; }""", data)
    assert n[0] == 2 and n[1]['sent'] and n[1]['rows'][0]['name'] and 'mobile' not in n[1]['rows'][0], n
    # πιο πρόσφατη ζωντανή λίστα («🔑 Σύνδεση δείπνου») δεν αντικαθίσταται
    kept = app.page.evaluate("""async (d) => { const m = await import('./modules/corfu-remind.js');
      localStorage.setItem('corfu2026-gala', JSON.stringify({ ts: '2099-01-01T00:00:00Z', auto: true, rows: [{ name: 'Χ', surname: 'Ψ' }] }));
      return m.cacheDinner(d); }""", data)
    assert kept == 0



def test_corfu_piperis_and_douvaras_2026_12_14():
    """14/12/2026: Β. Πιπέρης (λεωφορείο, δίκλινο μόνος 45€)· Ν. Δουβάρας 18–20/12 χωρίς λεωφορείο, 45 € ο ίδιος + 45 € η ΕΜΣτΕ· 4 δίκλινα με τη σύζυγο."""
    r = subprocess.run(['node', '-e', """
import(process.argv[1]).then(L => { const fs = require('fs');
  const a = JSON.parse(fs.readFileSync(process.argv[2])).attendees, o = JSON.parse(fs.readFileSync(process.argv[3])).overrides;
  const rows = L.applyLogisticsOverrides(a, o), p = rows.find(r => r.name === 'ΒΑΣΙΛΕΙΟΣ ΠΙΠΕΡΗΣ'), d = rows.find(r => r.name === 'ΝΙΚΟΛΑΟΣ ΔΟΥΒΑΡΑΣ');
  console.log(JSON.stringify({ p: [p.travel, p.room, L.roomCategory(p)], d: [d.travel, d.room, L.stayOf(d), L.roomCategory(d)],
    w: ['ΝΙΚΟΛΑΟΣ ΧΑΤΖΗΔΗΜΗΤΡΙΟΥ', 'ΒΑΣΙΛΕΙΟΣ ΖΑΧΑΡΙΑΣ', 'ΔΗΜΗΤΡΙΟΣ ΖΩΓΡΑΦΑΚΗΣ', 'ΔΗΜΗΤΡΙΟΣ ΣΚΙΑΔΟΠΟΥΛΟΣ'].map(n => L.buildRoomPlan(rows).rooms.find(x => x.names[0] === n).note),
    rooms: L.buildRoomPlan(rows).rooms.filter(x => /ΔΟΥΒΑΡΑΣ|ΡΟΗΣ|ΓΕΡΑΚΙΟΣ/.test(x.names.join())).map(x => [x.names.slice().sort(), x.occupant, x.hosted, x.note]) })); });
""", str(ROOT / 'core/corfu-logistics.js'), str(ROOT / 'corfu-2026/attendees.json'), str(ROOT / 'corfu-2026/overrides.json')], capture_output=True, text=True, check=True)
    v = json.loads(r.stdout)
    assert v['p'][0].startswith('Πούλμαν ΕΜΣτΕ') and '45 €' in v['p'][1] and v['p'][2] == 'paid', v
    # 14/12: φιλοξενούμενος ΕΜΣτΕ χωρίς χρέωση, δίκλινο με τον Ι. Σφυράκη, νύχτες 18 & 19/12 (η ΕΜΣτΕ 90 €/βράδυ)
    assert 'όχι πούλμαν' in v['d'][0] and 'συγκατοίκησης ΕΜΣτΕ' in v['d'][1] and 'χωρίς χρέωση' in v['d'][1] and v['d'][3] == 'shared', v
    assert v['w'] == ['με τη σύζυγο'] * 4, v
    # Γεράκιος: ειδική συνθήκη, χρεώνει η ΕΜΣτΕ 90 €/βραδιά (hosted_rate)· Σφυράκης + Δουβάρας στο ίδιο δίκλινο (Δουβάρας 45 €, ΕΜΣτΕ 45 €)· Ρόης μόνος, χωρίς χρέωση (ΕΜΣτΕ 90 €)
    assert sorted(v['rooms']) == [[['ΕΜΜΑΝΟΥΗΛ ΓΕΡΑΚΙΟΣ'], 0, 90, 'Ειδική συνθήκη — 90 €/βράδυ, εξοφλεί η ΕΜΣτΕ'], [['ΝΙΚΟΛΑΟΣ ΔΟΥΒΑΡΑΣ', 'ΣΦΥΡΑΚΗΣ ΙΩΑΝΝΗΣ'], 0, 90, 'Σημείωση προς το ξενοδοχείο: ο Αδ. Ν. Δουβάρας μένει και τη νύχτα της 17/12 με δική του κράτηση'], [['ΝΙΚΟΛΑΟΣ ΛΑΜΠΙΡΗΣ', 'ΣΠΥΡΙΔΩΝ ΡΟΗΣ'], 0, 90, '']], v  # 15/12: Ροής με συγκάτοικο τον Ν. Λαμπίρη
    gr = json.loads((ROOT / 'corfu-2026/overrides.json').read_text(encoding='utf-8'))
    assert any(o['name'] == 'ΔΗΜΟΣΘΕΝΗΣ ΓΡΗΓΟΡΙΟΥ' and 'πατέρα' in o.get('room_note', '') for o in gr['overrides'])  # σημείωση σε δίκλινο 45 €
    assert '18' in json.dumps(v['d'][2]) and '20' in json.dumps(v['d'][2]), v


def test_corfu_room_fee_column_shows_stay_total(browser, base_url):
    """Πίνακας Διαμονής: «Χρέωση» = σύνολο διανυκτερεύσεων σε € (νύχτες × τιμή), όχι τιμή βραδιάς."""
    page = browser.new_page()
    page.goto(base_url + 'corfu-2026/')
    page.wait_for_selector('#mainTable td.name')
    page.wait_for_function("document.querySelector('#roomRows td.fee')")
    fees = page.evaluate("""() => { rawAttendees = [
        { name: 'Α ΑΛΦΑ', room: 'Δίκλινο — αποκλειστική χρήση (45 €/βράδυ)' },
        { name: 'Β ΒΗΤΑ', room: 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό', roommate: 'Γ ΓΑΜΜΑ' },
        { name: 'Γ ΓΑΜΜΑ', room: 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό' }];
      overrideRows = [{ name: 'Α ΑΛΦΑ', check_in: '17', check_out: '20' }]; applyRecords(); render();
      return [...document.querySelectorAll('#roomRows tr')].map(tr => [tr.querySelector('td.who').textContent, tr.querySelector('td.fee').textContent]) }""")
    d = dict(fees)
    assert d['Α ΑΛΦΑ'] == 'ΕΜΣτΕ 135 € · 3 × 45 €αδελφός 135 €3 × 45 €', fees
    assert d['Β ΒΗΤΑ κ. Γ ΓΑΜΜΑ'] == 'ΕΜΣτΕ 180 €2 × 90 €', fees
    assert page.locator('#roomTable th', has_text='Χρέωση (σύνολο)').count() == 1
    page.close()


def test_corfu_dinner_tables_page_static():
    """🍽 ΔΕΙΠΝΟ ΤΡΑΠΕΖΙΑ: σελίδα χωρίς προσωπικά δεδομένα — όλα ζωντανά από /api/dinner-seating· σύνδεσμος από το μενού Κέρκυρας."""
    html = (ROOT / 'corfu-2026/dinner-tables.html').read_text(encoding='utf-8')
    assert '/api/dinner-seating' in html and 'corfu2026-gala-token' in html
    assert 'noindex' in html and '@' not in re.sub(r'@(media|page)', '', html)
    for tab in ('setup', 'plan', 'vip', 'names', 'tables'):
        assert f'data-tab="{tab}"' in html and f'data-view="{tab}"' in html
    assert 'href="dinner-tables.html"' in (ROOT / 'corfu-2026/index.html').read_text(encoding='utf-8')


def test_corfu_dinner_tables_names_same_style(browser, base_url):
    """🍽 ΔΕΙΠΝΟ ΤΡΑΠΕΖΙΑ: όλα τα ονοματεπώνυμα «Γεώργιος Παπαδόπουλος» — τα ΚΕΦΑΛΑΙΑ γίνονται πρώτο κεφαλαίο + πεζά, με τόνους όπου είναι γνωστοί."""
    page = browser.new_page()
    page.route('**/api/dinner-seating', lambda r: r.fulfill(status=401, body='{"ok":false}'))
    page.goto(base_url + 'corfu-2026/dinner-tables.html')
    out = page.evaluate("""() => properGuests([{ name: 'ΓΕΩΡΓΙΟΣ', surname: 'ΠΑΠΑΔΟΠΟΥΛΟΣ' }, { name: 'Νίκος', surname: 'Παπαδόπουλος' },
        { name: 'ΑΓΓΕΛΟΣ', surname: 'ΚΑΡΑ-ΜΗΤΣΟΣ' }, { name: 'παύλος', surname: 'σαρωφ' }]).map(g => g.name + ' ' + g.surname)""")
    assert out == ['Γεώργιος Παπαδόπουλος', 'Νίκος Παπαδόπουλος', 'Άγγελος Καρα-Μήτσος', 'Παύλος Σαρωφ'], out
    page.close()


def test_corfu_room_table_ems_only_rows_green_bold(browser, base_url):
    """🛏 Πίνακας Διαμονής (#diamoni): όπου πληρώνει μόνο η ΕΜΣτΕ (χωρίς χρέωση διαμένοντα) η γραμμή είναι πράσινη, έντονη."""
    page = browser.new_page()
    page.goto(base_url + 'corfu-2026/#diamoni')
    page.wait_for_selector('#roomTable tbody tr')
    r = page.evaluate("""() => { rawAttendees = [{ name: 'Α ΑΛΦΑ', room: 'Δίκλινο', travel: '17–20/12/2026' },
        { name: 'Β ΒΗΤΑ', room: 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό', roommate: 'Γ ΓΑΜΜΑ', travel: '18–20/12/2026' },
        { name: 'Γ ΓΑΜΜΑ', room: 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό', travel: '18–20/12/2026' }];
      overrideRows = []; applyRecords(); render();
      return [...document.querySelectorAll('#roomTable tbody tr')].map(tr => [tr.querySelector('td.who').textContent, tr.classList.contains('ems'),
        getComputedStyle(tr.querySelector('td.fee')).color, getComputedStyle(tr.querySelector('td.who')).fontWeight]) }""")
    d = {x[0]: x[1:] for x in r}
    assert d['Β ΒΗΤΑ κ. Γ ΓΑΜΜΑ'] == [True, 'rgb(13, 122, 62)', '800'], r
    assert d['Α ΑΛΦΑ'][0] is False and d['Α ΑΛΦΑ'][2] != '800', r
    assert 'πληρώνει μόνο η ΕΜΣτΕ' in page.inner_text('#diamoni .sub')
    page.close()


def test_corfu_room_calc_button_editable_text(browser, base_url):
    """🛏 Πίνακας Διαμονής: κουμπί «🧮 Υπολογισμοί» κάτω από τα δωμάτια → επεξεργάσιμο κείμενο κόστους (νύχτες × 90 €, ΕΜΣτΕ / αδελφοί)."""
    page = browser.new_page()
    page.goto(base_url + 'corfu-2026/#diamoni')
    page.wait_for_selector('#roomTable tbody tr')
    page.evaluate("""() => { localStorage.removeItem('corfu2026-roomcalc'); rawAttendees = [
        { name: 'Α ΑΛΦΑ', room: 'Δίκλινο — αποκλειστική χρήση (45 €/βράδυ)' },
        { name: 'Δ ΔΕΛΤΑ', room: 'Δίκλινο — αποκλειστική χρήση (45 €/βράδυ)' },
        { name: 'Ε ΕΨΙΛΟΝ', room: 'Δίκλινο — αποκλειστική χρήση (45 €/βράδυ)' },
        { name: 'Β ΒΗΤΑ', room: 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό', roommate: 'Γ ΓΑΜΜΑ' },
        { name: 'Γ ΓΑΜΜΑ', room: 'Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό' }];
      overrideRows = [{ name: 'Α ΑΛΦΑ', check_in: '17', check_out: '20' }]; applyRecords(); render(); }""")
    assert page.locator('#roomCalc').is_hidden()
    page.click('#roomCalcBtn')
    text = page.input_value('#roomCalcText')
    assert '1. Δωμάτια όπου πληρώνει μόνο η ΕΜΣτΕ' in text and '2 νύχτες × 90 = 180 € (όλα η ΕΜΣτΕ)' in text, text
    assert '3 νύχτες (17–20/12): δωμάτιο 2 → 1 × 3 = 3 νύχτες' in text and 'τα υπόλοιπα 2 δωμάτια → 2 × 2 = 4 νύχτες' in text, text
    assert 'Σύνολο 7 νύχτες → 7 × 90 = 630 €' in text and 'ΕΜΣτΕ: 7 × 45 = 315 €' in text, text
    assert 'Συνολικό κόστος ξενοδοχείου: 9 νύχτες → 9 × 90 = 810 €' in text and 'ΕΜΣτΕ: 180 + 315 = 495 €' in text, text
    assert 'Έλεγχος: 495 + 315 = 810 € ✓' in text, text
    page.fill('#roomCalcText', 'δική μου σημείωση')
    page.reload(); page.wait_for_selector('#roomTable tbody tr')
    assert page.input_value('#roomCalcText') == 'δική μου σημείωση'
    page.click('#roomCalcBtn'); page.click('#roomCalcReset')
    assert 'Συνολικό κόστος ξενοδοχείου' in page.input_value('#roomCalcText')
    page.close()


def test_home_gala_tile_opens_full_width(app):
    """Αρχική: το πλακίδιο «ΣΥΝΕΛΕΥΣΗ GALA- ΞΕΝ- ΜΕΤΑΚΙΝΗΣΗ» ανοίγει σε όλο το πλάτος (ενότητες σε στήλες), όχι στενό και μακρύ."""
    app.page.set_viewport_size({'width': 1280, 'height': 900})
    app.connect_local().go('/')
    tile = app.page.locator('details.dchip[data-tile="grand-lodge-2026"]')
    tile.locator(':scope > summary').click()
    app.page.wait_for_selector('details.dchip[data-tile="grand-lodge-2026"][open] > .dchip-body')
    w = app.page.evaluate("() => [document.querySelector('[data-topic=events] .dash').getBoundingClientRect().width, document.querySelector('[data-tile=\"grand-lodge-2026\"] > .dchip-body').getBoundingClientRect().width, getComputedStyle(document.querySelector('[data-tile=\"grand-lodge-2026\"] > .dchip-body')).gridTemplateColumns.split(' ').length]")
    assert w[1] >= w[0] - 4 and w[2] >= 3, w


def test_corfu_vythoulkas_paid_single_room_2026_12_16():
    """16/12/2026: Δ. Βυθούλκας — δίκλινο μόνος, 45 € ο ίδιος + 45 € η ΕΜΣτΕ (όχι πράσινο)· ο Ν. Λαμπίρης παραμένει με τον Σ. Ροή."""
    r = subprocess.run(['node', '-e', """
import(process.argv[1]).then(L => { const fs = require('fs');
  const a = JSON.parse(fs.readFileSync(process.argv[2])).attendees, o = JSON.parse(fs.readFileSync(process.argv[3])).overrides;
  const rows = L.applyLogisticsOverrides(a, o), rooms = L.buildRoomPlan(rows).rooms;
  const v = rooms.find(x => x.names.includes('ΔΙΟΝΥΣΙΟΣ ΒΥΘΟΥΛΚΑΣ')), l = rooms.find(x => x.names.includes('ΝΙΚΟΛΑΟΣ ΛΑΜΠΙΡΗΣ'));
  console.log(JSON.stringify({ v: [v.names, v.kind, v.occupant, v.hosted, v.nights], l: l.names.slice().sort() })); });
""", str(ROOT / 'core/corfu-logistics.js'), str(ROOT / 'corfu-2026/attendees.json'), str(ROOT / 'corfu-2026/overrides.json')], capture_output=True, text=True, check=True)
    v = json.loads(r.stdout)
    assert v['v'] == [['ΔΙΟΝΥΣΙΟΣ ΒΥΘΟΥΛΚΑΣ'], 'paid', 45, 45, 2], v
    assert v['l'] == ['ΝΙΚΟΛΑΟΣ ΛΑΜΠΙΡΗΣ', 'ΣΠΥΡΙΔΩΝ ΡΟΗΣ'], v
    # «ΕΝΗΜΕΡΩΣΗ ΜΕΓΑΛΟΥ ΤΕΛΕΤΑΡΧΗ»: δωμάτιο με «χωρίς χρέωση» μετρά ως ξενοδοχείο (όχι «Χωρίς ξενοδοχείο»)
    html = (ROOT / 'corfu-2026/index.html').read_text(encoding='utf-8')
    assert '/Δεν δηλώθηκε|Δεν χρειάζεται|Χωρίς ξενοδοχείο|^\\s*όχι/i' in html


def test_corfu_friday_dinner_tile_2026_12_16():
    """Δείπνο Παρασκευής 18/12: πλακίδιο με αριθμό συμμετοχών και «Ανάπτυξη» προς το Google Sheet."""
    import json
    root = Path(__file__).resolve().parent.parent
    html = (root / "corfu-2026" / "index.html").read_text(encoding="utf-8")
    assert 'id="nFriday"' in html and 'id="fridayLink"' in html and "dinner-friday.json" in html
    assert "/gviz/tq?" in html and "setInterval(loadFridayLive,10*60*1000)" in html
    assert 'id="fridayCost"' in html and "άτομα × " in html
    data = json.loads((root / "corfu-2026" / "dinner-friday.json").read_text(encoding="utf-8"))
    assert isinstance(data["persons"], int) and data["persons"] >= 0
    assert data["price_per_person"] == 50
    assert data["sheet"].startswith("https://docs.google.com/spreadsheets/")
    assert not any(key in data for key in ("names", "rows", "emails"))


def test_corfu_friday_dinner_tile_renders_cost(browser, base_url):
    """Πλακίδιο «Δείπνο Παρασκευής 18/12»: ζωντανός αριθμός από το Sheet (gviz) και «N άτομα × 50 € = … €», χωρίς σφάλμα JS."""
    import re as _re
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def gviz(route):
        cb = _re.search(r'responseHandler:(\w+)', route.request.url).group(1)
        route.fulfill(content_type='application/javascript',
                      body=cb + '({"status":"ok","table":{"rows":[{"c":[{"v":17}]}]}});')
    page.route('**/gviz/tq*', gviz)
    page.goto(base_url + 'corfu-2026/')
    expect(page.locator('#fridayCost')).to_have_text('17 άτομα × 50 € = 850 €')
    expect(page.locator('#nFriday')).to_have_text('17')
    assert page.locator('#fridayLink').get_attribute('href').startswith('https://docs.google.com/spreadsheets/')
    assert not errors, errors


def test_letter_signed_by_grand_master(app):
    """Επιστολή με Υπογράφοντα «Ο Μέγας Διδάσκαλος»: υπογραφή του ΜΔ, επιστολόχαρτο «Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ», email χωρίς «Μεγάλη Γραμματεία»."""
    app.connect_local()
    app.page.evaluate("async () => { const m = await import('./core/store.js'); await m.db.save('x', (tx) => tx.setting('gm_email', 'gm@example.com')); }")
    app.go('/letters/new').fill(subject='Επιστολή Μεγάλου Διδασκάλου', body='Αγαπητοί Αδελφοί, κείμενο.')
    assert app.page.locator('select[name=signer] option[value=grandmaster]').count() == 1
    app.page.select_option('#topSigner', 'grandmaster')  # επιλογή από την κορυφή → και στο πεδίο της φόρμας
    assert app.page.input_value('select[name=signer]') == 'grandmaster'
    assert app.page.input_value('[name=recipient_email]') == '' and app.page.input_value('[name=bcc_email]') == ''  # χωρίς τους σταθερούς παραλήπτες / Bcc της Γραμματείας
    assert 'gm@example.com' in app.page.input_value('[name=cc_email]')  # πάντα Κοιν. στον ΜΔ
    app.page.select_option('#topSigner', 'dimitrios')
    assert 'gm@example.com' not in app.page.input_value('[name=cc_email]')
    app.page.select_option('#topSigner', 'grandmaster')
    app.click('👁 Προεπισκόπηση')
    app.page.wait_for_selector('#pv .paper .gm-office')
    assert 'Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ' in app.page.inner_text('#pv .paper .head')
    assert 'ΓΡΑΦΕΙΟ ΜΕΓΑΛΟΥ ΔΙΔΑΣΚΑΛΟΥ' in app.page.inner_text('#pv .paper .head .gm-bureau').upper()
    assert app.page.locator('#pv .paper .head .gm-jewel').count() == 2  # κόσμημα ΜΔ πάνω αριστερά και δεξιά
    assert app.page.locator('#pv .paper .sigrow.sigrow-gm').count() == 1
    assert app.page.inner_text('#pv .paper .gm-pagefoot') == 'Σελίδα 1 από 1'  # αρίθμηση σελίδων, χρυσά μικρά γράμματα
    assert app.page.evaluate("async () => { const P = await import('./core/paper.js'); const h = document.createElement('div'); h.innerHTML = P.letterPaper({ signer: 'grandmaster', page_mode: 'a4', body: 'x', protocol_seq: 5 }); document.body.append(h); await P.paginatePaper(h.firstElementChild); const n = h.querySelector('.sheet-no'); const c = getComputedStyle(n).color; h.remove(); return [n.textContent.includes('Σελίδα 1 από 1'), c]; }") == [True, 'rgb(177, 138, 67)']
    gm = app.page.evaluate("async () => { const P = await import('./core/paper.js'); return [P.protoLabel({ protocol_seq: 20630, signer: 'grandmaster' }), P.protoLabel({ protocol_seq: 20630, signer: 'dimitrios' })]; }")
    assert gm == ['20630 GM', '20630'], gm
    assert app.page.get_attribute('#pv .paper .signature-img', 'src').endswith('signature_grand_master.png')
    assert 'Μπενετάτος' in app.page.inner_text('#pv .paper .sign')
    assert 'Με αδελφική αγάπη και εκτίμηση,' in app.page.inner_text('#pv .paper') and 'Με αφοσίωση και εκτίμηση' not in app.page.inner_text('#pv .paper')
    r = app.page.evaluate("""async () => { const G = await import('./core/gmail.js'); const M = await import('./core/mail.js');
      const h = G.mailHtml(M.GM_MAIL_HEADER + '\\n\\nΚείμενο'), g = G.mailHtml('Κείμενο');
      return [h.includes('Ο Μέγας Διδάσκαλος'), h.includes('Μεγάλη Γραμματεία'), g.includes('Μεγάλη Γραμματεία'), M.withMailHeader(M.GM_MAIL_HEADER + '\\n\\nx').startsWith(M.GM_MAIL_HEADER)]; }""")
    assert r == [True, False, True, True], r


def test_decree_signed_only_by_grand_master(app):
    """Διάταγμα — «Υπογραφές: Μόνο ο Μέγας Διδάσκαλος»: χωρίς υπογραφή Μ. Γραμματέως, επιστολόχαρτο «Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ»· η επιλογή αποθηκεύεται."""
    app.connect_local()
    app.go('/decrees/new')
    app.page.wait_for_function("() => document.querySelector('#dprev .paper .decsig')")
    assert app.page.locator('#dprev .decsig .signature-img').count() == 2  # προεπιλογή: ΜΓ + ΜΔ
    app.page.select_option('#dSigner', 'grandmaster')
    app.page.wait_for_function("() => document.querySelector('#dprev .decsig-gm')")
    srcs = app.page.eval_on_selector_all('#dprev .decsig .signature-img', 'xs => xs.map((x) => x.getAttribute("src"))')
    assert len(srcs) == 1 and srcs[0].endswith('signature_grand_master.png'), srcs
    assert 'ΜΕΓΑΣ ΓΡΑΜΜΑΤΕΥΣ' not in app.page.inner_text('#dprev .decsig').upper().replace('Ύ', 'Υ')
    assert 'Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ' in app.page.inner_text('#dprev .paper .head')


def test_decree_ready_button_in_list(app):
    """Αρχείο Διαταγμάτων: «✅ Έτοιμο» δίπλα σε κάθε Πρόχειρο — γίνεται Έτοιμο και κρατά τον αριθμό πρωτοκόλλου του."""
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => tx.insert('decree_documents', { decree_no: 777, decree_year: 2026, decree_date: '2026-12-20', subject: 'ΔΙΑΤΑΓΜΑ υπ’ αριθμ. 777/2026 – Δοκιμή', matter: 'Δοκιμή', body: 'x', status: 'draft', protocol_seq: 20999, rules: JSON.stringify({ action: 'general' }) })); }""")
    app.go('/decrees')
    row = app.page.locator('tr', has_text='777/2026')
    assert 'Πρόχειρο' in row.inner_text()
    app.page.once('dialog', lambda d: d.accept())
    row.locator('[data-act=readyRow]').click()
    app.page.wait_for_function("() => [...document.querySelectorAll('tr')].some((r) => r.innerText.includes('777/2026') && r.innerText.includes('✓ Έτοιμο'))")
    st = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const d = db.all('decree_documents').find((x) => x.decree_no === 777); return [d.status, d.protocol_seq]; }")
    assert st == ['ready', 20999], st
    assert app.page.locator('tr', has_text='777/2026').locator('[data-act=readyRow]').count() == 0


def test_word_letter_of_grand_master_has_jewel_header(app):
    """Word επιστολής ΜΔ: κόσμημα ΜΔ στην κεφαλίδα σελίδας (header1.xml, σε κάθε σελίδα)· οι άλλες επιστολές χωρίς κεφαλίδα."""
    app.connect_local()
    r = app.page.evaluate("""async () => { const L = await import('./modules/letters.js');
      const names = async (x) => { const t = new TextDecoder('latin1').decode(new Uint8Array(await (await L.letterDocxBlob(x)).arrayBuffer())); return [t.includes('word/header1.xml'), t.includes('word/_rels/header1.xml.rels'), t.includes('word/footer1.xml')]; };
      const base = { subject: 'Δοκιμή', body: 'Κείμενο', letter_date: '2026-12-21', protocol_seq: 20640, status: 'ready' };
      return [await names({ ...base, signer: 'grandmaster' }), await names({ ...base, signer: 'dimitrios' })]; }""")
    assert r == [[True, True, True], [False, False, False]], r  # footer1.xml: «Σελίδα N από M» με χρυσά γράμματα


def test_letter_body_alignment_buttons(app):
    """Κείμενο επιστολής: κουμπιά στοίχισης (αριστερά/κέντρο/δεξιά/πλήρης) στο επιλεγμένο τμήμα ή σε όλο το κείμενο· σε έντυπο και Word."""
    app.connect_local()
    app.go('/letters/new').fill(subject='Στοίχιση', body='Πρώτη γραμμή\nΔεύτερη γραμμή\nΤρίτη γραμμή')
    assert app.page.locator('.richbar [data-w=align]').count() == 4
    app.page.evaluate("() => { const t = document.querySelector('textarea[name=body]'); const v = t.value; const a = v.indexOf('Δεύτερη'); t.focus(); t.setSelectionRange(a + 2, a + 6); }")
    app.page.click('.richbar [data-w=align][data-a=center]')
    assert app.page.input_value('textarea[name=body]') == 'Πρώτη γραμμή\n[align=center]Δεύτερη γραμμή[/align]\nΤρίτη γραμμή'
    app.click('👁 Προεπισκόπηση')
    app.page.wait_for_selector('#pv .body .ral')
    assert app.page.eval_on_selector('#pv .body .ral', 'e => [e.style.textAlign, e.textContent]') == ['center', 'Δεύτερη γραμμή']
    assert '[align' not in app.page.inner_text('#pv .paper')
    app.page.evaluate("() => { const t = document.querySelector('textarea[name=body]'); t.focus(); t.setSelectionRange(0, 0); }")
    app.page.click('.richbar [data-w=align][data-a=right]')  # χωρίς επιλογή: όλο το κείμενο (η παλιά στοίχιση αντικαθίσταται)
    assert app.page.input_value('textarea[name=body]') == '[align=right]Πρώτη γραμμή\nΔεύτερη γραμμή\nΤρίτη γραμμή[/align]'
    segs = app.page.evaluate("async () => (await import('./core/rich.js')).alignSegments('α\\n[align=center]β[/align]\\nγ')")
    assert [s['align'] for s in segs] == [None, 'center', None], segs


def test_letter_sender_account_choice(app):
    """Επιστολή: «Αποστολή email από» — προεπιλογή το info@· για ειδικές περιπτώσεις (π.χ. επιστολή ΜΔ) το grand.secretary@."""
    app.connect_local()
    app.go('/letters/new').fill(subject='Επιλογή αποστολέα', body='Κείμενο.')
    opts = app.page.eval_on_selector_all('select[name=mail_kind] option', 'xs => xs.map((o) => [o.value, o.textContent])')
    assert opts[0][0] == '' and 'info@nglgreece.gr' in opts[0][1], opts
    assert any(v == 'secretary' and 'grand.secretary@nglgreece.gr' in t for v, t in opts), opts
    assert app.page.input_value('select[name=mail_kind]') == ''
    app.page.select_option('select[name=mail_kind]', 'secretary')
    app.click('💾 Αποθήκευση')
    app.page.wait_for_function("async () => { const {db} = await import('./core/store.js'); const l = db.all('letters').at(-1); return l && l.subject === 'Επιλογή αποστολέα'; }")
    r = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); const M = await import('./core/mail.js'); return [db.all('letters').at(-1).mail_kind, M.senderFor('secretary'), M.senderFor('general')]; }")
    assert r == ['secretary', 'grand.secretary@nglgreece.gr', 'info@nglgreece.gr'], r


def test_lodge_portal_officers_declaration(browser, base_url):
    """Πύλη (Code.gs 10): ο Γραμματέας δηλώνει Σεβάσμιο & Γραμματέα (επιλογή από τα μέλη της Στοάς, σωστή γραφή ονομάτων), θητεία,
    Εγκατάσταση κατά τον Κανονισμό και απαντά αν ο Κανονισμός είναι εγκεκριμένος."""
    import json as _j
    API = 'https://script.google.com/macros/s/TESTOFF/exec'
    saved = []
    members = [{'id': 1, 'surname': 'Αλφαίος', 'first_name': 'Γεώργιος', 'email': 'a@example.com', 'mobile': '6900000001', 'degree': 'Διδάσκαλος', 'date_ea': '2000-01-01', 'date_fc': '2000-02-01', 'date_mm': '2000-03-01',
                'lodge': {'member_status': '1. ΤΑΚΤΙΚΟ', 'capacity': 'Τακτικό'}, 'ro': {}}]

    def api(route):
        b = _j.loads(route.request.post_data or '{}')
        if b.get('action') == 'login':
            return route.fulfill(json={'ok': True, 'lodge': {'number': '96', 'name': 'ΘΕΜΙΣΤΟΚΛΗΣ'}, 'members': members, 'version': 2, 'note_types': [], 'info': {}})
        if b.get('action') == 'lodge_info_save':
            saved.append(b)
            return route.fulfill(json={'ok': True, 'info': {**b['info'], 'docs': {}, 'at': '2026-12-21T10:00:00Z'}})
        return route.fulfill(json={'ok': True})
    page = browser.new_page()
    page.route('**/lodge/portal.json*', lambda r: r.fulfill(json={'api_url': API, 'lodges': [{'number': '96', 'name': 'ΘΕΜΙΣΤΟΚΛΗΣ'}], 'names': ['Γεώργιος', 'Δημήτριος']}))
    page.route(API, api)
    page.add_init_script("sessionStorage.setItem('nglg-lodge-session', JSON.stringify({ lodge: '96', session: 's'.repeat(40) }))")
    page.goto(base_url + 'lodge/')
    page.wait_for_selector('#ltitle:has-text("ΘΕΜΙΣΤΟΚΛΗΣ")')
    st = page.inner_text('#infostate')
    assert 'Σεβάσμιος' in st and 'ερώτημα Κανονισμού' in st
    page.fill('#m_name', 'ΓΕΩΡΓΙΟΣ ΑΛΦΑΙΟΣ'); page.dispatch_event('#m_name', 'change')
    assert page.input_value('#m_name') == 'Γεώργιος Αλφαίος'  # σωστή γραφή από τα μέλη της Στοάς + στοιχεία μέλους
    assert page.input_value('#m_mobile') == '6900000001' and page.input_value('#m_email') == 'a@example.com'
    page.fill('#m_since', '2025-06-14'); page.fill('#m_from', '2026-06-13'); page.fill('#m_to', '2027-06-12')
    page.fill('#i_name', 'JOHN SMITH'); page.dispatch_event('#i_name', 'change')
    assert page.input_value('#i_name') == 'John Smith'  # ξένο όνομα: proper case με λατινικά
    page.fill('#i_mobile', '6900000111'); page.fill('#s_email', 'John@Example.com')
    page.fill('#i_rule', 'το β΄ Σάββατο του Ιουνίου')
    page.check('#i_kan input[value=yes]')
    page.fill('#s_from', '2026-06-13'); page.fill('#s_to', '2026-01-01')
    page.click('#infoSave')
    page.wait_for_selector('#imsg:has-text("πριν από την αρχή")')  # έλεγχος θητείας
    page.fill('#s_to', '2027-06-12')
    page.click('#infoSave')
    page.wait_for_selector('#imsg:has-text("θα τα ελέγξει")')
    i = saved[-1]['info']
    assert i['officers']['master'] == {'name': 'Γεώργιος Αλφαίος', 'mobile': '6900000001', 'email': 'a@example.com', 'since': '2025-06-14', 'from': '2026-06-13', 'to': '2027-06-12', 'member_id': '1'}, i
    assert i['officers']['secretary']['name'] == 'John Smith' and i['officers']['secretary']['email'] == 'john@example.com'
    assert i['installation_rule'] == 'το β΄ Σάββατο του Ιουνίου' and i['kanonismos_checked'] == 'yes'
    page.close()


def test_proper_names(app):
    """Σωστή γραφή ονομάτων: «ΔΗΜΗΤΡΙΟΣ» → «Δημήτριος» (τόνοι από Μητρώο / Εορτολόγιο), ξένα «John Smith»."""
    app.connect_local()
    r = app.page.evaluate("""async () => { const { db } = await import('./core/store.js'); const N = await import('./core/names.js');
      await db.save('x', (tx) => { tx.insert('member_registry', { surname: 'Παπαδόπουλος', first_name: 'Δημήτριος', active: 1 }); });
      return [N.properName('ΔΗΜΗΤΡΙΟΣ ΠΑΠΑΔΟΠΟΥΛΟΣ'), N.properName('δημητριος  παπαδοπουλος'), N.properName('JOHN McDONALD'), N.properName("o'brien jean-luc"),
        N.nameIssue('ΔΗΜΗΤΡΙΟΣ'), N.nameIssue('Δημητριος'), N.nameIssue('Δημήτριος'), N.nameIssue('Jοhn')]; }""")
    assert r[:4] == ['Δημήτριος Παπαδόπουλος', 'Δημήτριος Παπαδόπουλος', 'John McDonald', "O'Brien Jean-Luc"], r
    assert r[4] == 'όλο κεφαλαία' and r[5] == 'χωρίς τόνο' and r[6] == '' and r[7] == 'ανάμεικτα ελληνικά-λατινικά', r


def test_lodge_officers_page_entry_and_portal_approval(app):
    """#/lodge-officers: γρήγορη εισαγωγή ανά Στοά (Μητρώο → κινητό/email, θητεία, Εγκατάσταση, Κανονισμός), ελλείψεις,
    και έγκριση της δήλωσης της Πύλης (περνά στα πεδία μόνο με την έγκριση)."""
    app.connect_local()
    ids = app.page.evaluate("""async () => { const { db } = await import('./core/store.js'); let lid, mid;
      await db.save('x', (tx) => { lid = tx.insert('lodges', { number: '901', name: 'ΔΟΚΙΜΗ', status: 'Ενεργή' }).id; tx.insert('lodges', { number: '902', name: 'ΕΠΟΜΕΝΗ', status: 'Ενεργή' });
        mid = tx.insert('member_registry', { surname: 'Παπαδόπουλος', first_name: 'Δημήτριος', email: 'old@example.com', mobile: '6900000001', active: 1 }).id;
        tx.insert('member_lodges', { member_id: mid, lodge_number: '901', member_status: '1. ΤΑΚΤΙΚΟ' }); });
      return [lid, mid]; }""")
    lid, mid = ids
    app.go('/lodge-officers?q=901')
    t = app.text()
    assert 'ΔΟΚΙΜΗ' in t and 'δεν έχει δηλωθεί' in t
    app.go(f'/lodge-officers/{lid}')
    app.page.fill('[name=master_name]', 'ΔΗΜΗΤΡΙΟΣ ΠΑΠΑΔΟΠΟΥΛΟΣ'); app.page.dispatch_event('[name=master_name]', 'change')
    assert app.page.input_value('[name=master_name]') == 'Δημήτριος Παπαδόπουλος' and app.page.input_value('[name=master_id]') == str(mid)
    assert app.page.input_value('[name=master_mobile]') == '6900000001'
    app.page.fill('[name=master_email]', 'new@example.com')
    app.page.fill('[name=master_term_from]', '2026-06-13'); app.page.fill('[name=master_term_to]', '2027-06-12'); app.page.fill('[name=master_since]', '2025-06-14')
    app.page.fill('[name=secretary_name]', 'JOHN SMITH'); app.page.dispatch_event('[name=secretary_name]', 'change')
    assert app.page.input_value('[name=secretary_name]') == 'John Smith' and app.page.input_value('[name=secretary_id]') == ''
    app.page.fill('[name=secretary_mobile]', '6900000222'); app.page.fill('[name=secretary_email]', 'john@example.com')
    app.page.fill('[name=installation_rule]', 'το β΄ Σάββατο του Ιουνίου'); app.page.select_option('[name=kanonismos_checked]', 'yes')
    app.page.click('#loform button.primary')  # «Αποθήκευση & επόμενη Στοά»
    app.page.wait_for_selector('h1:has-text("ΕΠΟΜΕΝΗ")')
    r = app.page.evaluate(f"""async () => {{ const {{ db }} = await import('./core/store.js'); const l = db.get('lodges', {lid}), m = db.get('member_registry', {mid});
      return [l.master, l.master_id, l.master_term_to, l.master_since, l.secretary, l.secretary_mobile, l.secretary_email, l.installation_rule, l.kanonismos_checked, m.email, m.other_emails, l.officers_checked_at ? 1 : 0]; }}""")
    assert r == ['Δημήτριος Παπαδόπουλος', mid, '2027-06-12', '2025-06-14', 'John Smith', '6900000222', 'john@example.com', 'το β΄ Σάββατο του Ιουνίου', 'yes', 'new@example.com', 'old@example.com', 0], r
    # δήλωση από την Πύλη: εκκρεμεί · τίποτα δεν αλλάζει πριν την έγκριση
    app.page.evaluate(f"""async () => {{ const {{ db }} = await import('./core/store.js'); await db.save('x', (tx) => tx.update('lodges', {lid}, {{ portal_officers_status: 'pending',
      portal_officers: {{ officers: {{ master: {{ name: 'Δημήτριος Παπαδόπουλος', mobile: '6900000001', email: 'new@example.com', since: '2025-06-14', from: '2026-06-13', to: '2028-06-10' }},
        secretary: {{ name: 'John Smith', mobile: '6900000333', email: 'john@example.com', since: '', from: '2026-06-13', to: '2027-06-12' }} }}, installation_rule: 'τον Ιούνιο', kanonismos_checked: 'yes', at: '2026-12-21T10:00:00Z', by: 'Γραμματέας 901' }} }})); }}""")
    app.go('/lodge-officers?f=pending')
    assert 'ΔΟΚΙΜΗ' in app.text() and 'ΕΠΟΜΕΝΗ' not in app.text()
    app.go(f'/lodge-officers/{lid}')
    app.page.wait_for_selector('.lo-decl.pending')
    assert 'Γραμματέας 901' in app.page.inner_text('.lo-decl')
    app.page.click('[data-act=useDecl]')
    assert app.page.input_value('[name=master_term_to]') == '2028-06-10' and app.page.input_value('[name=secretary_mobile]') == '6900000333'
    app.page.click('[data-act=saveStay]')
    app.page.wait_for_selector('.lo-decl:not(.pending)')
    r = app.page.evaluate(f"""async () => {{ const {{ db }} = await import('./core/store.js'); const l = db.get('lodges', {lid}); return [l.portal_officers_status, l.master_term_to, l.secretary_mobile, l.installation_rule, l.officers_checked_at ? 1 : 0]; }}""")
    assert r == ['approved', '2028-06-10', '6900000333', 'τον Ιούνιο', 1], r


def test_greeting_first_name_vocative(app):
    """Ευχές: προσφώνηση με το μικρό όνομα στην κλητική («Αγαπημένε μου Δημήτριε,»)."""
    app.connect_local()
    names = ['Δημήτριος', 'Νικόλαος', 'Γεώργιος', 'Ιωάννης', 'Κωνσταντίνος', 'Ανδρέας', 'Λουκάς', 'Παναγιώτης', 'Γιώργος', 'Νίκος', 'Πέτρος', 'Παύλος', 'Σπύρος', 'Χρήστος', 'Μάριος', 'Στέλιος',
             'Αλέξανδρος', 'Θεόδωρος', 'Άγγελος', 'Σπυρίδων', 'Ιάσων', 'Χαράλαμπος', 'Εμμανουήλ', 'Μιχαήλ', 'Σπυρίδων Διονύσιος', 'ΝΙΚΟΛΑΟΣ', 'Dennis', 'François', '']
    got = app.page.evaluate("async (xs) => { const N = await import('./modules/namedays.js'); return xs.map((x) => N.vocativeName(x)); }", names)
    assert got == ['Δημήτριε', 'Νικόλαε', 'Γεώργιε', 'Ιωάννη', 'Κωνσταντίνε', 'Ανδρέα', 'Λουκά', 'Παναγιώτη', 'Γιώργο', 'Νίκο', 'Πέτρο', 'Παύλο', 'Σπύρο', 'Χρήστο', 'Μάριε', 'Στέλιο',
                   'Αλέξανδρε', 'Θεόδωρε', 'Άγγελε', 'Σπυρίδων', 'Ιάσων', 'Χαράλαμπε', 'Εμμανουήλ', 'Μιχαήλ', 'Σπυρίδων Διονύσιε', 'ΝΙΚΟΛΑΕ', 'Dennis', 'François', ''], got


def test_greeting_email_gm_photo_and_signature(app):
    """Ευχές: μέσα στο email η φωτογραφία του ΜΔ χωρίς φόντο, αριστερά του κειμένου (από το ιδιωτικό αποθετήριο, ενσωματωμένη cid) και η εικόνα της υπογραφής του πάνω από το όνομά του."""
    app.connect_local()
    r = app.page.evaluate("""async () => { const N = await import('./modules/namedays.js'); const G = await import('./core/gmail.js'); const {db} = await import('./core/store.js');
      const text = 'Αγαπητέ Αδελφέ,\\n\\nΧρόνια πολλά.\\n\\nΜε αδελφική αγάπη,\\n\\nΣεβτ. Αδ. Ιωάννης Μπενετάτος\\nΜέγας Διδάσκαλος';
      const before = N.greetHtml(text);
      await db.save('x', (tx) => tx.putFile(N.GM_PHOTO_FILE, new Uint8Array([255, 216, 255, 224, 1, 2, 3])));
      const h = N.greetHtml(text), e = await G.embedHtml(h);
      const mime = G.buildMime({ from: 'a@b.gr', to: 'c@d.gr', subject: 's', body: 'x', htmlBody: e.html, inline: e.inline });
      const gs = N.greetHtml('Αγαπητέ Αδελφέ,\\n\\nΧρόνια πολλά.\\n\\nΜε εκτίμηση,\\n\\nΠσεβ. Αδ. Κάποιος Άλλος\\nΜέγας Γραμματεύς');
      const gone = await G.embedHtml(h.replace(N.GM_PHOTO_FILE, 'templates/missing.jpg'));
      return { noFile: before.includes('data-dfile'), tag: h.includes(`data-dfile="${N.GM_PHOTO_FILE}"`), order: h.indexOf('ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ') < h.indexOf('data-dfile') && h.indexOf('data-dfile') < h.indexOf('Αγαπητέ'), left: /<td data-gmphoto="1" width="150"[^>]*>\\s*<img data-dfile=[^>]*width="140"[^>]*><\\/td><td valign="top"[^>]*><p/.test(h),
        sign: h.includes(N.GM_SIGN_URL) && h.indexOf(N.GM_SIGN_URL) < h.indexOf('Ιωάννης Μπενετάτος'), gsSign: gs.includes(N.GM_SIGN_URL),
        cids: e.inline.map((i) => i.cid + ':' + i.type), embedded: e.html.includes('src="cid:nglg-file-1"') && !e.html.includes('data-dfile') && e.html.includes('cid:nglg-gm-signature'),
        mime: mime.includes('Content-ID: <nglg-file-1>') && /Content-Type: image\\/png; name="gm-portrait.png"/.test(mime) && mime.includes('Content-ID: <nglg-gm-signature>'),
        missing: !gone.html.includes('missing.jpg') && !gone.html.includes('data-dfile'), paste: !N.withoutPrivateImages(h).includes('data-dfile') && N.withoutPrivateImages(h).includes('Χρόνια πολλά') }; }""")
    assert r == {'noFile': False, 'tag': True, 'order': True, 'left': True, 'sign': True, 'gsSign': False, 'cids': ['nglg-greet-emblem:image/jpeg', 'nglg-gm-signature:image/png', 'nglg-file-1:image/png'], 'embedded': True, 'mime': True, 'missing': True, 'paste': True}, r


def test_greeting_email_has_emblem_header(app):
    """Ευχές ονομαστικής εορτής: το έμβλημα «ΕΓΩ ΕΙΜΙ Ο ΩΝ» στην κεφαλίδα· στην αποστολή μέσω Gmail ενσωματώνεται (cid, image/jpeg)."""
    app.connect_local()
    r = app.page.evaluate("""async () => { const N = await import('./modules/namedays.js'); const G = await import('./core/gmail.js');
      const h = N.greetHtml('Αγαπητέ Αδελφέ,\\n\\nΧρόνια πολλά.');
      const e = await G.embedHtml(h);
      const mime = G.buildMime({ from: 'a@b.gr', to: 'c@d.gr', subject: 's', body: 'x', htmlBody: e.html, inline: e.inline });
      return [h.includes(N.GREET_EMBLEM_URL), h.indexOf(N.GREET_EMBLEM_URL) < h.indexOf('ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ'), e.html.includes('cid:nglg-greet-emblem') && !e.html.includes(N.GREET_EMBLEM_URL),
        e.inline.length, /Content-Type: image\\/jpeg; name="emblem.jpg"/.test(mime), mime.includes('Content-ID: <nglg-greet-emblem>')]; }""")
    assert r == [True, True, True, 1, True, True], r


def test_letters_archive_drafts_first(app):
    """Αρχείο Επιστολών: τα Πρόχειρα εμφανίζονται πρώτα, μετά τα Έτοιμα κατά αριθμό πρωτοκόλλου."""
    app.connect_local()
    app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      await db.save('x', (tx) => { tx.insert('letters', { subject: 'Έτοιμη Α', status: 'ready', protocol_seq: 90001, protocol_no: '90001', letter_date: '2026-12-01' });
        tx.insert('letters', { subject: 'Πρόχειρη Β', status: 'draft', letter_date: '2026-11-01' });
        tx.insert('letters', { subject: 'Έτοιμη Γ', status: 'ready', protocol_seq: 90002, protocol_no: '90002', letter_date: '2026-12-02' }); }); }""")
    app.go('/letters')
    t = app.text()
    assert t.index('Πρόχειρη Β') < t.index('Έτοιμη Γ') < t.index('Έτοιμη Α'), t[:600]


def test_letter_closing_editable(app):
    """Νέα Επιστολή: ο χαιρετισμός (αποφώνηση) είναι επεξεργάσιμο πεδίο· με Υπογράφοντα ΜΔ → «Με αδελφική αγάπη και εκτίμηση,»·
    ό,τι γράψει ο χρήστης μένει και φαίνεται στο έντυπο."""
    app.connect_local()
    app.go('/letters/new').fill(subject='Χαιρετισμός', body='Κείμενο.')
    default = app.page.input_value('[name=closing]')
    assert default and default != 'Με αδελφική αγάπη και εκτίμηση,'
    app.page.select_option('#topSigner', 'grandmaster')
    assert app.page.input_value('[name=closing]') == 'Με αδελφική αγάπη και εκτίμηση,'
    app.page.fill('[name=closing]', 'Με τιμή και αδελφική αγάπη,')
    app.page.select_option('#topSigner', 'dimitrios')
    assert app.page.input_value('[name=closing]') == 'Με τιμή και αδελφική αγάπη,'  # δικό μας κείμενο: δεν αλλάζει
    app.click('👁 Προεπισκόπηση')
    app.page.wait_for_selector('#pv .paper')
    assert 'Με τιμή και αδελφική αγάπη,' in app.page.inner_text('#pv .paper')



def test_decrees_archive_office_column_dense(app):
    """Αρχείο Διαταγμάτων: στήλη «Αξίωμα / Τίτλος» (απονομή → «Πρώην …», διορισμός → αξίωμα)· πυκνός πίνακας."""
    app.connect_local()
    app.page.evaluate("""async () => { const { db } = await import('./core/store.js');
      await db.save('x', (tx) => {
        tx.insert('decree_documents', { decree_no: 519, decree_year: 2026, decree_date: '2026-11-02', matter: 'Απονομής Αξιώματος Πρώην Μεγάλου Αξιωματικού', recipient_name: 'Γεώργιος Δοκιμαστής', status: 'ready', protocol_seq: 20585,
          rules: JSON.stringify({ action: 'award', award_office: 'Πρώτος Μέγας Διάκονος' }), appointments: JSON.stringify([{ first_name: 'Γεώργιος', last_name: 'Δοκιμαστής', office: '' }]) });
        tx.insert('decree_documents', { decree_no: 518, decree_year: 2026, decree_date: '2026-10-28', matter: 'Διορισμού Μεγάλων Αξιωματικών', recipient_name: 'Ευθύμιος Δοκιμαστής', status: 'draft',
          rules: JSON.stringify({ action: 'appoint' }), appointments: JSON.stringify([{ first_name: 'Ευθύμιος', last_name: 'Δοκιμαστής', office: 'Πρώτος Μέγας Επόπτης' }]) }); }); }""")
    app.page.set_viewport_size({'width': 1300, 'height': 900})
    app.go('/decrees')
    app.page.wait_for_timeout(400)
    t = app.text()
    assert 'Πρώην Πρώτος Μέγας Διάκονος' in t and 'Πρώτος Μέγας Επόπτης' in t
    assert app.page.locator('.dec-dense .dec-proin').count() == 1 and app.page.locator('.dec-dense .dec-office').count() == 1


def test_decree_checklist_flow(app):
    """Λίστα ελέγχου Διατάγματος: βήματα με σειρά · «Έτοιμο» (αρ. πρωτοκόλλου) · email στον Μ. Θησαυροφύλακα (ποσά) ·
    «OK αποδοχή & εξόφληση» → ΤΕΛΙΚΟ, φεύγει η κόκκινη ταινία · επόμενο βήμα η τελική αποθήκευση στο Drive."""
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); await db.save('x', (tx) => {
        tx.setting('treasurer_email', 'gt@example.com'); tx.setting('intent_iban', 'GR11 1111');
        tx.insert('decree_documents', { decree_no: 970, decree_year: 2026, decree_date: '2026-12-20', protocol_seq: 20710, protocol_no: '20710', status: 'draft', matter: 'Απονομής', body: 'ΑΠΟΝΕΜΟΜΕΝ', template_key: 'decree-provincial',
          rules: JSON.stringify({ action: 'award', award_office: 'Πρώτος Μέγας Διάκονος' }), appointments: JSON.stringify([{ first_name: 'Γεώργιος', last_name: 'Λιστας', email: 'g@example.com', office: '' }]) }); }); }""")
    did = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('decree_documents').find((d) => d.decree_no === 970).id; }")
    app.page.add_init_script("window.open = (u) => { window.__opened = u; return null; }")
    app.go(f'/decrees/{did}')
    app.page.wait_for_selector('.dec-check')
    steps = app.page.eval_on_selector_all('.dec-check-list li', 'xs => xs.map((x) => [x.dataset.step, x.className])')
    assert [s for s, _ in steps] == ['write', 'preview', 'fix', 'save', 'drive', 'intent', 'accept', 'treasurer', 'ok', 'final', 'send']
    assert dict(steps)['write'] == 'done' and dict(steps)['preview'] == 'cur'
    app.page.once('dialog', lambda dlg: dlg.accept())
    app.page.click('.dec-check [data-act=ready]')
    app.page.wait_for_function("() => !document.querySelector('.dec-check [data-act=ready]') && document.querySelector('.dec-check')")
    assert app.page.get_attribute('.dec-check-list li[data-step=save]', 'class') == 'done'
    # Μ. Θησαυροφύλαξ: Gmail με τα ποσά — καταγράφεται η αποστολή
    app.page.evaluate("() => { window.open = (u) => { window.__opened = u; return null; }; }")
    app.page.click('.dec-check [data-act=treasurer]')
    app.page.wait_for_function("() => document.querySelector('.dec-check-list li[data-step=treasurer]') && document.querySelector('.dec-check-list li[data-step=treasurer]').className === 'done'")
    m = app.page.evaluate(f"async () => {{ const {{db}} = await import('./core/store.js'); const D = await import('./modules/decrees.js'); return D.treasurerMail(db.get('decree_documents', {did})); }}")
    assert m['to'] == 'gt@example.com' and '970/2026' in m['subject'] and 'Γεώργιος Λιστας' in m['body'] and '€' in m['body'] and 'GR11 1111' in m['body'], m
    # OK αποδοχή & εξόφληση → ΤΕΛΙΚΟ, χωρίς κόκκινη ταινία
    assert app.page.locator('.paper .dec-pending').count() == 1
    app.page.once('dialog', lambda dlg: dlg.accept())
    app.page.click('.dec-check [data-act=finalOk]')
    app.page.wait_for_function("() => document.querySelector('.dec-check-list li[data-step=ok]') && document.querySelector('.dec-check-list li[data-step=ok]').className === 'done'")
    assert app.page.locator('.paper .dec-pending').count() == 0
    assert app.page.get_attribute('.dec-check-list li[data-step=accept]', 'class') == 'done'
    r = app.page.evaluate(f"async () => {{ const {{db}} = await import('./core/store.js'); const d = db.get('decree_documents', {did}); return [d.status, !!d.final_at, JSON.parse(d.intent_track)[0].answer]; }}")
    assert r == ['ready', True, 'yes'], r


def test_grand_stewards_tile_table_and_master_date(app):
    """Πλακίδιο 27 «GRAND STEWARDS»: πίνακας εν ενεργεία Μεγάλων Επιμελητών (όνομα, κινητό, email, τάξις, Στοά, Σεβάσμιος από)·
    η ημερομηνία «Σεβάσμιος από» συμπληρώνεται στον πλήρη πίνακα και αποθηκεύεται στο Μητρώο (Στοές μέλους)."""
    app.connect_local()
    mid = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); let mid;
      await db.save('x', (tx) => { mid = tx.insert('member_registry', { surname: 'Επιμελητίδης', first_name: 'Ανδρέας', email: 'st@example.com', mobile: '6900000777', active: 1 }).id;
        tx.insert('member_lodges', { member_id: mid, seq: 1, lodge_name: 'ΑΚΡΟΠΟΛΙΣ', lodge_number: '2', member_status: '1. ΤΑΚΤΙΚΟ' });
        tx.insert('epeteirida', { full_name: 'Επιμελητίδης Ανδρέας', title: 'Μέγας Επιμελητής', active: 1, member_id: mid, province: 'ΑΚΡΟΠΟΛΙΣ 2', current: 'Μέγας Επιμελητής 2026–2027' }); });
      return mid; }""")
    app.go('/members/stewards')
    app.page.wait_for_selector('input.gs-wm')
    row = app.page.locator('#gstab tr', has_text='Επιμελητίδης')
    row.locator('input.gs-wm').fill('2019-06-15'); row.locator('input.gs-wm').dispatch_event('change')
    app.page.wait_for_function("() => !document.querySelector('input.gs-wm[data-busy]')")
    app.page.wait_for_function(f"async () => {{ const {{db}} = await import('./core/store.js'); return db.all('member_lodges').some((l) => l.member_id === {mid} && l.wm_date === '2019-06-15'); }}")
    app.page.wait_for_function("() => !document.querySelector('input.gs-wm[data-busy]')")  # η αποθήκευση ολοκληρώθηκε
    app.go('/')
    t = app.page.locator('.dash [data-tile="grand-stewards-site"]')
    t.locator(':scope > summary').click()
    r = t.locator('.gs-tile tr', has_text='Επιμελητίδης').inner_text()
    assert '6900000777' in r and 'st@example.com' in r and 'Μέγας Επιμελητής' in r and 'ΑΚΡΟΠΟΛΙΣ 2' in r and '15/06/2019' in r, r


def test_mobile_primary_first_more_options(app):
    """Κινητό / Fold: στη Νέα Επιστολή φαίνονται πρώτα τα βασικά (Πρότυπο, Παραλήπτης, Θέμα, Κείμενο, Αποθήκευση)·
    τα δευτερεύοντα (Κοιν., BCC, Υπογράφων, Χαιρετισμός…) ανοίγουν με «⚙ Περισσότερες επιλογές». Σε μεγάλη οθόνη φαίνονται όλα."""
    app.connect_local()
    app.go('/letters/new')
    assert app.page.is_visible('[name=bcc_email]') and not app.page.is_visible('.more-toggle')  # μεγάλη οθόνη: όλα, χωρίς κουμπί
    app.page.set_viewport_size({'width': 720, 'height': 900})  # Fold ανοιχτό
    app.go('/letters/new')
    for sel in ['[name=template_id]', '[name=recipient_name]', '[name=subject]', '[name=body]', '#lf .form-actions button']:
        assert app.page.is_visible(sel), sel
    for sel in ['[name=bcc_email]', '[name=cc_email]', 'select[name=signer]', '[name=closing]', '[name=letter_date]', '#topSigner']:
        assert not app.page.is_visible(sel), sel
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('#lf .form-actions')).position") == 'sticky'
    app.page.click('#lf .more-toggle')
    assert app.page.is_visible('[name=bcc_email]') and app.page.is_visible('[name=closing]') and 'Λιγότερες' in app.page.inner_text('#lf .more-toggle')
    app.page.fill('[name=subject]', 'Από κινητό'); app.page.fill('[name=body]', 'Κείμενο.')
    app.go('/letters')
    assert not app.page.evaluate("() => document.body.classList.contains('show-opts')")  # νέα σελίδα: ξανά τα βασικά
    assert not app.page.is_visible('.protonext') and app.page.is_visible('.hero a:has-text("+ Νέα Επιστολή")')
    app.page.set_viewport_size({'width': 1280, 'height': 900})


def test_mobile_decrees_members_visits_primary_first(app):
    """Κινητό / Fold: Διατάγματα, Μητρώο, Επισκέψεις — πρώτα τα βασικά, τα υπόλοιπα με «⚙ Περισσότερες επιλογές»· χωρίς οριζόντια κύλιση."""
    app.connect_local()
    add_member(app)
    mid = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('member_registry')[0].id; }")
    app.page.set_viewport_size({'width': 380, 'height': 820})
    no_overflow = "() => document.documentElement.scrollWidth <= window.innerWidth + 1"
    # Νέο Διάταγμα: βασικά πεδία, σταθερή μπάρα με «👁 Προεπισκόπηση», οι ρυθμίσεις εικόνων κρυφές
    app.go('/decrees/new')
    app.page.wait_for_selector('#df .form-actions')
    assert app.page.evaluate(no_overflow)
    assert app.page.is_visible('[name=decree_no]') and app.page.is_visible('#df [data-act=toPrev]') and not app.page.is_visible('[name=hmeis_width]')
    app.page.click('#df .more-toggle')
    assert app.page.is_visible('[name=hmeis_width]')
    # Αρχείο Διαταγμάτων
    app.go('/decrees')
    assert app.page.evaluate(no_overflow) and app.page.is_visible('.hero .more-toggle') and not app.page.is_visible('#flt [name=from]')
    # Μητρώο: πρώτα η αναζήτηση· καρτέλα μέλους με τα βασικά
    app.go('/members')
    assert app.page.evaluate(no_overflow) and app.page.is_visible('#msq') and not app.page.is_visible('.mc-cta') and not app.page.is_visible('[data-act=export]')
    app.go(f'/members/{mid}')
    assert app.page.is_visible('#mf [name=surname]') and app.page.is_visible('#mf [name=mobile]') and not app.page.is_visible('#mf [name=other_emails]') and not app.page.is_visible('#mf [name=surname_variants]')
    app.page.click('.more-toggle')
    assert app.page.is_visible('#mf [name=other_emails]')
    # Επισκέψεις: «+ Νέα επίσκεψη» και αναζήτηση· τα υπόλοιπα κουμπιά και φίλτρα κρυφά
    app.go('/visits')
    assert app.page.evaluate(no_overflow) and app.page.is_visible('.visits-top a[href="#/visits/new"]') and app.page.is_visible('#flt [name=q]')
    assert not app.page.is_visible('.visits-top [data-act=listPdf]') and not app.page.is_visible('#flt [name=prov]')
    app.page.click('.visits-top .more-toggle')
    assert app.page.is_visible('.visits-top [data-act=listPdf]') and app.page.is_visible('#flt [name=prov]')
    app.page.set_viewport_size({'width': 1280, 'height': 900})


def test_mobile_namedays_sgy_primary_first(app):
    """Κινητό / Fold: Εορτολόγιο και ΣΓΥ — πρώτα τα βασικά, χωρίς οριζόντια κύλιση· «Ευχές στους επιλεγμένους» σταθερό κάτω."""
    app.connect_local()
    add_member(app)
    app.page.set_viewport_size({'width': 380, 'height': 820})
    no_overflow = "() => document.documentElement.scrollWidth <= window.innerWidth + 1"
    app.go('/namedays')
    assert app.page.evaluate(no_overflow)
    assert app.page.is_visible('#flt [name=frm]') and not app.page.is_visible('[data-act=xlsx]') and not app.page.is_visible('#flt [name=mail]')
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('#sel .nd-actions')).position") == 'fixed'
    app.page.click('.more-toggle')
    assert app.page.is_visible('[data-act=xlsx]') and app.page.is_visible('#flt [name=mail]')
    app.go('/sgy')
    assert app.page.evaluate(no_overflow)
    assert app.page.is_visible('.sgy-top a.primary') and app.page.is_visible('#sgyFlt [name=q]') and not app.page.is_visible('[data-act=copyEmails]') and not app.page.is_visible('#sgyFind')
    app.page.click('.sgy-top .more-toggle')
    assert app.page.is_visible('[data-act=copyEmails]') and app.page.is_visible('#sgyFind')
    app.page.set_viewport_size({'width': 1280, 'height': 900})


def test_epeteirida_decree_filters_and_quick_chips(app):
    """Επετηρίδα: δυναμικά φίλτρα «Διάταγμα» και «Έτος Διατάγματος» (με πλήθος), γρήγορα κουμπιά Όλοι / Εν ενεργεία / Πρώην."""
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { const T = ['Μέγας Γραμματεύς', 'Πρώην Πρώτος Μέγας Διάκονος', 'Πρώην Μέγας Ξιφοφόρος'];
        for (let i = 0; i < 3; i++) tx.insert('epeteirida', { aa: 900 + i, active: i === 0 ? 1 : 0, title: T[i], rank: T[i], full_name: 'Φίλτρος ' + 'ΑΒΓ'[i], province: i ? 'ΑΘΗΝΩΝ' : '', decree_no: i === 2 ? 801 : 800, decree_year: i === 2 ? 2025 : 2026, tmd: 0 }); }); }""")
    app.go('/epeteirida/pinakas')
    app.page.wait_for_selector('#epf [data-s=decree]')
    opts = app.page.eval_on_selector_all('#epf [data-s=decree] option', 'xs => xs.map((o) => o.textContent)')
    assert any(o.startswith('800/2026 (2)') for o in opts) and any(o.startswith('801/2025 (1)') for o in opts), opts
    app.page.select_option('#epf [data-s=decree]', '800/2026')
    rows = lambda: app.page.eval_on_selector_all('#epg tbody tr .c-full_name', 'xs => xs.map((x) => x.textContent)')
    assert sorted(rows()) == ['Φίλτρος Α', 'Φίλτρος Β'], rows()
    # δυναμικά: με επιλεγμένο Διάταγμα 800/2026 το «Έτος Διατάγματος» δείχνει μόνο το 2026
    years = app.page.eval_on_selector_all('#epf [data-s=decree_year] option', 'xs => xs.map((o) => o.value).filter(Boolean)')
    assert years == ['2026'], years
    app.page.click('#epf [data-quick="1"]')  # ✓ Εν ενεργεία
    assert rows() == ['Φίλτρος Α'] and app.page.input_value('#epf [data-s=active]') == '1'
    app.page.click('#epf [data-act=reset]')
    assert len(rows()) >= 3 and app.page.input_value('#epf [data-s=decree]') == ''


def test_epeteirida_table_shows_all_columns_on_desktop(app):
    """Επετηρίδα (πίνακας): σε υπολογιστή και tablet φαίνονται όλες οι στήλες· σε οθόνη υπολογιστή χωρίς οριζόντια κύλιση του πίνακα."""
    import os
    app.connect_local()
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => { for (let i = 0; i < 6; i++) tx.insert('epeteirida', { aa: 700 + i, active: i % 2, title: 'Πρώην Μέγας Έφορος Βιβλιοθήκης και Μουσείου', honorific: 'Λίαν Σεβάσμιος',
        full_name: 'Πλατύστηλος Κωνσταντίνος ' + i, rank: 'Πρώην Αναπληρωτής Μέγας Διδάσκαλος', province: 'ΠΕΙΡΑΙΩΣ & ΝΗΣΩΝ ΑΡΧ. ΑΙΓΑΙΟΥ', decree_no: 800 + i, decree_year: 2026, tmd: 1, tmd_decree: '415/2024',
        current: 'Μέγας Γραμματεύς Εκπαιδεύσεως 502/2026' }); }); }""")
    cols = ['aa', 'regno', 'active', 'title', 'honorific', 'full_name', 'rank', 'province', 'decree_no', 'decree_year', 'tmd', 'tmd_decree', 'current']
    fits = "() => { const w = document.querySelector('.ep-wrap'); return w.scrollWidth <= w.clientWidth + 1; }"
    for width, must_fit in ((1366, True), (1920, True), (820, False)):
        app.page.set_viewport_size({'width': width, 'height': 900})
        app.go('/epeteirida/pinakas')
        app.page.wait_for_selector('#epg tbody tr')
        hidden = [c for c in cols if not app.page.is_visible(f'#epg th.c-{c}')]
        assert not hidden, (width, hidden)
        assert app.page.is_visible('#epg th[data-sort=member]')
        if must_fit:
            assert app.page.evaluate(fits), width
        if os.environ.get('EP_SHOT'):
            app.page.locator('.ep-wrap').screenshot(path=f"{os.environ['EP_SHOT']}/ep{width}.png")
    app.page.set_viewport_size({'width': 1280, 'height': 900})


def test_epeteirida_diatagmata_page(app):
    """📚 Επετηρίδα και Διατάγματα: αρχείο Διαταγμάτων σε PDF με δυναμικά φίλτρα έτους, ΜΑΞ ανά έτος, Γενική Επετηρίδα, Τάξις ΜΔ· και αυτόνομα (?solo=1)."""
    app.connect_local()
    add_member(app, surname='Τεστάκης', first='Πρώτος', email='tmd1@example.com', mobile='6900000001')
    mid = app.page.evaluate("async () => { const {db} = await import('./core/store.js'); return db.all('member_registry').find((m) => m.surname === 'Τεστάκης').id; }")
    app.page.evaluate("""async (mid) => { const {db} = await import('./core/store.js');
      await db.save('x', (tx) => {
        tx.putFile('decrees/archive/2024/415-2024.pdf', new TextEncoder().encode('%PDF-1.4 test'));
        tx.insert('decree_archive', { decree_no: 415, decree_year: 2024, decree_date: '2024-05-18', issuer: 'ΕΜΣτΕ', subject: 'ΑΠΟΝΟΜΗ ΤΜΔ 2024', summary: 'Απονέμει την Τάξιν Μεγάλου Διδασκάλου', file: 'decrees/archive/2024/415-2024.pdf' });
        tx.insert('decree_archive', { decree_no: 305, decree_year: 2018, decree_date: '2018-05-19', issuer: 'ΕΜΣτΕ', subject: 'ΔΙΟΡΙΣΜΟΣ ΜΑΞ 2018 2019', summary: 'Διορίζει τους Μεγάλους Αξιωματικούς', file: 'decrees/archive/2018/305-2018.pdf' });
        tx.insert('decree_archive', { decree_no: 1, decree_year: 2018, decree_date: '2018-06-04', issuer: 'ΕπΜΣτ. Αθηνών', subject: 'ΔΙΟΡΙΣΜΟΣ ΜΕΛΟΥΣ ΣΓΥ', summary: 'Διορίζει μέλος ΣΓΥ', file: '' });
        tx.insert('member_degrees_offices', { member_id: mid, full_name: 'Πρώτος Τεστ', office: 'Μέγας Γραμματεύς', decree_no: 305, decree_year: 2018, valid_from: '2018-05-19', record_type: 'appoint', source: 'decree-pdf' });
        tx.insert('member_degrees_offices', { member_id: null, full_name: 'Δεύτερος Αναπληρωτής', office: 'Αναπληρωτής Μέγας Διδάσκαλος', decree_no: 305, decree_year: 2018, valid_from: '2018-05-19', record_type: 'appoint', source: 'decree-pdf' });
        tx.insert('epeteirida', { aa: 2, active: 0, title: 'Πρώην Μέγας Γραμματεύς', full_name: 'Πρώτος Τεστ', rank: 'Πρώην Μέγας Γραμματεύς', decree_no: 305, decree_year: 2018, tmd: 1, tmd_decree: '415/2024', member_id: mid });
        tx.insert('epeteirida', { aa: 1, active: 1, title: 'Αναπληρωτής Μέγας Διδάσκαλος', full_name: 'Δεύτερος Αναπληρωτής', rank: 'Αναπληρωτής Μέγας Διδάσκαλος', decree_no: 300, decree_year: 2018, tmd: 1, tmd_decree: '363/2021', member_id: 0 });
        tx.insert('epeteirida', { aa: 5, active: 0, title: 'Πρώην Μέγας Ξιφοφόρος', full_name: 'Πρώτος Τεστ', rank: '', decree_no: 290, decree_year: 2016, tmd: 0, member_id: mid });
      }); }""", mid)
    cells = lambda sel: app.page.eval_on_selector_all(sel, 'xs => xs.map((x) => x.textContent.trim())')
    app.go('/epeteirida-diatagmata')
    app.page.wait_for_selector('.epd-dec tbody tr')
    assert app.page.is_visible('#mainnav') and 'ΕΠΕΤΗΡΙΔΑ ΚΑΙ ΔΙΑΤΑΓΜΑΤΑ' in app.page.inner_text('.epd-head h1')
    assert cells('.epd-dec tbody td:first-child') == ['415/2024', '1/2018', '305/2018']  # νεώτερα πρώτα
    chips = cells('.epd-chips [data-year]')
    assert chips[0].startswith('Όλα τα έτη') and any(c.startswith('2018') and '(2)' in c for c in chips) and any(c.startswith('2024') and '(1)' in c for c in chips), chips
    row305 = app.page.locator('.epd-dec tbody tr', has_text='305/2018')
    assert 'Διορίζει τους Μεγάλους Αξιωματικούς' in row305.inner_text() and 'Δεύτερος Αναπληρωτής' in row305.inner_text() and row305.locator(f'a[href="#/members/{mid}"]').count() == 1
    app.page.click('.epd-chips [data-year="2018"]')
    assert cells('.epd-dec tbody td:first-child') == ['1/2018', '305/2018']
    opts = cells('.epd-filters [data-f=issuer] option')
    assert any(o.startswith('ΕΜΣτΕ (1)') for o in opts) and any(o.startswith('ΕπΜΣτ. Αθηνών (1)') for o in opts), opts  # δυναμικά, ανάλογα με το έτος
    app.page.fill('.epd-filters [data-f=q]', 'αναπληρωτής')
    assert cells('.epd-dec tbody td:first-child') == ['305/2018']
    # το PDF ανοίγει από το αποθετήριο δεδομένων
    app.page.click('.epd-chips [data-year=""]'); app.page.fill('.epd-filters [data-f=q]', '415')
    got = app.page.evaluate("""async () => { let u = null; const o = window.open; window.open = (x) => { u = x; return {}; };
      document.querySelector('.epd-dec [data-act=pdf]').click(); for (let i = 0; i < 50 && !u; i++) await new Promise((r) => setTimeout(r, 50)); window.open = o;
      return u ? await (await fetch(u)).text() : null; }""")
    assert got == '%PDF-1.4 test', got
    # Διάταγμα μόνο της εφαρμογής: ίδια μορφή με του αρχείου (θέμα «ΟΝΟΜΑΤΕΠΩΝΥΜΟ ΑΞΙΩΜΑ», χωρίς δεύτερη γραμμή)
    appdec = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = await import('./modules/epeteirida-diatagmata.js');
      const id = await db.save('x', (tx) => tx.insert('decree_documents', { decree_no: '532', decree_year: '2026', decree_date: '2026-12-23', matter: 'Απονομής Αξιώματος Πρώην Μεγάλου Αξιωματικού', recipient_name: 'Ιωάννης Τάδε', drive_title: '20626 - ΔΙΑΤΑΓΜΑ 532 2026 ΙΩΑΝΝΗΣ ΤΑΔΕ ΠΡΩΗΝ ΜΕΓΑΣ ΞΙΦΟΦΟΡΟΣ', drive_pdf: 'https://drive.google.com/file/d/x/view' }).id);
      const d = m.allDecrees().find((x) => x.no === 532); await db.save('x', (tx) => tx.remove('decree_documents', id)); return [d.subject, d.summary]; }""")
    assert appdec == ['ΙΩΑΝΝΗΣ ΤΑΔΕ ΠΡΩΗΝ ΜΕΓΑΣ ΞΙΦΟΦΟΡΟΣ', 'ΙΩΑΝΝΗΣ ΤΑΔΕ ΠΡΩΗΝ ΜΕΓΑΣ ΞΙΦΟΦΟΡΟΣ'], appdec
    # 🗄 το PDF ενός Διατάγματος της εφαρμογής μπαίνει αυτόματα στο αρχείο (μία εγγραφή ανά αριθμό / έτος· νέα αποθήκευση το αντικαθιστά)
    arch = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = await import('./modules/epeteirida-diatagmata.js'); const a = await import('./modules/decree-archive.js');
      const id = await db.save('x', (tx) => tx.insert('decree_documents', { decree_no: '533', decree_year: '2026', decree_date: '2026-12-27', matter: 'Απονομής', recipient_name: 'Ιωάννης Τάδε' }).id);
      const d = db.get('decree_documents', id), title = '20630 - ΔΙΑΤΑΓΜΑ 533 2026 ΙΩΑΝΝΗΣ ΤΑΔΕ ΠΡΩΗΝ ΜΕΓΑΣ ΞΙΦΟΦΟΡΟΣ';
      await a.archiveDecreePdf(d, new Blob(['%PDF-first'], { type: 'application/pdf' }), title); await a.archiveDecreePdf(d, new Blob(['%PDF-second'], { type: 'application/pdf' }), title);
      const rows = db.all('decree_archive').filter((r) => r.decree_no === 533), x = m.allDecrees().find((r) => r.no === 533);
      const text = new TextDecoder().decode(await db.file(rows[0].file));
      await db.save('x', (tx) => { tx.remove('decree_documents', id); tx.remove('decree_archive', rows[0].id); tx.deleteFile(rows[0].file); });
      return [rows.length, rows[0].file, rows[0].subject, rows[0].decree_date, text, x.file, x.app_id === id]; }""")
    assert arch == [1, 'decrees/archive/2026/533-2026.pdf', 'ΙΩΑΝΝΗΣ ΤΑΔΕ ΠΡΩΗΝ ΜΕΓΑΣ ΞΙΦΟΦΟΡΟΣ', '2026-12-27', '%PDF-second', 'decrees/archive/2026/533-2026.pdf', True], arch
    # ΜΑΞ ανά έτος: κατά τάξη προβαδίσματος
    app.go('/epeteirida-diatagmata?tab=max')
    app.page.wait_for_selector('.epd-max tbody tr')
    assert cells('.epd-max tbody td:nth-child(2)') == ['Αναπληρωτής Μέγας Διδάσκαλος', 'Μέγας Γραμματεύς'] and cells('.epd-max tbody td:nth-child(4)') == ['305/2018', '305/2018']
    # Γενική Επετηρίδα: μία γραμμή ανά Αδελφό, από τον Νο 1
    app.go('/epeteirida-diatagmata?tab=gen')
    app.page.wait_for_selector('.epd-gen tbody tr')
    assert cells('.epd-gen tbody td:first-child') == ['1', '2'] and cells('.epd-gen tbody td:nth-child(2)') == ['Αναπληρωτής Μέγας Διδάσκαλος', 'Πρώην Μέγας Γραμματεύς']
    assert app.page.eval_on_selector_all('.epd-gen tbody tr', 'xs => xs.map((x) => x.classList.contains("epd-former"))') == [False, True]  # οι «Πρώην» με απαλό κόκκινο φόντο
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('.epd-gen tr.epd-former td')).backgroundColor") == 'rgb(253, 238, 238)'
    app.page.click('.epd-chips [data-only="former"]')
    assert cells('.epd-gen tbody td:first-child') == ['2']
    # διάταξη: αύξουσα ιεραρχία αξιώματος· στο ίδιο αξίωμα από τον νεώτερο προς τον αρχαιότερο (έτος / αριθμός Διατάγματος)
    order = app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const m = await import('./modules/epeteirida-diatagmata.js');
      const add = await db.save('x', (tx) => [['Παλαιός Ξιφοφόρος', 'Πρώην Μέγας Ξιφοφόρος', 100, 2010, 3], ['Νέος Ξιφοφόρος', 'Πρώην Μέγας Ξιφοφόρος', 400, 2022, 4], ['Μέσος Ξιφοφόρος', 'Πρώην Μέγας Ξιφοφόρος', 399, 2022, 9], ['Ευχέτης Τις', 'Πρώην Μέγας Ευχέτης', 50, 2001, 30]]
        .map(([full_name, title, decree_no, decree_year, aa]) => tx.insert('epeteirida', { aa, active: 0, title, rank: title, full_name, decree_no, decree_year, tmd: 0, member_id: 0 }).id));
      const out = m.generalRoll().map((x) => x.name);
      await db.save('x', (tx) => { for (const id of add) tx.remove('epeteirida', id); });
      return out; }""")
    assert order[0] == 'Δεύτερος Αναπληρωτής' and order.index('Ευχέτης Τις') < order.index('Νέος Ξιφοφόρος') < order.index('Μέσος Ξιφοφόρος') < order.index('Παλαιός Ξιφοφόρος'), order
    # Τάξις Μεγάλου Διδασκάλου: νεώτερος → αρχαιότερος, με κινητό, email, Διάταγμα και ημερομηνία εκδόσεως
    app.go('/epeteirida-diatagmata?tab=tmd&solo=1')
    app.page.wait_for_selector('.epd-tmd tbody tr')
    assert not app.page.is_visible('#mainnav')  # αυτόνομη σελίδα: χωρίς το μενού της εφαρμογής
    assert cells('.epd-tmd tbody td:nth-child(5)') == ['415/2024', '363/2021']
    first = app.page.locator('.epd-tmd tbody tr').first.inner_text()
    assert '6900000001' in first and 'tmd1@example.com' in first and '18/05/2024' in first, first
    # στην καρτέλα του μέλους: σύνδεσμος στο PDF του Διατάγματος
    app.go(f'/members/{mid}')
    assert app.page.locator('a[href="#/epeteirida-diatagmata?q=305/2018"]').count() == 1
    # ενιαίο ιστορικό αξιωμάτων: ίδιο παντού, χωρίς διπλές γραμμές (το «Πρώην Μέγας Γραμματεύς 305/2018» της Επετηρίδας = ο διορισμός 305/2018)
    hist = app.page.evaluate("async (mid) => { const m = await import('./modules/office-history.js'); return m.officeHistory(mid).map((e) => [e.office, m.decreeRef(e), e.date]); }", mid)
    assert hist == [['Τάξις Μεγάλου Διδασκάλου', '415/2024', '2024-05-18'], ['Μέγας Γραμματεύς', '305/2018', '2018-05-19'], ['Πρώην Μέγας Ξιφοφόρος', '290/2016', '']], hist
    page_rows = cells('table.stack td[data-label="Αξίωμα / Τίτλος"]')
    assert page_rows == ['Τάξις Μεγάλου Διδασκάλου', 'Μέγας Γραμματεύς', 'Πρώην Μέγας Ξιφοφόρος'], page_rows  # καρτέλα μέλους
    app.go(f'/members/card?ids={mid}')
    app.page.wait_for_selector('.member-card')
    card = app.page.inner_text('.member-card')
    assert 'Τάξις Μεγάλου Διδασκάλου' in card and '415/2024' in card and '18/05/2024' in card and '290/2016' in card  # Κάρτα Μέλους
    app.go('/epeteirida/pinakas')
    app.page.wait_for_selector('#epg tbody tr')
    h = app.page.locator('#epg tbody tr', has_text='Πρώην Μέγας Γραμματεύς').first.locator('.c-hist')
    assert '📜 2' in h.inner_text()  # το ανώτατο (305/2018) φαίνεται ήδη στη γραμμή· τα άλλα δύο στα «Παλαιότερα αξιώματα»
    h.locator('summary').click()
    assert 'Τάξις Μεγάλου Διδασκάλου' in h.inner_text() and 'Πρώην Μέγας Ξιφοφόρος' in h.inner_text() and h.locator('a[href="#/epeteirida-diatagmata?q=415/2024"]').count() == 1
    app.go('/epeteirida-diatagmata?tab=gen')
    app.page.wait_for_selector('.epd-gen tbody tr')
    assert '📜 2' in app.page.locator('.epd-gen tbody tr', has_text='Πρώην Μέγας Γραμματεύς').inner_text()
    # νέο Διάταγμα: με την επιλογή του Αδελφού φαίνεται το ιστορικό του
    app.go('/decrees/new')
    app.page.wait_for_selector('.dec-person .registry-search')
    app.page.evaluate("""(mid) => { const row = document.querySelector('.dec-person'); const i = row.querySelector('.registry-search'); i.value = 'Τεστάκης'; i.dispatchEvent(new Event('input', { bubbles: true })); }""", mid)
    app.page.click('.dec-person .picker-list button')
    app.page.wait_for_selector('.dec-person .dec-hist')
    dh = app.page.inner_text('.dec-person .dec-hist')
    assert 'Ιστορικό αξιωμάτων του Αδελφού' in dh and 'Μέγας Γραμματεύς' in dh and '305/2018' in dh and 'Τάξις Μεγάλου Διδασκάλου' in dh, dh
    # 📕 βιβλίο PDF για επιλογή ετών: εξώφυλλο + Επετηρίδα και στο τέλος τα Διατάγματα των ετών αυτών (αυτούσια)
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const { loadScript } = await import('./core/pdf.js'); await loadScript('../vendor/pdf-lib.min.js');
      const mk = async (n) => { const d = await window.PDFLib.PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([595, 842]); return d.save(); };
      const a = await mk(2), b = await mk(1);
      await db.save('x', (tx) => { tx.putFile('decrees/archive/2024/415-2024.pdf', a); tx.putFile('decrees/archive/2018/305-2018.pdf', b); }); }""")
    app.go('/epeteirida-diatagmata?tab=book')
    app.page.wait_for_selector('.epd-book [data-act=book]')
    # τα έτη με τικ (ένα ή πολλά)· χωρίς επιλογή το κουμπί είναι ανενεργό
    assert sorted(app.page.eval_on_selector_all('.epd-years [data-booky]', 'xs => xs.map((x) => x.dataset.booky)')) == ['2018', '2024'] and app.page.is_disabled('.epd-book [data-act=book]')
    app.page.check('.epd-years [data-booky="2018"]')
    assert not app.page.is_disabled('.epd-book [data-act=book]') and 'Έτος 2018' in app.page.inner_text('.epd-book-mini') and app.page.inner_text('.epd-book-mini b') == 'ΔΙΑΤΑΓΜΑΤΑ'
    app.page.check('.epd-years [data-booky="2024"]')
    assert 'Έτη 2018–2024' in app.page.inner_text('.epd-book-mini')
    # παραρτήματα: Επετηρίδα (αλφαβητικά ή κατά τάξη τίτλων) και Τάξις ΜΔ — ο τίτλος του εξωφύλλου προσαρμόζεται
    assert not app.page.is_visible('.epd-order')
    app.page.check('[data-bopt=epeteirida]'); app.page.check('[data-bopt=tmd]')
    assert app.page.is_visible('.epd-order') and app.page.is_checked('[data-border=alpha]') and app.page.inner_text('.epd-book-mini b') == 'ΔΙΑΤΑΓΜΑΤΑ ΚΑΙ ΕΠΕΤΗΡΙΔΑ'
    summ = app.page.inner_text('.epd-book-sum')
    assert 'Παράρτημα Α΄: Επετηρίδα (αλφαβητικά)' in summ and 'Παράρτημα Β΄: Τάξις Μεγάλου Διδασκάλου' in summ, summ
    book = app.page.evaluate("""async () => { const m = await import('./modules/epeteirida-diatagmata.js');
      let cover = '', apx = []; const obs = new MutationObserver(() => { const c = document.querySelector('.epd-cover'); if (c) cover = c.innerText;
        for (const t of document.querySelectorAll('.epd-sheet')) { const o = t.querySelector('.epd-sheet-over'); if (o) apx[o.textContent] = [...t.querySelectorAll('tbody tr')].map((r) => r.cells[0].textContent + '|' + r.cells[1].textContent); } });
      obs.observe(document.body, { childList: true, subtree: true });
      const one = await m.makeBook([2018]); const coverOne = cover; const all = await m.makeBook([2018, 2024], { epeteirida: 'alpha', tmd: true }); const coverAll = cover; const alpha = apx['ΠΑΡΑΡΤΗΜΑ Α΄']; const rank = (await m.makeBook([2024], { epeteirida: 'rank' }), apx['ΠΑΡΑΡΤΗΜΑ Α΄']); obs.disconnect();
      const head = new TextDecoder().decode(new Uint8Array(await one.blob.arrayBuffer()).slice(0, 5));
      return { head, coverOne, cover: coverAll, alpha, rank, one: [one.pages, one.front, one.decrees, one.appendix, one.label, one.title], all: [all.pages, all.front, all.decrees, all.appendix, all.skipped, all.title, all.appendices] }; }""")
    assert book['head'] == '%PDF-' and book['one'] == [book['one'][1] + 1, book['one'][1], 1, 0, 'Έτος 2018', 'ΔΙΑΤΑΓΜΑΤΑ'], book  # 2018: το 305/2018 (1 σελίδα), χωρίς παραρτήματα
    assert book['all'][2] == 2 and book['all'][3] == 2 and book['all'][0] == book['all'][1] + 3 + 2 and book['all'][4] == [] and book['all'][5] == 'ΔΙΑΤΑΓΜΑΤΑ ΚΑΙ ΕΠΕΤΗΡΙΔΑ', book
    assert book['all'][6] == ['ΠΑΡΑΡΤΗΜΑ Α΄: Επετηρίδα Μεγάλων Αξιωματικών — αλφαβητικά', 'ΠΑΡΑΡΤΗΜΑ Β΄: Τάξις Μεγάλου Διδασκάλου'], book['all'][6]
    assert book['alpha'] == ['Δεύτερος Αναπληρωτής|1', 'Τεστάκης Πρώτος|2'] and book['rank'][0].startswith('1|'), (book['alpha'], book['rank'])  # αλφαβητικά κατά επώνυμο· κατά τάξη από τον Νο 1
    assert 'Επιμέλεια Εκδόσεως Πσεβ. Αδ. Δημήτριος Σκιαδόπουλος 2026' in book['cover'] and 'Περιέχει: Έτη 2018–2024' in book['cover'] and 'ΠΑΡΑΡΤΗΜΑ Α΄' in book['cover'] and '2018: 1' in book['cover'] and 'Επαρχιακά Διατάγματα' in book['cover'], book['cover']
    assert 'ΠΑΡΑΡΤΗΜΑ' not in book['coverOne'] and 'Έτος 2018' in book['coverOne']
    assert 'ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ' in book['coverOne'] and 'Σεβτ. Αδ. Ιωάννης Μπενετάτος' in book['coverOne'] and 'Επαρχιακά Διατάγματα 1' in book['coverOne'].replace(' — ', ' '), book['coverOne']
    order = app.page.evaluate("""async () => { const m = await import('./modules/epeteirida-diatagmata.js'); let rows = [];
      const obs = new MutationObserver(() => { for (const t of document.querySelectorAll('.epd-sheet')) if (/Ευρετήριο/.test(t.querySelector('h2')?.textContent || '')) rows = [...t.querySelectorAll('tbody tr')].map((r) => r.cells[0].textContent + ' ' + r.cells[2].textContent); });
      obs.observe(document.body, { childList: true, subtree: true }); await m.makeBook([2018, 2024]); obs.disconnect(); return rows; }""")
    assert order == ['305/2018 ΕΜΣτΕ', '415/2024 ΕΜΣτΕ', '1/2018 ΕπΜΣτ. Αθηνών'], order  # πρώτα της Μεγάλης Γραμματείας, πίσω τα Επαρχιακά
    app.page.click('.epd-book [data-bookall="0"]')
    assert app.page.is_disabled('.epd-book [data-act=book]')
    app.page.click('.epd-book [data-bookall="1"]')
    assert app.page.eval_on_selector_all('.epd-years [data-booky]', 'xs => xs.every((x) => x.checked)')
    # κινητό: χωρίς οριζόντια κύλιση
    app.page.set_viewport_size({'width': 380, 'height': 820})
    app.go('/epeteirida-diatagmata')
    app.page.wait_for_selector('.epd-dec tbody tr')
    assert app.page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
    app.page.set_viewport_size({'width': 1280, 'height': 900})


def test_mobile_epeteirida_lodges_greetings(app):
    """Κινητό: Επετηρίδα (βασικά φίλτρα και στήλες), Συμβολικές Στοές (κάρτες), σύνταξη ευχών (πρώτα παραλήπτες και αποστολή)."""
    app.connect_local()
    add_member(app)
    app.page.evaluate("""async () => { const {db} = await import('./core/store.js'); const { today } = await import('./core/util.js'); const md = today().slice(5);
      await db.save('x', (tx) => { tx.insert('epeteirida', { aa: 1, active: 1, title: 'Μέγας Γραμματεύς', full_name: 'Κινητός Α', decree_no: 800, decree_year: 2026 });
        for (const m of tx.all('member_registry')) { tx.update('member_registry', m.id, { email: m.email || 'x' + m.id + '@example.com' }); const n = tx.all('namedays').find((n) => n.name === m.first_name); if (n) tx.update('namedays', n.id, { md }); else tx.insert('namedays', { name: m.first_name, name_key: m.first_name, md }); } }); }""")
    app.page.set_viewport_size({'width': 380, 'height': 820})
    no_overflow = "() => document.documentElement.scrollWidth <= window.innerWidth + 1"
    app.go('/epeteirida/pinakas')
    app.page.wait_for_selector('#epf [data-s=decree]')
    assert app.page.evaluate(no_overflow)
    assert app.page.is_visible('#epf [data-s=title]') and app.page.is_visible('#epf [data-s=decree_year]') and not app.page.is_visible('#epf [data-s=honorific]') and not app.page.is_visible('[data-act=relink]')
    assert app.page.is_visible('#epg th.c-full_name') and not app.page.is_visible('#epg th.c-honorific')
    app.page.click('#epf .more-toggle')
    assert app.page.is_visible('#epf [data-s=honorific]') and app.page.is_visible('#epg th.c-honorific')
    app.go('/lodges')
    assert app.page.evaluate(no_overflow) and app.page.is_visible('.crud-top a.primary') and not app.page.is_visible('.crud-top [data-act=export]')
    assert app.page.evaluate("() => getComputedStyle(document.querySelector('.crud-lodges table.stack tr:not(.stack-head)')).display") == 'grid'
    # σύνταξη ευχών: παραλήπτες και «Αποστολή στους επιλεγμένους» πρώτα· το κείμενο σε κλειστό πλαίσιο
    app.go('/namedays'); app.page.wait_for_selector('#sel input[name=k]')
    app.page.click('[data-act=all]'); app.page.click('#sel .nd-actions button.primary')
    app.page.wait_for_selector('.bulk-send [data-act=sendAll]')
    assert app.page.evaluate(no_overflow) and not app.page.evaluate("() => document.querySelector('#greetTpl').open") and not app.page.is_visible('#gBody')
    assert app.page.evaluate("() => { const t = document.querySelector('.gtbl').getBoundingClientRect().top, d = document.querySelector('#greetTpl').getBoundingClientRect().top; return t < d; }")
    assert int(app.page.inner_text('#gN')) >= 1
    app.page.set_viewport_size({'width': 1280, 'height': 900})


def test_masonic_history_page(browser, base_url):
    """Αυτόνομη σελίδα masonic-history/: ο πίνακας και οι γραμμές σύνδεσης, χωρίς σφάλματα."""
    page = browser.new_page(viewport={'width': 1800, 'height': 1200})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base_url + '/masonic-history/')
    page.wait_for_function("document.querySelectorAll('#links > path').length === 19")
    assert page.locator('.box').count() == 17 and page.locator('.med').count() == 17
    assert not errors, errors
    page.close()
