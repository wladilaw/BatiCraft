"""FIN-003. Comparer les pièces et le grand livre, consulter et exporter les réserves."""
import csv
from datetime import datetime, timezone
from decimal import Decimal
from io import StringIO


def check_vat_control(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def open_vat():
            loc('#side [data-act=closing]').click()
            loc('#clTabs [data-cl=vat]').click()
            loc('#vcLines').wait_for()

        page.goto(url)
        loc('#hubChart').wait_for()
        open_vat()
        assert compact('#vcBilled') == '12650,00€'
        assert compact('#vcCollected') == '10418,15€'
        assert compact('#vcPurchases') == 'Àrelever'
        assert loc('#vcLines tbody tr').count() == 21
        loc('#vcIssues summary').click()
        assert 'FA-001' in loc('#vcIssues').inner_text()
        assert 'TVA manquante' in loc('#vcIssues').inner_text()
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        loc('#vcFilter').select_option(value='payment')
        assert loc('#vcLines tbody tr').count() == 10
        loc('#vcSearch').fill('EX-R104')
        assert loc('#vcLines tbody tr').count() == 1
        assert 'EX-F104' in loc('#vcLines').inner_text()
        with page.expect_download() as downloaded:
            loc('#vcExport').click()
        assert downloaded.value.suggested_filename == 'Controle-TVA-2026-01-01_2026-12-31.csv'
        rows = list(csv.DictReader(StringIO(downloaded.value.path().read_bytes().decode('utf-8-sig')), delimiter=';'))
        assert {r['Au'] for r in rows} == {'2026-12-31'}
        assert sum(Decimal(r['TVA EUR'].replace(',', '.')) for r in rows
                   if r['Type'] == 'Encaissement') == Decimal('10418.15')
        assert any(r['Type'] == 'Achat' and not r['TVA EUR'] and r['Pièce'] == 'FA-001' for r in rows)
        assert any(r['Type'] == 'À vérifier' and r['Pièce'] == 'FA-001' for r in rows)
        loc('#clVatMonth').select_option(value='2026-12')
        loc('#vcBilled').filter(has_text='415,00').wait_for()
        assert compact('#vcBilled') == '2415,00€'
        assert loc('#vcLines tbody tr').count() == 5
        assert not page.evaluate('localStorage.length')
        loc('.vcWrap [data-vc-account="445710"]').click()
        assert '445710' in loc('#glAccountName').inner_text()
        assert '01/12/2026' in loc('#glPeriod').inner_text()
        open_vat()
        loc('#vcFilter').select_option(value='buy')
        loc('#vcLines [data-act=cabBuy]').click()
        loc('#cabTax').fill('65,52')
        loc('#modal [data-act=cabSaveReview]').click()
        loc('#modal').wait_for(state='hidden')
        open_vat()
        assert compact('#vcPurchases') == '65,52€'
        assert loc('.vcWrap [data-vc-account="445660"]').count() == 1
        assert 'TVA manquante' not in loc('#vcIssues').inner_text()
