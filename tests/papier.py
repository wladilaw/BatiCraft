"""DOC-002. Papier à en-tête réglé une fois, repris par les devis, la facture et le PDF."""
import base64
from datetime import datetime, timezone
import json

# Trois pixels bleus et un pixel transparent, dessinés pour ce test.
LOGO = base64.b64decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAQAAAABCAYAAAD5PA/NAAAAFElEQVR4XmOU9Zv3nwEKHm9KYgQAIoIEAmQqLX8AAAAASUVORK5CYII=')


def check_paper(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').click()

        def close():
            click('close', '#modal .dialogbar')

        def stored():
            return page.evaluate('JSON.parse(localStorage.getItem("baticraft.dossier.2"))')

        def new_quote(title, business='Murs & Clôtures <Démo>'):
            click('new', '#side')
            loc('#f-title').fill(title)
            loc('#f-client').fill('Mme Exemple')
            loc('#f-clientAddress').fill('12 rue du Modèle, 10000 Troyes')
            loc('#f-business').fill(business)
            click('submit')
            click('add', '.empty')
            loc('[aria-label="Désignation 1.1.1"]').fill('Mur en parpaings')
            loc('[aria-label="Prix HT 1.1.1"]').fill('95')

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubBlank')
        loc('#f-title').fill('Mur de clôture')
        loc('#f-client').fill('Mme Exemple')
        loc('#f-business').fill('Murs & Clôtures <Démo>')
        click('submit')
        click('add', '.empty')
        loc('[aria-label="Désignation 1.1.1"]').fill('Mur en parpaings')
        loc('[aria-label="Prix HT 1.1.1"]').fill('95')
        new_quote('Portail')

        # L’aperçu propose de créer le papier. La couleur du logo est reprise d’office.
        click('preview', '#quoteCommands')
        assert 'BatiCraft' in loc('#modal .page footer').inner_text()
        click('template', '#modal .lh-invite')
        assert loc('#lhProof .lh-mark').inner_text() == 'M&'
        loc('#lhFile').set_input_files({'name': 'logo.png', 'mimeType': 'image/png', 'buffer': LOGO})
        loc('#lhTones button').first.wait_for()
        assert loc('#lhAccent').input_value() == 'custom'
        tone = loc('#lhColor').input_value()
        assert int(tone[5:], 16) > int(tone[1:3], 16), tone
        for name, value in {
            'trade': 'Maçonnerie', 'phone': '03 00 00 00 00',
            'legal': 'SARL fictive, SIRET 000 000 000 00000',
            'cover': 'Garantie décennale : Assureur Exemple',
            'bank': 'IBAN FR00 0000 0000, BIC XXXXXXXX',
        }.items():
            loc('#f-lh-' + name).fill(value)
        loc('#lhStyle').select_option(value='band')
        assert 'lh-style-band' in loc('#lhProof').get_attribute('class')
        assert '1 autre' in loc('.lh-all').inner_text()
        click('templateSave')
        sheet = loc('#modal .lh-quote.lh-custom.lh-style-band')
        assert not loc('#modal .lh-invite').count()
        text = sheet.inner_text()
        assert 'Mme Exemple' in text and '10000 Troyes' in text and 'Bon pour accord' in text
        assert 'BatiCraft' not in text and 'Simulation' not in text
        assert 'SIRET 000 000 000 00000' in sheet.locator('footer').inner_text()
        assert sheet.locator('.lh-num', has_text='1.1').count()
        assert loc('#modal').evaluate('el => el.scrollTop') == 0
        close()

        # Les deux devis existants, puis les suivants, partagent un seul logo enregistré.
        new_quote('Appui de fenêtre')
        click('preview', '#quoteCommands')
        sheet.locator('.lh-logo').evaluate('el => el.decode()')
        close()
        data = stored()
        assert [d['letterhead']['logo'] for d in data['docs']] == ['@0'] * 3
        assert len(data['shared']) == 1 and data['shared'][0].startswith('data:image/png;base64,')
        with page.expect_download() as downloaded:
            click('backup', '#side')
        exported = json.loads(downloaded.value.path().read_bytes())
        assert 'shared' not in exported
        assert all(d['letterhead']['logo'] == data['shared'][0] for d in exported['docs'])
        page.reload()
        loc('#hubChart').wait_for()
        assert page.evaluate('Sales.storage() === localStorage.getItem("baticraft.dossier.2")')
        page.evaluate('ref => useDoc(docs.find(d => d.title === ref))', 'Appui de fenêtre')

        # Une autre entreprise ne reçoit jamais ce papier. Le retour au nom le retrouve.
        loc('[data-view=head]').click()
        loc('#f-firm').fill('Autre entreprise')
        loc('[data-view=lines]').click()
        click('preview', '#quoteCommands')
        assert not loc('#modal .lh-logo').count()
        assert 'SIRET' not in loc('#modal').inner_text()
        close()
        loc('[data-view=head]').click()
        loc('#f-firm').fill('Murs & Clôtures <Démo>')
        loc('[data-view=lines]').click()
        click('preview', '#quoteCommands')
        assert sheet.locator('.lh-logo').count() == 1
        close()

        # Le PDF prend le nom de la pièce, puis la fenêtre retrouve son titre.
        title = page.title()
        page.evaluate("window.addEventListener('beforeprint', () => { window.printed = document.title; })")
        if browser.browser_type.name == 'chromium':
            assert page.pdf(prefer_css_page_size=True).startswith(b'%PDF')
            assert page.evaluate('window.printed').startswith('Devis ')
            assert page.evaluate('window.printed').endswith('Mme Exemple')
        assert page.title() == title

        click('transferQuote', '#quoteCommands')
        click('confirmSale')
        click('invoicePreview', '#sales')
        invoice = loc('#modal .billpaper.lh-style-band').inner_text()
        assert 'IBAN FR00 0000 0000' in invoice and 'Ne pas émettre' in invoice
        assert 'Net à payer' in invoice and 'Reste dû' not in invoice.split('Échéancier')[0]
