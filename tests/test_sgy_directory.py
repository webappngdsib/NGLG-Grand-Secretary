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
