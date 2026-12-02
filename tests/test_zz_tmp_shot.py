from test_app import add_member
def test_shot(app):
    app.connect_local()
    add_member(app)
    app.go('/decrees/new')
    app.page.select_option('#dTemplate', 'decree-provincial')
    app.pick('.registry-search', 'Παπαδ')
    app.page.select_option('#dOffice', 'Μέγας Ξιφοφόρος')
    app.page.wait_for_selector('#dprev img[src="img/aponemomen.png"]')
    app.page.wait_for_timeout(800)
    assert app.page.locator('#dprev .dec-name').count() == 1
    app.page.locator('#dprev .paper').screenshot(path='/tmp/claude-0/-home-user-NGLG-Grand-Secretary/c1694ca6-347e-54a5-a4db-e2730e55da28/scratchpad/award.png')
