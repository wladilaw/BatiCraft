"""États mensuels simulés et rapprochement de deux clients dans la démo locale."""

from datetime import datetime, timezone


def check_reports(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 3, 5, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator

        def click(action, scope='#sales'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def fit():
            for width in (960, 390, 320, 1440):
                page.set_viewport_size({'width': width, 'height': 1024})
                assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width

        loc('#hubChart').wait_for()
        click('analysis', '#side')
        click('reports')
        assert loc('#rpMonth').input_value() == '2026-03'
        assert 'EX-F101' in loc('#rpMonthly').inner_text()
        assert 'EX-R101' in loc('#rpMonthly').inner_text()
        loc('#rpMonth').fill('2026-02')
        loc('#rpMonth').dispatch_event('change')
        assert 'EX-F101' not in loc('#rpMonthly').inner_text()
        assert 'EX-F102' in loc('#rpMonthly').inner_text()
        fit()
        click('rpSites')
        loc('#rpSite').select_option(value='EX-D101')
        loc('#rpQuote').select_option(value='DV-2026-001')
        totals = loc('#rpTotals dd')
        before = totals.all_text_contents()
        assert len(before) == 4
        click('rpLink')
        assert loc('#rpClients .hubCard').count() == 2
        assert 'Camille Martin' in loc('#rpClients').inner_text()
        assert 'Sarah Morel' in loc('#rpClients').inner_text()
        after = totals.all_text_contents()
        assert before[:2] != after[:2]
        assert before[2:] == after[2:]
        fit()
        click('siteOpen')
        click('reports', '#siteDetail')
        assert loc('#rpSite').input_value() == 'EX-D101'
        assert loc('#rpClients .hubCard').count() == 2
        click('rpUnlink')
        assert totals.all_text_contents() == before
        assert loc('#rpClients .hubCard').count() == 1
        assert not page.evaluate('localStorage.length')
