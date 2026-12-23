"""GL-003. États provisoires et passage du compte de produits au grand livre."""
import csv
from datetime import datetime, timezone
from io import StringIO


def check_statements(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator
        page.goto(url)
        loc('#hubChart').wait_for()
        loc('#side [data-act=general]').click()
        loc('#glTabs [data-gl=statements]').click()

        def value(selector):
            return ''.join(loc(selector).inner_text().split())

        assert 'Aucun à-nouveau' in loc('.stNote').inner_text()
        assert 'Aucune charge' in loc('.stNote').inner_text()
        assert '126500,00€' in value('#stResult')
        assert '139150,00€' in value('#stBalance .stCard:first-child .stTotal')
        assert '139150,00€' in value('#stBalance .stCard:last-child .stTotal')
        assert value('#stGap .stMoney') == '0,00€'
        loc('.stWarning summary').click()
        assert 'FA-001' in loc('.stWarning').inner_text()
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        with page.expect_download() as downloaded:
            loc('#stExport').click()
        text = downloaded.value.path().read_bytes().decode('utf-8-sig')
        rows = list(csv.DictReader(StringIO(text), delimiter=';'))
        assert {r['Du'] for r in rows} == {'2026-01-01'}
        assert {r['Au'] for r in rows} == {'2026-12-31'}
        balances = [r for r in rows if r['Rubrique'] in ('Total actif', 'Total passif')]
        assert len(balances) == 2 and all(r['Montant EUR'] == '139150,00' for r in balances)
        assert any(r['Compte'] == '704000' and r['Montant EUR'] == '126500,00' for r in rows)
        assert any(r['Rubrique'] == 'FA-001' for r in rows)
        loc('#stProfit [data-account="704000"]').click()
        loc('#stProfit').wait_for(state='hidden')
        assert '704000' in loc('#sales').inner_text()
