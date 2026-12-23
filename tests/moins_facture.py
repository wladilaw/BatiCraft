"""MV-002. Transférer un devis avec avance et déduire une prestation sur la seule facture."""
from datetime import datetime, timezone
import json


def check_invoice_deduction(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def backup():
            with page.expect_download() as downloaded:
                loc('#side [data-act=backup]').click()
            return json.loads(downloaded.value.path().read_bytes())

        page.goto(url)
        loc('#hubChart').wait_for()
        loc('[data-act=hubStart]').click()
        loc('[data-act=hubExample]').click()
        loc('#summary .grand').wait_for()
        original = backup()['docs'][0]
        loc('#transferButton').click()
        loc('#saleKind').select_option(value='deposit')
        assert not loc('#mvApply').is_visible()
        loc('#depositAmount').fill('300')
        loc('#modal [data-act=confirmSale]').click()
        loc('#sales [data-act=continueSale]').click()
        ref = loc('#saleRef').input_value()
        loc('#mvApply').check()
        loc('#mvReason').fill('Enduit <annulé>')
        assert loc('#mvRate').input_value() == '10'
        loc('#mvAmount').fill('5100')
        assert 'acomptes' in loc('#salesError').inner_text().lower()
        assert loc('#saleReview .billReview').count() == 0
        loc('#mvAmount').fill('100')
        assert '5209,02€' in compact('#saleReview .grand')
        loc('#mvApply').uncheck()
        assert '5319,02€' in compact('#saleReview .grand')
        loc('#mvApply').check()
        assert '5209,02€' in compact('#saleReview .grand')
        loc('#modal [data-act=confirmSale]').click()
        assert compact('#invoiceBalance') == '5209,02€'
        assert 'Enduit <annulé>' in loc('#sales .mvMinus').inner_text()
        loc('#sales [data-act=invoicePreview]').click()
        assert '−100,00€' in compact('#modal .lh-deduction')
        assert 'Enduit <annulé>' in loc('#modal .lh-deduction').inner_text()
        loc('#modal [data-act=close]').first.click()
        archive = backup()
        assert archive['docs'][0] == original
        assert archive['format'] == 'BatiCraft/Dossier-9'
        assert [x['op'] for x in archive['events']] == ['deposit', 'invoice']
        assert archive['events'][-1]['deduction'] == {
            'amount': '10000', 'rate': '10', 'reason': 'Enduit <annulé>'}
        page.reload()
        loc('#hubChart').wait_for()
        loc('#side [data-act=invoices]').click()
        loc(f'#sales [data-act=invoiceRow][data-key="{ref}"]').click()
        assert compact('#invoiceBalance') == '5209,02€'
        loc('#sales [data-act=sourceQuote]').click()
        assert '5619,02' in compact('#summary .grand')
