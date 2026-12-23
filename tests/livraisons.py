"""Commande, deux livraisons, facture, retour et avoir dans le dossier fictif."""
from datetime import datetime, timezone
from decimal import Decimal
import json
from xml.etree import ElementTree


def check_delivery(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator
        loc('#hubChart').wait_for()

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').click()

        def close():
            loc('#modal .dialogbar [data-act=close]').click()

        click('customers', '#side')
        click('contacts', '#sales')
        loc('[data-act=contactEdit][data-key="DV-2026-001"]').click()
        loc('#ctBilling').fill('Adresse du client fictif')
        click('contactSave')
        click('hubCurrent', '#side')
        first = loc('#rows .line').first
        first.locator('[data-field=q]').fill('5')
        first.locator('[data-field=price]').fill('10')
        click('transferQuote', '#quoteCommands')
        loc('#saleKind').select_option(value='deposit')
        loc('#depositAmount').fill('5')
        loc('#partyCode').fill('ESS-LIV')
        deposit = loc('#saleRef').input_value()
        click('confirmSale')
        click('sourceQuote', '#sales')
        click('delivery', '#quoteCommands')
        assert deposit in loc('#modal').inner_text()
        click('dlOrder')
        click('dlSave')
        click('dlShip')
        loc('.dlQty').first.fill('6')
        click('dlSave')
        assert 'maximale' in loc('#dlError').inner_text()
        loc('.dlQty').first.fill('3')
        click('dlSave')
        assert loc('#modal [data-act=dlInvoice]').count() == 0
        click('dlShip')
        assert loc('.dlQty').count() == 1
        assert loc('.dlQty').first.input_value() == '2'
        click('dlSave')
        click('dlInvoice')
        assert loc('#saleKind').input_value() == 'invoice'
        invoice = loc('#saleRef').input_value()
        click('confirmSale')
        click('einvoice', '#sales')
        with page.expect_download() as downloaded:
            click('eiExport')
        root = ElementTree.fromstring(downloaded.value.path().read_bytes())
        assert root.findtext('Piece/Numero') == invoice
        assert Decimal(root.findtext('Totaux/Acomptes')) == 5
        assert Decimal(root.findtext('Totaux/TTC')) - Decimal(root.findtext('Totaux/NetInitial')) == 5
        slips = root.find('Lignes/Ligne').findall('Livraison')
        assert [node.findtext('Quantite') for node in slips] == ['3', '2']
        assert len({node.findtext('Bon') for node in slips}) == 2
        close()

        click('delivery', '#sales')
        loc('#modal [data-act=dlReturn]').first.click()
        loc('.dlQty').first.fill('2')
        assert '22,00' in loc('#dlTotal').inner_text()
        click('dlSave')
        click('dlCredit')
        assert loc('#adjAmount').input_value() == '22,00'
        click('confirmAdj')
        credit = loc('#sales [data-act=applyCredit]').get_attribute('data-key')
        click('delivery', '#sales')
        assert invoice in loc('#modal').inner_text()
        assert credit in loc('#modal').inner_text()
        assert not loc('#modal [data-act=dlCredit]').count()
        close()
        with page.expect_download() as downloaded:
            click('backup', '#side')
        data = json.loads(downloaded.value.path().read_bytes())
        log = [e for e in data['purchases'] if e['op'] == 'delivery']
        assert [e['data']['kind'] for e in log] == ['order', 'ship', 'ship', 'return']
        issued = next(e for e in data['events'] if e['ref'] == credit)
        assert issued['source'] == invoice and issued['returnRef'] == log[-1]['ref']
        assert issued['amount'] == '2200'
        assert not page.evaluate('localStorage.length')
