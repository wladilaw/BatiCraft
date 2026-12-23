"""GL-006. Justifier un paiement fournisseur, vérifier son export et retirer la preuve."""
import csv
from datetime import datetime, timezone
from io import StringIO
import json


def check_ttc(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator
        page.goto(url)
        loc('#hubChart').wait_for()

        def click(action, scope='#sales'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def tab(key):
            loc(f'[data-act=cabTab][data-key="{key}"]').click()

        def review():
            loc('[data-act=cabReview][data-key=buy-FA-001]').first.click()

        def payments():
            with page.expect_download() as downloaded:
                click('cabCsv')
            text = downloaded.value.path().read_bytes().decode('utf-8-sig')
            data = csv.DictReader(StringIO(text), delimiter=';')
            return [r for r in data if r['Journal'] == 'BQ' and r['Pièce'] == 'PA-001']

        click('payables', '#side')
        click('cabBuy')
        row = loc('#cabPayments [data-cab-pay="PA-001"]')
        gross = row.locator('[name=gross]')
        date = row.locator('[name=pieceDate]')
        piece = row.locator('[name=piece]')
        assert '100,00' in ''.join(row.inner_text().split())
        assert not gross.input_value() and not piece.input_value()
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#cabPayments').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        loc('#cabTax').fill('65,52')
        assert '393,12' in ''.join(loc('#cabGross').inner_text().split())
        gross.fill('120,00')
        click('cabSaveReview', '#modal')
        assert 'trois champs' in loc('#cabDialogError').inner_text()
        piece.fill('REL-TEST-1')
        date.fill('2026-12-23')
        gross.fill('99,99')
        click('cabSaveReview', '#modal')
        assert 'HT' in loc('#cabDialogError').inner_text()
        gross.fill('120,00')
        click('cabSaveReview', '#modal')
        loc('#modal').wait_for(state='hidden')
        tab('entries')
        loc('#cabSearch').fill('PA-001')
        assert loc('#cabResults tbody tr').count() == 2
        lines = payments()
        assert len(lines) == 2
        assert {r['Compte proposé']: (r['Débit EUR'], r['Crédit EUR']) for r in lines} == {
            '401000': ('120,00', '0,00'), '512000': ('0,00', '120,00'),
        }
        assert all(r['Justificatif bancaire'] == 'REL-TEST-1' and
                   r['Date du justificatif bancaire'] == '2026-12-23' for r in lines)
        tab('aged')
        assert '227,60€' in ''.join(loc('.cabMetrics').inner_text().split())
        tab('pieces')
        review()
        assert gross.input_value() == '120,00' and piece.input_value() == 'REL-TEST-1'
        assert date.input_value() == '2026-12-23'
        row.locator('.cabPayClear').click()
        assert all(not field.input_value() for field in (piece, date, gross))
        row.locator('.cabPayClear').click()
        assert piece.input_value() == 'REL-TEST-1' and gross.input_value() == '120,00'
        piece.fill('REL-TEST-2')
        gross.fill('119,99')
        click('cabSaveReview', '#modal')
        loc('#modal').wait_for(state='hidden')
        tab('entries')
        corrected = payments()
        assert len(corrected) == 2
        assert all(r['Justificatif bancaire'] == 'REL-TEST-2' for r in corrected)
        assert any(r['Crédit EUR'] == '119,99' for r in corrected)
        tab('pieces')
        review()
        for field in (piece, date, gross):
            field.fill('')
        click('cabSaveReview', '#modal')
        loc('#modal').wait_for(state='hidden')
        tab('entries')
        assert not payments()
        assert 'PA-001' in loc('.cabIssues').text_content()
        with page.expect_download() as saved:
            click('backup', '#side')
        events = json.loads(saved.value.path().read_bytes())['purchases']
        history = [e for e in events if e['op'] == 'cabPayment' and e['source'] == 'PA-001']
        assert [e['gross'] for e in history] == ['12000', '11999', '']
        assert history[-1]['piece'] == history[-1]['pieceDate'] == ''
        assert [e['amount'] for e in events if e['ref'] == 'PA-001'] == ['10000']
