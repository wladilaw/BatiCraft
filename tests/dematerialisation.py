"""Comparaison hors ligne entre la facture visible et le XML interne BatiCraft."""
from datetime import datetime, timezone
from decimal import Decimal
import json
from xml.etree import ElementTree


def check_einvoice(browser, url, errors, requests):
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

        def invoice():
            click('invoices', '#side')
            loc('#sales [data-act=invoiceRow][data-key="EX-F101"]').click()

        def xml():
            with page.expect_download() as downloaded:
                click('eiExport')
            return downloaded.value.path().read_bytes()

        def number(text):
            return Decimal(''.join(text.split()).replace(',', '.').strip('€%'))

        invoice()
        click('invoicePreview', '#sales')
        paper = loc('#modal .billpaper')
        totals = paper.locator('.bp-amounts').last.locator('dd').all_text_contents()
        line = paper.locator('.bp-lines tbody tr:not(.sub)').first.locator('td').all_text_contents()
        loc('#modal .dialogbar [data-act=close]').click()

        click('einvoice', '#sales')
        original = loc('#eiBilling').inner_text()
        assert original and original != '—'
        loc('#eiMode').select_option(value='public')
        click('eiFile')
        assert 'engagement' in loc('#eiError').inner_text()
        loc('#eiCommitment').fill('EX-ENG-1 & 2')
        payload = xml()
        root = ElementTree.fromstring(payload)
        assert root.tag == 'BatiCraftSimulation'
        assert root.findtext('Piece/Numero') == 'EX-F101'
        assert root.findtext('Destination/Engagement') == 'EX-ENG-1 & 2'
        assert root.findtext('Destination/Facturation') == original
        for tag, shown in zip(['HT', 'TVA', 'TTC'], totals[:3], strict=True):
            assert Decimal(root.findtext('Totaux/' + tag)) == number(shown)
        first = root.find('Lignes/Ligne')
        qty, unit = line[1].split()
        assert Decimal(first.findtext('QuantiteMarche')) == number(qty)
        assert first.findtext('Unite') == unit
        for key, shown in zip(['PrixUnitaireHT', 'RemisePourcent', 'TauxTVA', 'HT'], line[2:], strict=True):
            assert Decimal(first.findtext(key)) == number(shown)

        click('eiFile')
        assert not loc('#modal [data-act=eiFile]').count()
        assert loc('#eiHistory li').count() == 1
        click('eiReject')
        assert 'motif' in loc('#eiError').inner_text()
        loc('#eiReason').fill('Référence de service à vérifier')
        click('eiReject')
        assert loc('#eiHistory li').count() == 2
        assert 'Référence de service' in loc('#eiHistory li').last.inner_text()
        assert not loc('#modal [data-act=eiReject], #modal [data-act=eiFile]').count()
        loc('#modal .dialogbar [data-act=close]').click()

        click('customers', '#side')
        click('contacts', '#sales')
        loc('#sales [data-act=contactEdit][data-key="EX-D101"]').click()
        loc('#ctBilling').fill('Adresse du prochain dossier fictif')
        click('contactSave')
        invoice()
        click('einvoice', '#sales')
        assert loc('#eiBilling').inner_text() == original
        assert xml() == payload
        loc('#modal .dialogbar [data-act=close]').click()
        with page.expect_download() as downloaded:
            click('backup', '#side')
        data = json.loads(downloaded.value.path().read_bytes())
        log = [e for e in data['purchases'] if e['op'] == 'filing' and e['invoice'] == 'EX-F101']
        assert [e['state'] for e in log] == ['filed', 'rejected']
        assert all(e['billing'] == original for e in log)
        assert not page.evaluate('localStorage.length')
