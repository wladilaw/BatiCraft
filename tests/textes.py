"""DEV-024, DEV-025. Descriptif, texte libre, échéancier et conditions générales par l’interface."""
from datetime import datetime, timezone


def check_texts(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def compact(selector):
            return ''.join(loc(selector).first.inner_text().split())

        def menu(line, action):
            loc(f'[aria-label="Actions ligne 1.1.{line}"]').click()
            click(action, '#pop')

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubBlank')
        loc('#f-title').fill('Mur de clôture')
        loc('#f-client').fill('Mme Exemple')
        loc('#f-business').fill('Maçonnerie fictive')
        click('submit')
        click('add', '.empty')
        loc('[aria-label="Désignation 1.1.1"]').fill('Mur en parpaings')
        loc('[aria-label="Prix HT 1.1.1"]').fill('3530')
        loc('[aria-label="TVA 1.1.1"]').select_option('20')
        assert compact('#summary .grand b') == '4236,00€'

        menu(1, 'detail')
        loc('#detailText').fill('  Parpaings creux de 20 cm.\n\nJoints <tirés> deux faces.  ')
        click('detailSave')
        assert 'Parpaings creux' in loc('.detailRow').inner_text()
        click('undo', '#lines')
        assert loc('.detailRow').count() == 0
        click('redo', '#lines')
        assert loc('.detailRow').count() == 1
        # Changer la référence redessine la ligne sans faire disparaître le descriptif.
        loc('[aria-label="Référence 1.1.1"]').fill('MUR')
        loc('[aria-label="Désignation 1.1.1"]').click()
        assert loc('.detailRow').count() == 1
        menu(1, 'textLine')
        loc('[aria-label="Désignation 1.1.2"]').fill('Accès au jardin à dégager')
        assert loc('.line.textLine').count() == 1
        assert compact('#summary .grand b') == '4236,00€'

        loc('[data-view=head]').click()
        click('schedule', '#head')
        loc('[data-act=stepPreset][data-key="30-40-30"]').click()
        loc('.stepRate').first.fill('35')
        assert '105 %' in loc('#stepTotal').inner_text()
        click('stepSave')
        assert '100 %' in loc('#textError').inner_text()
        loc('.stepRate').first.fill('30')
        click('stepSave')
        assert 'En cours de travaux 40 %' in loc('.scheduleLine').inner_text()

        click('template', '#quoteCommands')
        loc('#lhCgv').fill('1. Objet fictif.\n\n2. Paiement <fictif>.')
        click('templateSave')
        text = loc('#modal .lh-quote').inner_text()
        assert 'Joints <tirés> deux faces.' in text and 'Accès au jardin à dégager' in text
        assert 'Conditions générales de vente' in text and 'Paiement <fictif>' in text
        assert 'Àlacommande,30%1270,80€' in compact('#modal .lh-schedule')
        assert loc('#modal .lh-cgv finitions, #modal .lh-detail tirés').count() == 0
        for width in (390, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#modal .lh-quote').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        click('close', '#modal .dialogbar')
        page.reload()
        loc('#hubChart').wait_for()
        click('hubCurrent', '#side')

        # La demande d’acompte reprend l’échéancier, sans devenir une facture.
        click('quoteFollow', '#quoteCommands')
        assert not loc('#modal [data-act=depositMail]').count()
        click('quoteSent')
        click('quoteFollow', '#quoteCommands')
        click('depositMail')
        assert '1 270,80 €' in loc('#mailBody').input_value().replace('\u00a0', ' ').replace('\u202f', ' ')
        page.evaluate("window.print = () => window.dispatchEvent(new Event('beforeprint'))")
        click('mailPdf')
        request = loc('#paper .lh-request').text_content()
        assert 'n’est pas une facture' in request and 'Brouillon' in request
        assert page.title().startswith('Demande d’acompte')
        page.evaluate("window.dispatchEvent(new Event('afterprint'))")
        assert page.title() == 'BatiCraft · Gestion de chantier'
        click('close')

        # Le premier versement prévu est proposé, puis la facture reprend le descriptif.
        click('transferQuote', '#quoteCommands')
        loc('#saleKind').select_option('deposit')
        assert loc('#depositAmount').input_value() == '1270,80'
        click('confirmSale')
        click('continueSale', '#sales')
        click('confirmSale')
        assert compact('#invoiceBalance') == '2965,20€'
        click('invoicePreview', '#sales')
        paper = loc('#modal .billpaper')
        assert 'Parpaings creux de 20 cm.' in paper.inner_text()
        assert paper.locator('.lh-note').inner_text().strip() == 'Accès au jardin à dégager'
        assert paper.locator('.bp-tax tbody tr').count() == 1
        assert not paper.locator('.lh-cgv').count()
