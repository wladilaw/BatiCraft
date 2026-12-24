"""DEV-020. Réviser un devis déjà facturé sans modifier la pièce d’origine."""
from datetime import datetime, timezone


def check_revision(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        ctx.on("request", lambda r: requests.append(r.url) if r.url.startswith("http") else None)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        loc = page.locator

        def click(action, scope='#quoteCommands'):
            loc(f'{scope} [data-act="{action}"]').click()

        def snapshot():
            return page.evaluate('JSON.parse(localStorage.getItem("baticraft.dossier.2"))')

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubExample', '#modal')
        loc('#transferButton').click()
        click('confirmSale', '#modal')
        click('sourceQuote', '#sales')
        old = snapshot()
        source = old['docs'][0]
        qty = loc('[aria-label="Quantité 1.1.1"]')
        assert qty.is_disabled()
        click('reviseQuote')
        assert loc('#revNext').inner_text() == source['ref'] + '-R01'
        click('close', '#modal .dialogbar')
        assert snapshot() == old
        click('reviseQuote')
        loc('#revConfirm').click()
        assert qty.is_enabled()
        qty.fill('2')
        click('compareQuote')
        assert '+145,00€' in compact('#revReport .rev-ht')
        assert '+159,50€' in compact('#revReport .rev-gross')
        assert loc('#revList li').count() == 1
        assert 'Déboursé' not in loc('#revList').inner_text()
        loc('#revFilter').select_option(label='Retrait')
        assert loc('#revList li').count() == 0
        click('revSwap', '#modal')
        assert '−159,50€' in compact('#revReport .rev-gross')
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width':width, 'height':1024})
            assert loc('#revView').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        click('revOpen', '#modal')
        assert qty.is_disabled()
        state = snapshot()
        assert state['events'] == old['events']
        assert state['docs'][0] == source
        assert state['docs'][1]['groups'][0]['rows'][0]['q'] == '2'
        page.reload()
        loc('#hubChart').wait_for()
        click('hubCurrent', '#side')
        click('compareQuote')
        assert '+145,00€' in compact('#revReport .rev-ht')

        # Un indice sous autoliquidation demande une décision explicite.
        click('revOpen', '#modal')
        loc('[data-view=france]').click()
        loc('#fr-kind').select_option(value='pro')
        loc('#fr-buyerId').fill('000987651')
        loc('#fr-vat').select_option(value='reverse')
        loc('#fr-subcontract').check()
        loc('[data-view=variants]').click()
        click('varDeduct', '#variants')
        loc('#varReason').fill('Nettoyage à retirer')
        loc('#varAmount').fill('100')
        loc('#varSave').click()
        click('reviseQuote')
        loc('#revConfirm').click()
        assert 'autoliquidation' in loc('#revTaxNotice').inner_text()
        assert snapshot()['docs'][0]['deductions'][0]['rate'] == '0'
        click('revFixTax', '#modal')
        assert loc('#fr-vat').input_value() == 'normal'
        click('compareQuote')
        assert loc('#revTaxNotice').is_visible()
        click('revFixDeductions', '#modal')
        click('varDeduct', '#varDeductions .varItem')
        loc('#varRate').select_option(value='10')
        loc('#varSave').click()
        click('compareQuote')
        assert loc('#revReport .rev-gross').is_visible()
        state = snapshot()
        assert state['docs'][0]['deductions'][0]['rate'] == '10'
        assert state['docs'][1]['deductions'][0]['rate'] == '0'
