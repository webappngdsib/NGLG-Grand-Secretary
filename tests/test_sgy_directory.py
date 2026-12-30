"""Πλοήγηση και αναζήτηση στον κατάλογο ΣΓΥ με συνθετικά δεδομένα."""
import json

from playwright.sync_api import expect

from mock_github import MockGitHub


def test_sgy_directory_sign_in_and_filters(app):
    page = app.page
    data = [
        {'id': 1, 'meeting': '2027-01-11', 'period': '2026–2027', 'members': [
            {'surname': 'Βήτα', 'first_name': 'Δοκιμή', 'category': 'Αιρετά', 'province': 'Αθηνών',
             'start': 2025, 'end': 2028, 'committees': [{'name': 'Πρώτη', 'role': 'Μέλος'},
                                                       {'name': 'Δεύτερη', 'role': 'Πρόεδρος'}]},
            {'surname': 'Άλφας', 'first_name': 'Δείγμα', 'category': 'Εξ αξιώματος',
             'roles': ['Πρώτη ιδιότητα', 'Δεύτερη ιδιότητα'], 'committees': [{'name': 'Πρώτη', 'role': 'Πρόεδρος'}]},
            {'surname': 'Γάμμα', 'first_name': 'Δείγμα', 'category': 'Διορισμένα', 'start': 2026, 'end': 2027}],
         'vacancies': [{'category': 'Αιρετά', 'province': 'Κενή θέση', 'start': 2026, 'end': 2029}]},
        {'id': 2, 'meeting': '2026-09-14', 'members': []},
    ]
    gh = MockGitHub()
    blob = gh.put_blob(json.dumps(data).encode())
    gh.ref = gh.put_commit(gh.put_tree({'data/sgy_directory.json': blob}), [], 'Δοκιμή')
    page.route('https://api.github.com/**', gh.handle)
    page.goto(app.base + '#/portal')
    page.locator('.portal-card[href="#/sgy/directory"]').click()
    page.wait_for_selector('#ghForm')
    assert not page.locator('.sgyd').count()
    page.fill('[name=repo]', 'example/test')
    page.fill('[name=token]', gh.token)
    page.locator('#ghForm button').click()
    page.wait_for_selector('#sd-form', timeout=30000)
    rows = page.locator('.sgyd tbody tr')
    expect(rows).to_have_count(3)
    expect(rows.first).to_contain_text('Άλφας')
    def category_styles():
        return rows.evaluate_all('''els => els.map(tr => {
            const name = getComputedStyle(tr.querySelector('button'));
            const frame = matchMedia('screen and (max-width:960px)').matches ? tr : tr.firstElementChild;
            return [name.color, parseFloat(name.fontSize), Number(name.fontWeight),
                    getComputedStyle(frame).borderLeftColor, getComputedStyle(frame).borderLeftStyle];
        })''')

    for media in ('print', 'screen'):
        page.emulate_media(media=media)
        office, elected, appointed = category_styles()
        assert office[0] == office[3] == 'rgb(192, 25, 35)' and office[4] == 'solid'
        assert elected[0] == 'rgb(16, 79, 196)' and elected[1] > office[1] == appointed[1]
        assert appointed[0] == 'rgb(7, 88, 46)' and min(office[2], appointed[2]) >= 700
    page.fill('#sd-form [name=q]', 'δειγμα ΑΛΦΑΣ')
    expect(rows).to_have_count(1)
    expect(rows.first).to_contain_text('Δεύτερη ιδιότητα')
    rows.first.locator('button').click()
    page.locator('dialog [data-committee]').click()
    expect(rows).to_have_count(2)
    page.click('[data-extra]')
    page.select_option('#sd-form [name=position]', 'Πρόεδρος')
    expect(rows).to_have_count(1)  # η προεδρία άλλης επιτροπής δεν αρκεί
    expect(rows.first).to_contain_text('Άλφας')
    page.select_option('#sd-form [name=end]', '2028')
    expect(page.locator('.sd-empty')).to_be_visible()
    page.click('.sd-empty [data-reset]')
    page.select_option('.sgyd [name=order]', 'early')
    expect(rows.first).to_contain_text('Γάμμα')
    expect(rows.last).to_contain_text('Άλφας')
    page.click('[data-popup=vacancies]')
    expect(page.locator('dialog li')).to_have_count(1)
    page.keyboard.press('Escape')

    app.go('/')
    tile = page.locator('[data-tile="sgy"]')
    tile.locator('summary').click()
    tile.locator('.acts a[href="#/sgy/directory"]').click()
    page.wait_for_selector('#sd-form')
    for width in (320, 390, 768, 1024):
        page.set_viewport_size({'width': width, 'height': 850})
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
        assert rows.evaluate_all("els => els.every(el => el.getBoundingClientRect().height <= 62)")
        assert category_styles()[0][3:] == ['rgb(192, 25, 35)', 'solid']
    page.set_viewport_size({'width': 390, 'height': 850})
    page.click('[data-index]')
    page.click('[data-letter="Β"]')
    page.select_option('#sd-form [name=term]', '2025–2028')
    page.select_option('#sd-form [name=end]', '2028')
    expect(rows).to_have_count(1)
    expect(rows.first).to_contain_text('Βήτα')
    assert gh.read_json('data/sgy_directory.json') == data


def test_home_and_portal_topics(app):
    page = app.page
    app.go('/portal')
    sections = page.locator('.topic')
    expected = ['sgy', 'members', 'letters', 'decrees', 'lodges', 'events', 'office', 'library', 'bodies']
    assert sections.evaluate_all('els => els.map(e => e.dataset.topic)') == expected
    assert not page.locator('.sgyd tbody tr').count()
    app.connect_local().go('/')
    assert sections.evaluate_all('els => els.map(e => e.dataset.topic)') == expected
    assert page.locator('[data-topic=sgy] [data-tile]').evaluate_all('els => els.map(e => e.dataset.tile)') == ['sgy', 'sgy-report']
    for key, path in [('sgy', '/sgy/directory'), ('members', '/members'), ('letters', '/letters'), ('decrees', '/decrees')]:
        link = page.locator(f'[data-topic="{key}"] .topic-links a[href="#{path}"]')
        assert link.count() == 1
    for width in (320, 390, 800, 1440):
        page.set_viewport_size({'width': width, 'height': 860})
        page.select_option('[data-topic-jump]', 'decrees')
        expect(page.locator('#topic-decrees')).to_be_focused()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def test_sgy_directory_letter_pdf(app):
    """Το PDF ακολουθεί τα φίλτρα οθόνης και δεν μεταβάλλει το Μητρώο ή το πρωτόκολλο."""
    import pypdf
    app.connect_local()
    page = app.page
    page.evaluate("""async () => {
      const {db} = await import('./core/store.js');
      await db.save('Δοκιμή', tx => {
        const members = [];
        for (let i = 1; i <= 54; i++) {
          const surname = ['','Αλφαδοκιμή','Βηταδοκιμή','Γαμμαδοκιμή','Δελταδοκιμή'][i] || 'Επώνυμο ' + i;
          const first_name = 'Δείγμα';
          const m = tx.insert('member_registry', {surname, first_name, active: 1, no_contact: i === 4 ? 1 : 0,
            mobile: i === 5 ? '' : String(6900000000 + i), email: i === 6 ? 'έλεγχος@example.org' : 'sgy' + i + '@example.org'});
          tx.insert('epeteirida', {member_id: m.id, honorific: i === 1 ? 'Πσεβ. Αδ.' : 'Λίαν Σεβ. Αδ.'});
          members.push({surname, first_name, member_id: i === 3 ? null : m.id,
            category: i <= 2 ? 'Αιρετά' : i === 3 ? 'Διορισμένα' : 'Εξ αξιώματος',
            province: 'Αθηνών', start: 2026, end: 2029,
            committees: [{name: 'Οικονομικών', role: i === 1 ? 'Πρόεδρος' : 'Μέλος'}]});
        }
        tx.insert('sgy_directory', {period: '2026–2027', meeting:'2027-01-11', members});
        tx.insert('sgy_directory', {meeting:'2026-08-01', members:[{surname:'Παλιό μέλος'}]});
      });
    }""")
    app.go('/sgy/directory')
    page.set_viewport_size({'width': 360, 'height': 840})
    pdf_btn = page.locator('.sgyd [data-pdf]')
    expect(pdf_btn).to_be_visible()
    snapshot = """async () => {const {db}=await import('./core/store.js');
      return [db.all('sgy_directory'),db.all('letters'),db.all('sgy_members'),db.all('member_registry').map(r=>r.email)]}"""
    before = page.evaluate(snapshot)

    def read_pdf(button):
        with page.expect_download() as event:
            button.click()
        file = event.value
        assert file.suggested_filename.startswith('ΣΓΥ_Επιστολή_') and file.suggested_filename.endswith('.pdf')
        pdf = pypdf.PdfReader(file.path())
        lines = [p.extract_text() for p in pdf.pages]
        links = [a.get_object()['/A']['/URI'] for p in pdf.pages for a in p.get('/Annots', [])]
        return lines, links

    pages, links = read_pdf(pdf_btn)
    assert len(pages) == 2
    assert all('Ηλεκτρονική διεύθυνση' in p for p in pages)
    assert 'Σελίδα 1 από 2' in pages[0] and 'Σελίδα 2 από 2' in pages[1]
    assert 'ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ' in pages[0] and 'Κατάλογος μελών ΣΓΥ' in pages[0]
    assert 'Όλα τα μέλη' in pages[0] and 'Μέγας Γραμματεύς' in pages[-1]
    full = '\n'.join(pages)
    assert '54 μέλη' in full and 'Παλιό μέλος' not in full
    assert 'Γαμμαδοκιμή Δείγμα Διορισμένος — —' in full and 'Δελταδοκιμή Δείγμα Εξ αξιώματος — —' in full
    assert 'sgy3@' not in full and 'sgy4@' not in full and '6900000003' not in full
    assert 'έλεγχος@example.org' in full and 'χρειάζεται επιβεβαίωση' in full
    assert len(links) == 102 and all('έλεγχος' not in uri for uri in links)
    page.click('[data-cat="Αιρετά"]')
    page.select_option('.sd-order select', 'desc')
    page.select_option('#sd-form [name=committee]', 'Οικονομικών')
    page.select_option('#sd-form [name=term]', '2026–2029')
    page.select_option('#sd-form [name=end]', '2029')
    page.click('[data-extra]')
    page.select_option('#sd-form [name=province]', 'Αθηνών')
    page.select_option('#sd-form [name=duration]', '3')
    page.select_option('#sd-form [name=year]', '2027')
    page.fill('#sd-form [name=q]', 'δειγμα')
    page.click('[data-subject]')
    page.fill('#sd-letter [name=subject]', 'Στοιχεία επικοινωνίας επιτροπής')
    pages, links = read_pdf(page.locator('#sd-letter button'))
    assert len(pages) == 1
    one = ' '.join(pages[0].split())
    for label in ('Στοιχεία επικοινωνίας επιτροπής', 'Αιρετά μέλη', 'Αναζήτηση «δειγμα»', 'Επιτροπή Οικονομικών',
                  'Θητεία 2026–2029', 'Έτος λήξης 2029', 'Επαρχία ή περιφέρεια Αθηνών', 'Διάρκεια θητείας 3 έτη',
                  'Έτος θητείας 2027', 'Επώνυμο Ω–Α'):
        assert label in one
    assert one.index('Λίαν Σεβ. Αδ. Βηταδοκιμή') < one.index('Πσεβ. Αδ. Αλφαδοκιμή')
    assert one.count('Αιρετός') == 2 and 'Γαμμαδοκιμή' not in one
    assert links == ['tel:6900000002', 'mailto:sgy2@example.org', 'tel:6900000001', 'mailto:sgy1@example.org']
    page.click('[data-index]')
    page.click('[data-letter="Α"]')
    page.select_option('#sd-form [name=position]', 'Πρόεδρος')
    pages, links = read_pdf(pdf_btn)
    assert 'Αρχικό Α' in pages[0] and 'Πρόεδρος' in pages[0] and 'Βηταδοκιμή' not in pages[0]
    assert len(links) == 2
    page.fill('#sd-form [name=q]', 'καμία αντιστοιχία')
    expect(pdf_btn).to_be_disabled()
    expect(page.locator('.sgyd [data-subject]')).to_be_disabled()
    assert page.evaluate(snapshot) == before


def test_sgy_directory_pdf_touch(app):
    """Η προεπισκόπηση και η λήψη στο κινητό αφήνουν τον κατάλογο ανοιχτό."""
    import io
    import pypdf
    app.connect_local()
    page = app.page
    page.set_viewport_size({'width': 320, 'height': 720})
    page.evaluate("""async () => {
      const {db} = await import('./core/store.js');
      await db.save('Δοκιμή', tx => tx.insert('sgy_directory', {
        period:'2026–2027', meeting:'2027-01-11',
        members:['Άλφα', 'Βήτα'].map(surname => ({surname, first_name:'Δοκιμή',
          category:'Αιρετά', committees:[{name:'Οικονομικών',role:'Μέλος'}]}))
      }));
      Object.defineProperty(navigator, 'maxTouchPoints', {value: 1});
      Object.defineProperty(navigator, 'canShare', {
        value: ({files}) => files.length === 1 && files[0].type === 'application/pdf'});
      Object.defineProperty(navigator, 'share', {value: async ({files}) => {
        window.shareName = files[0].name;
        throw new DOMException('Ακύρωση', 'AbortError');
      }});
      window.print = () => {window.didPrint = true;};
    }""")
    app.go('/sgy/directory')
    search = page.locator('#sd-form [name=q]')
    search.fill('αλφα')
    original = page.url
    navigations, downloads, popups = [], [], []
    page.on('framenavigated', lambda f: navigations.append(f.url) if f == page.main_frame else None)
    page.on('download', lambda f: downloads.append(f.suggested_filename))
    page.on('popup', lambda p: popups.append(p.url))
    page.route('**/vendor/jspdf.umd.min.js', lambda r: r.abort(), times=1)
    page.click('[data-pdf]')
    expect(page.locator('[data-retry-file]')).to_be_visible()
    page.click('[data-retry-file]')
    sheet = page.locator('#sd-preview svg')
    expect(sheet).to_be_visible()
    expect(sheet).to_contain_text('Άλφα Δοκιμή')
    expect(sheet).not_to_contain_text('Βήτα')
    assert not downloads and not navigations and not popups
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    with page.expect_download() as event:
        page.click('[data-save-file]')
    assert 'Άλφα Δοκιμή' in pypdf.PdfReader(event.value.path()).pages[0].extract_text()
    page.click('[data-share-file]')
    assert page.evaluate('window.shareName') == event.value.suggested_filename
    page.evaluate("() => {URL.createObjectURL = () => {throw new Error('blocked')};}")
    page.click('[data-save-file]')
    expect(page.locator('.sd-file-message')).to_contain_text('Αποθήκευση ως PDF')
    expect(sheet).to_be_visible()
    page.click('[data-print-file]')
    assert page.evaluate('window.didPrint')
    printed = pypdf.PdfReader(io.BytesIO(page.pdf(prefer_css_page_size=True)))
    assert len(printed.pages) == 1 and 'Άλφα' in printed.pages[0].extract_text()
    page.click('[data-dismiss-file]')
    expect(sheet).to_have_count(0)
    expect(search).to_have_value('αλφα')
    expect(page.locator('.sgyd tbody tr')).to_have_count(1)
    assert page.url == original and not navigations and not popups and len(downloads) == 1
