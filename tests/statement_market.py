"""FAC-020 · Lire et exporter le marché sans modifier le journal des ventes."""
import csv
from datetime import datetime, timezone


def check_statement_market(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1100}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def cards():
            return [''.join(txt.split()) for txt in loc('#modal .msCards strong').all_text_contents()]

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubBlank')
        loc('#f-title').fill('Reprise de façade')
        loc('#f-client').fill('Camille Martin')
        loc('#f-business').fill('Exemple maçonnerie')
        click('submit')
        click('add', '.empty')
        loc('[aria-label="Désignation 1.1.1"]').fill('Enduit')
        loc('[aria-label="Quantité 1.1.1"]').fill('10')
        loc('[aria-label="Prix HT 1.1.1"]').fill('100')
        loc('[aria-label="TVA 1.1.1"]').select_option('20')
        click('transferQuote', '#quoteCommands')
        loc('#saleKind').select_option('deposit')
        loc('#depositAmount').fill('240')
        click('confirmSale')
        click('continueSale', '#sales')
        loc('#saleKind').select_option('progress')
        loc('#policy').select_option('proportional')
        loc('#progress').fill('50')
        loc('#retentionRate').fill('5')
        first = loc('#saleRef').input_value()
        click('confirmSale')
        click('marketStatement', '#sales')
        assert 'provisoire' in loc('#modalTitle').inner_text()
        assert cards() == ['600,00€', '500,00€', '480,00€']
        assert 'Retenue à confirmer' in loc('#modal .msPaper').inner_text()
        click('close', '#modal .dialogbar')
        click('continueSale', '#sales')
        loc('#progress').fill('100')
        last = loc('#saleRef').input_value()
        click('confirmSale')
        before = page.evaluate('Sales.serialize()')
        click('marketStatement', '#sales')
        assert 'définitif' in loc('#modalTitle').inner_text()
        assert cards() == ['1200,00€', '0,00€', '960,00€']
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1100})
            assert loc('#modal .msPaper').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        with page.expect_download() as downloaded:
            loc('#msCsv').click()
        with downloaded.value.path().open(encoding='utf-8-sig', newline='') as f:
            rows = list(csv.DictReader(f, delimiter=';'))
        assert [x['Situation'] for x in rows] == [first, last]
        assert [x['TTC cumulé'] for x in rows] == ['600,00', '1200,00']
        assert rows[1]['HT cumulé'] == '1000,00' and rows[1]['TVA cumulée'] == '200,00'
        assert rows[0]['Dont retenues à confirmer'] == '30,00'
        page.evaluate("window.print = () => window.dispatchEvent(new Event('beforeprint'))")
        loc('#msPrint').click()
        paper = loc('#paper .msPaper').text_content()
        for label in ('Exemple maçonnerie', 'Camille Martin', first, last, 'Décompte définitif', 'Acomptes TTC'):
            assert label in paper, label
        page.evaluate("window.dispatchEvent(new Event('afterprint'))")
        assert page.evaluate('Sales.serialize()') == before
