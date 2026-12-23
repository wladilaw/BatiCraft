"""FAC-013. Complément en cours de travaux, accord, reprise et solde du marché."""
from datetime import datetime, timezone


def check_addenda(browser, url, errors, requests):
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
        loc('#f-title').fill('Clôture et portillon')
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
        loc('#progress').fill('50')
        preview('600,00')
        first = loc('#saleRef').input_value()
        click('confirmSale')
        original = page.evaluate('Sales.serialize()')
        click('continueSale', '#sales')
        loc('#slAdd').click()
        # Le 100 % prérempli ne doit pas solder le mur. En revanche, conserver
        # un avancement global saisi à la main lorsque le mode détaillé est repris.
        assert loc('#slRate0').input_value() == '50'
        loc('#adCancel').click()
        loc('#slMode').uncheck()
        loc('#progress').fill('75')
        loc('#slAdd').click()
        assert loc('#slRate0').input_value() == '75'
        loc('#adName').fill('Portillon <acier>')
        loc('#adQty').fill('2')
        loc('#adUnit').select_option('u')
        loc('#adPrice').fill('250')
        loc('#adTax').select_option('10')
        loc('#adRate').fill('20')
        loc('#adProof').fill('COURRIEL-INTERNE')
        page.evaluate("""() => {
            window.print = () => {
                window.dispatchEvent(new Event('beforeprint'));
                window.dispatchEvent(new Event('afterprint'));
            };
        }""")
        page.evaluate("window.print()")
        assert 'AVT-01' in loc('#paper .adPaper').text_content()
        loc('#adPrint').click()
        draft = loc('#paper .adPaper').text_content()
        assert 'COURRIEL-INTERNE' not in draft and 'Portillon <acier>' in draft
        assert '550,00€' in ''.join(draft.split())
        loc('#adInsert').click()
        assert loc('#adError').inner_text()
        click('confirmSale')
        assert page.evaluate('Sales.serialize()') == original
        loc('#adApproved').fill('2026-12-23')
        loc('#adInsert').click()
        assert loc('#slMode').is_checked() and loc('#slMode').is_disabled()
        preview('410,00')
        loc('#slRate0').fill('50')
        assert loc('#slRate0').input_value() == '50' and loc('#slRate1').input_value() == '20'
        assert loc('#progress').input_value() == '40'
        assert '1750,00€' in compact('.adRecap')
        preview('110,00')
        loc('#adEdit0').click()
        loc('#adRate').fill('25')
        loc('#adInsert').click()
        preview('137,50')
        loc('#slRate1').fill('20')
        loc('#slAdd').click()
        loc('#adRef').fill('AVT-01')
        loc('#adInsert').click()
        assert loc('#adError').inner_text()
        loc('#adCancel').click()
        preview('110,00')
        second = loc('#saleRef').input_value()
        click('confirmSale')
        click('invoicePreview', '#sales')
        printed = loc('#modal .billpaper').inner_text()
        assert 'AVT-01' in printed and 'Portillon <acier>' in printed and 'COURRIEL-INTERNE' not in printed
        click('close', '#modal .dialogbar')
        click('fixInvoice', '#sales')
        loc('[name=fixMode][value=early]').check()
        loc('#f-fixReason').fill('Contrôle du poste complémentaire')
        click('fixConfirm')
        assert loc('#slRate1').input_value() == '20'
        loc('#adRemove0').click()
        assert loc('#slRate1').count() == 0 and not loc('#slMode').is_disabled()
        loc('#slAdd').click()
        loc('#adName').fill('Portillon <acier>')
        loc('#adQty').fill('2')
        loc('#adUnit').select_option('u')
        loc('#adPrice').fill('250')
        loc('#adTax').select_option('10')
        loc('#adRate').fill('20')
        loc('#adProof').fill('COURRIEL-INTERNE')
        loc('#adApproved').fill('2026-12-23')
        loc('#adInsert').click()
        preview('110,00')
        second = loc('#saleRef').input_value()
        click('confirmSale')
        assert page.evaluate("""() => {
            const data = JSON.parse(Sales.serialize());
            if (data.format !== 'BatiCraft/Dossier-11') return false;
            data.format = 'BatiCraft/Dossier-10';
            try { Sales.init(data); } catch (e) { return e.message.includes('Dossier-11'); }
            return false;
        }""")
        page.reload()
        loc('#hubChart').wait_for()
        page.evaluate('ref => Sales.detail(ref)', first)
        click('invoicePreview', '#sales')
        assert 'AVT-01' not in loc('#modal .billpaper').inner_text()
        click('close', '#modal .dialogbar')
        page.evaluate('ref => Sales.detail(ref)', second)
        click('continueSale', '#sales')
        assert loc('#adRemove0').count() == 0 and loc('#slRate1').input_value() == '20'
        loc('#slAll').click()
        preview('1040,00')
        loc('#mvApply').check()
        loc('#mvReason').fill('Partie non posée')
        loc('#mvAmount').fill('50')
        loc('#mvRate').select_option('10')
        preview('985,00')
        click('confirmSale')
        click('marketStatement', '#sales')
        paper = loc('#modal .msPaper').inner_text()
        assert 'Portillon <acier>' in paper and 'COURRIEL-INTERNE' not in paper
        assert '1695,00€' in compact('#modal .msCards')
        page.evaluate("window.print()")
        assert 'AVT-01' in loc('#paper .msPaper').text_content()
        assert loc('#paper .billpaper').count() == 0
        assert page.evaluate('JSON.parse(Sales.serialize()).docs[0].groups[0].rows.length') == 1
