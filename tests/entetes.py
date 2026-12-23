"""DOC-001. En-tête d’entreprise sur les deux pièces, avec un pixel PNG fictif."""
import base64
from datetime import datetime, timezone
import json


def check_letterhead(browser, url, errors, requests):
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

        def check_identity(root):
            assert 'Bâtiment & <finitions>' in root.locator('.lh-brand').inner_text()
            assert root.locator('.lh-brand finitions').count() == 0
            assert 'bureau@example.invalid' in root.locator('.lh-brand').inner_text()
            assert 'Camille Martin' in root.locator('.lh-meta').inner_text()
            assert 'Reims' in root.locator('.lh-meta').inner_text()
            root.locator('.lh-logo').evaluate('el => el.decode()')

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubExample')
        click('template', '#quoteCommands')
        loc('#f-lh-trade').fill('Bâtiment & <finitions>')
        loc('#f-lh-address').fill('1 rue de l’Exemple, 51100 Reims')
        loc('#f-lh-phone').fill('03 00 00 00 00')
        loc('#f-lh-email').fill('invalide')
        loc('#lhAccent').select_option(value='navy')
        click('templateSave')
        assert 'e-mail' in loc('#lhError').inner_text()
        loc('#f-lh-email').fill('bureau@example.invalid')
        loc('#lhFile').set_input_files({
            'name': 'demo.png', 'mimeType': 'image/png',
            'buffer': base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
        })
        loc('#lhProof img').wait_for(state='attached')
        click('templateSave')
        quote = loc('#modal .lh-quote.lh-navy')
        check_identity(quote)
        assert 'Brouillon' in quote.locator('.lh-state').text_content()
        assert 'hors total' in quote.locator('.lh-extra').inner_text().lower()
        assert quote.locator('.lh-base .lh-option').count() == 0
        assert '5619,02' in ''.join(quote.locator('.grand').inner_text().split())
        for width in (390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert quote.evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        close()
        page.reload()
        loc('#hubChart').wait_for()
        click('hubCurrent', '#side')
        click('transferQuote', '#quoteCommands')
        click('confirmSale')
        click('invoicePreview', '#sales')
        invoice = loc('#modal .billpaper.lh-navy')
        check_identity(invoice)
        assert 'Ne pas émettre' in invoice.inner_text()
        assert '5619,02' in ''.join(invoice.locator('.bp-strong').inner_text().split())
        assert not invoice.locator('.lh-extra, .lh-choices').count()
        close()
        with page.expect_download() as downloaded:
            click('backup', '#side')
        saved = json.loads(downloaded.value.path().read_bytes())
        assert saved['docs'][0]['letterhead']['logo'].startswith('data:image/png;base64,')
        click('sourceQuote', '#sales')
        click('copyQuote', '#side')
        loc('[data-view=head]').click()
        loc('#f-firm').fill('Autre entreprise')
        loc('[data-view=lines]').click()
        click('preview', '#quoteCommands')
        assert not loc('#modal .lh-brand img').count()
        assert 'bureau@example.invalid' not in loc('#modal').inner_text()
