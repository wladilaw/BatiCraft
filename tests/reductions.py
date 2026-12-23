"""FAC-013. Avenant en moins-value sur des travaux déjà commencés."""
from datetime import datetime, timezone


def check_reductions(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1100}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def preview(total):
            assert not loc('#salesError').inner_text(), loc('#salesError').inner_text()
            assert total + '€' in compact('#saleReview'), loc('#saleReview').inner_text()

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubBlank')
        loc('#f-title').fill('Mur de clôture')
        loc('#f-client').fill('Camille Exemple')
        loc('#f-business').fill('Entreprise fictive')
        click('submit')
        click('add', '.empty')
        loc('[aria-label="Désignation 1.1.1"]').fill('Mur')
        loc('[aria-label="Quantité 1.1.1"]').fill('10')
        loc('[aria-label="Prix HT 1.1.1"]').fill('100')
        loc('[aria-label="TVA 1.1.1"]').select_option('20')
        click('transferQuote', '#quoteCommands')
        loc('#saleKind').select_option('progress')
        loc('#progress').fill('40')
        preview('480,00')
        first = loc('#saleRef').input_value()
        click('confirmSale')
        original = page.evaluate('Sales.serialize()')
        click('continueSale', '#sales')
        loc('#progress').fill('70')
        loc('#slAdd').click()
        loc('#adKind').select_option('reduction')
        assert loc('#adRate').input_value() == '100'
        assert '600,00€' in compact('#adAvailable')
        loc('#adName').fill('Retrait du dernier rang')
        loc('#adPrice').fill('100')
        assert '−120,00€' in compact('#adQuote')
        page.evaluate("""() => {
            window.print = () => {
                window.dispatchEvent(new Event('beforeprint'));
                window.dispatchEvent(new Event('afterprint'));
            };
        }""")
        loc('#adApproved').fill('2026-12-23')
        loc('#adInsert').click()
        assert loc('#adError').inner_text()
        loc('#adProof').fill('COURRIEL-INTERNE')
        loc('#adPrice').fill('600,01')
        loc('#adInsert').click()
        assert 'dépasse' in loc('#adError').inner_text()
        assert page.evaluate('Sales.serialize()') == original
        loc('#adPrice').fill('100')
        loc('#adPrint').click()
        draft = loc('#paper .adPaper').text_content()
        assert 'Moins-value' in draft and 'COURRIEL-INTERNE' not in draft
        assert '−120,00€' in ''.join(draft.split())
        loc('#adInsert').click()
        assert loc('#slRate0').input_value() == '70'
        assert '−100,00€' in compact('#slNet1')
        preview('240,00')
        loc('#slRate1').fill('50')
        assert '−50,00€' in compact('#slNet1')
        preview('300,00')
        loc('#adEdit0').click()
        assert loc('#adRate').input_value() == '50' and loc('#adKind').input_value() == 'reduction'
        loc('#adRate').fill('100')
        loc('#adInsert').click()
        preview('240,00')
        second = loc('#saleRef').input_value()
        click('confirmSale')
        click('invoicePreview', '#sales')
        printed = loc('#modal .billpaper').inner_text()
        assert 'Moins-value' in printed and 'COURRIEL-INTERNE' not in printed
        assert '−100,00' in ''.join(printed.split())
        click('close', '#modal .dialogbar')
        page.reload()
        loc('#hubChart').wait_for()
        page.evaluate('ref => Sales.detail(ref)', first)
        click('invoicePreview', '#sales')
        assert 'AVT-01' not in loc('#modal .billpaper').inner_text()
        click('close', '#modal .dialogbar')
        page.evaluate('ref => Sales.detail(ref)', second)
        click('continueSale', '#sales')
        assert loc('#slRate1').input_value() == '100' and loc('#adEdit0').count() == 0
        loc('#slAll').click()
        preview('360,00')
        click('confirmSale')
        click('marketStatement', '#sales')
        assert '1080,00€' in compact('#modal .msCards')
        assert '−100,00€' in compact('#modal .msPaper')
        assert 'COURRIEL-INTERNE' not in loc('#modal .msPaper').inner_text()
