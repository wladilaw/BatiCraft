"""FAC-011 et FAC-012. Du relevé de chantier aux trois situations du même marché."""
from datetime import datetime, timezone


def check_situation_lines(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1100}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def fill(i, name, qty, price):
            for field, value in [('Désignation', name), ('Quantité', qty), ('Prix HT', price)]:
                loc(f'[aria-label="{field} 1.1.{i}"]').fill(value)
            loc(f'[aria-label="TVA 1.1.{i}"]').select_option('20')

        def preview(total):
            assert not loc('#salesError').inner_text(), loc('#salesError').inner_text()
            assert total + '€' in ''.join(loc('#saleReview').inner_text().split()), loc('#saleReview').inner_text()

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubBlank')
        loc('#f-title').fill('Mur de clôture')
        loc('#f-client').fill('Mme Exemple')
        loc('#f-business').fill('Maçonnerie fictive')
        click('submit')
        click('add', '.empty')
        fill(1, 'Mur de clôture', '20', '95')
        click('add', '.under')
        fill(2, 'Couvertines', '10', '48')
        click('progressStudy', '#quoteCommands')
        loc('#prLines .prRate').first.fill('50')
        click('prSave', '#sales')
        click('hubQuote', '#sales')
        click('transferQuote', '#quoteCommands')
        loc('#saleKind').select_option('progress')
        loc('#slMode').check()
        loc('#slStudy').click()
        assert loc('#slQty0').input_value() == '10'
        assert loc('#slRate1').input_value() == '0'
        preview('1140,00')
        loc('#slQty0').fill('21')
        assert loc('#salesError').inner_text() and not loc('#saleReview').inner_text()
        loc('#slQty0').fill('10')
        preview('1140,00')
        ref = loc('#saleRef').input_value()
        click('confirmSale')
        # Reprendre la toute première situation ne doit pas proposer une facture à 100 %.
        click('fixInvoice', '#sales')
        loc('[name=fixMode][value=early]').check()
        loc('#f-fixReason').fill('Vérification du métré du mur')
        click('fixConfirm')
        assert loc('#saleKind').input_value() == 'progress'
        assert loc('#slMode').is_checked()
        assert loc('#slQty0').input_value() == '10' and loc('#slRate1').input_value() == '0'
        preview('1140,00')
        ref = loc('#saleRef').input_value()
        click('confirmSale')
        xml = page.evaluate("""ref => Einvoice.xml(Sales.snapshot().papers.get(ref),
                               { billing: 'Rue du test', commitment: '', delivery: '' })""", ref)
        assert '<AvancementPoste><PrecedentPourcent>0.00</PrecedentPourcent><CumulePourcent>50.00</CumulePourcent>' in xml
        click('invoicePreview', '#sales')
        assert '0 % → 50 %' in loc('#modal .slCaption').first.inner_text()
        click('close', '#modal .dialogbar')
        assert page.evaluate('JSON.parse(Sales.serialize()).format') == 'BatiCraft/Dossier-10'
        assert page.evaluate("""() => {
            const older = JSON.parse(Sales.serialize());
            older.format = 'BatiCraft/Dossier-9';
            try { Sales.init(older); } catch (e) { return e.message.includes('Dossier-10'); }
            return false;
        }""")
        page.reload()
        loc('#hubChart').wait_for()
        page.evaluate('ref => Sales.detail(ref)', ref)
        click('continueSale', '#sales')
        assert loc('#slMode').is_checked() and loc('#slMode').is_disabled()
        # 10 m² facturés, ajouter uniquement 3 m² et contrôler le cumul.
        loc('#slBasis').select_option('period')
        assert loc('#slQty0').input_value() == '0'
        loc('#slQty0').fill('3')
        assert loc('#slRate0').input_value() == '15'
        assert '285,00€' in ''.join(loc('#slSummary').inner_text().split())
        preview('342,00')
        loc('#slBasis').select_option('total')
        assert loc('#slQty0').input_value() == '13' and loc('#slRate0').input_value() == '65'
        preview('342,00')
        loc('#slBasis').select_option('period')
        loc('#slQty0').fill('11')
        assert loc('#salesError').inner_text() and not loc('#saleReview').inner_text()
        loc('#slBasis').select_option('total')
        assert loc('#slBasis').input_value() == 'period'
        assert 'rouge' in loc('#slIssue').inner_text()
        loc('#slQty0').fill('3')
        loc('#slTarget').fill('60')
        loc('#slLot0').click()
        assert loc('#slIssue').inner_text() and loc('#slRate0').input_value() == '15'
        assert loc('#slRate1').input_value() == '0'
        loc('#slTarget').fill('25')
        loc('#slLot0').click()
        assert loc('#slRate0').input_value() == loc('#slRate1').input_value() == '25'
        preview('714,00')
        loc('#slReset').click()
        loc('#slBasis').select_option('total')
        assert loc('#slRate0').input_value() == '50' and loc('#slRate1').input_value() == '0'
        loc('#slTarget').fill('25')
        loc('#slLot0').click()
        assert loc('#slIssue').inner_text() and loc('#slRate1').input_value() == '0'
        loc('#slTarget').fill('50')
        loc('#slLot0').click()
        loc('#slRate0').fill('49')
        assert loc('#salesError').inner_text()
        loc('#slRate0').fill('100')
        preview('1428,00')
        click('confirmSale')
        click('continueSale', '#sales')
        loc('#slAll').click()
        preview('288,00')
        click('confirmSale')
        assert page.evaluate('JSON.parse(Sales.serialize()).events.map(e => e.lineBps || e.op)') == [
            [5000, 0], 'withdraw', [5000, 0], [10000, 5000], [10000, 10000]]
        assert loc('#sales [data-act=continueSale]').count() == 0
