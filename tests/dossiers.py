"""Sociétés locales, vues de devis et récupération des brouillons hors ligne."""
import json


def check_folders(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        loc = page.locator
        page.goto(url)
        loc('#hubChart').wait_for()

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').click()

        def close():
            loc('#modal [data-act=close]').first.click()

        def create(name):
            click('hubStart', '#tourNotice')
            click('hubExample')
            click('info', '#quoteCommands')
            loc('#f-client').fill(name)
            click('submit')
            return loc('#ref').inner_text()

        def backup():
            with page.expect_download() as downloaded:
                click('backup', '#side')
            return json.loads(downloaded.value.path().read_bytes())['docs']

        key = create('Atelier Nord')
        original = backup()
        loc('#hubCompany').click()
        click('folders')
        loc('#folderName').fill('SUDEST')
        click('folderNew')
        page.wait_for_url('**#dossier-SUDEST')
        loc('#tourNotice').wait_for()
        assert create('Atelier Sud') == key
        assert backup()[0]['client'] == 'Atelier Sud'
        loc('#hubCompany').click()
        click('folders')
        loc('#modal [data-act=folderOpen][data-key=PRINCIPAL]').click()
        page.wait_for_url('**#dossier-PRINCIPAL')
        loc('#hubChart').wait_for()
        assert backup() == original

        # Deux profils du même dossier ont des tris, colonnes et favoris différents.
        click('hubCurrent', '#side')
        click('copyQuote', '#side')
        click('info', '#quoteCommands')
        loc('#f-client').fill('Atelier Centre')
        click('submit')
        click('documents', '#side')
        click('viewEdit')
        loc('#viewSort').select_option(value='client')
        loc('#viewFilter').fill('Atelier')
        loc('.viewChoices input[value=site]').uncheck()
        loc('#viewStar').check()
        click('viewSave')
        assert loc('#results tbody tr').count() == 2
        assert 'Centre' in loc('#results tbody tr').first.inner_text()
        assert 'Lieu' not in loc('#results thead').inner_text()
        click('viewEdit')
        loc('#viewProfile').fill('METREUR')
        loc('#viewDirection').select_option(value='desc')
        loc('#viewStar').uncheck()
        loc('.viewChoices input[value=site]').check()
        click('viewSave')
        assert 'Nord' in loc('#results tbody tr').first.inner_text()
        assert not loc('#favoriteQuotes').is_visible()
        page.reload()
        loc('#hubChart').wait_for()
        click('documents', '#side')
        assert 'Nord' in loc('#results tbody tr').first.inner_text()
        click('viewEdit')
        loc('#viewProfile').fill('BUREAU')
        click('viewSwitch')
        close()
        page.reload()
        loc('#hubChart').wait_for()
        loc('#favoriteQuotes').click()
        assert loc('#filterDoc').input_value() == 'Atelier'
        assert 'Lieu' not in loc('#results thead').inner_text()
        assert 'Centre' in loc('#results tbody tr').first.inner_text()

        # DEV-020. Renommer, annuler, rétablir, fermer et récupérer la dernière version.
        loc('#results [data-act=switch]').first.click()
        loc('#rows [data-act=rename]').first.click()
        loc('#modal input').first.fill('Mise en place du chantier')
        loc('#modal .actions button').last.click()
        click('undo', '#lines')
        assert 'Mise en place du chantier' not in loc('#rows').inner_text()
        click('redo', '#lines')
        assert 'Mise en place du chantier' in loc('#rows').inner_text()
        page.close()
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.goto(url)
        loc = page.locator
        loc('#hubChart').wait_for()
        click('hubCurrent', '#side')
        assert 'Mise en place du chantier' in loc('#rows').inner_text()
