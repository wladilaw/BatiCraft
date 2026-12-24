"""REG-001, REG-004, FAC-001. Sélection, édition et ventilation de règlements hors ligne."""
from datetime import datetime, timezone
import csv
import json


def check_invoice_batch(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1040}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        ctx.on("request", lambda r: requests.append(r.url) if r.url.startswith("http") else None)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def run(action, area='#sales'):
            loc(f'{area} [data-act="{action}"]').click()

        def pick(ref):
            return loc(f'.ibCheck[value="{ref}"]')

        page.goto(url)
        loc('#hubChart').wait_for()
        run('invoices', '#side')
        assert loc('#ibPay').is_disabled()
        loc('#ibFrom').fill('2026-12-23')
        loc('#ibUntil').fill('2026-12-23')
        assert loc('.ibCheck').count() == 2
        loc('#ibAll').check()
        assert loc('.ibCheck:checked').count() == 2
        assert loc('#ibPay').is_disabled()
        loc('#ibSort').select_option(value='client')
        assert loc('.ibCheck:checked').count() == 2
        with page.expect_download() as downloaded:
            loc('#ibCsv').click()
        with downloaded.value.path().open(encoding='utf-8-sig', newline='') as f:
            rows = list(csv.DictReader(f, delimiter=';'))
        assert [r['Pièce'] for r in rows] == ['EX-F109', 'EX-F101']
        loc('#ibPreview').click()
        assert loc('#ibSheets .billpaper').count() == 2
        assert '2 clients' in loc('#modal .notice').first.inner_text()
        assert 'Déboursé' not in loc('#ibSheets').inner_text()
        if browser.browser_type.name == 'chromium':
            pdf = page.pdf(prefer_css_page_size=True)
            assert pdf.startswith(b'%PDF')
            assert loc('#paper .billpaper').count() == 2
        loc('#modal .dialogbar [data-act=close]').click()
        loc('#ibUntil').fill('2026-12-22')
        assert loc('.ibCheck').count() == 0
        assert loc('#ibPreview').is_disabled()
        loc('#ibReset').click()
        loc('#saleState').select_option(value='late')
        assert pick('EX-F102').count() == 1
        assert pick('EX-F101').count() == 0
        pick('EX-F102').check()
        assert loc('#ibAll').evaluate('el => el.indeterminate')
        loc('#ibClear').click()
        assert not loc('.ibCheck:checked').count()
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1040})
            assert loc('.ibTools').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width

        # Trois factures du même tiers. L'encaissement exclut la première, même si elle est la plus ancienne.
        page.reload()
        loc('#hubChart').wait_for()
        run('hubStart', '#tourNotice')
        run('hubExample', '#modal')
        refs = []
        for i in range(3):
            if i:
                run('sourceQuote')
                run('copyQuote', '#side')
            loc('#transferButton').click()
            refs.append(loc('#saleRef').input_value())
            run('confirmSale', '#modal')
        run('invoices', '#side')
        for ref in refs[1:]:
            pick(ref).check()
        loc('#ibPay').click()
        assert loc('#payRows .allocation').count() == 2
        assert loc('#payAmount').input_value() == '11238,04'
        loc('#payAmount').fill('6000')
        run('confirmPay', '#modal')
        with page.expect_download() as downloaded:
            run('backup', '#side')
        payment = json.loads(downloaded.value.path().read_bytes())['events'][-1]
        assert payment['op'] == 'payment' and payment['amount'] == '600000'
        assert {p['id'] for p in payment['parts']} == {ref + '#1' for ref in refs[1:]}
        assert sorted(int(p['amount']) for p in payment['parts']) == [38098, 561902]
