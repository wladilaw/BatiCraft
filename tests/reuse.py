"""DEV-008. Reprendre un lot et une option du dossier, sans reprendre le client."""
from datetime import datetime, timezone


def check_reuse(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def docs():
            return page.evaluate('JSON.parse(localStorage.getItem("baticraft.dossier.2")).docs')

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        page.goto(url)
        loc('#hubChart').wait_for()
        loc('[data-act=hubStart]').click()
        loc('[data-act=hubExample]').click()
        original = docs()[0]
        loc('#side [data-act=new]').click()
        loc('#f-title').fill('Nouveau logement')
        loc('#f-client').fill('Autre client')
        loc('#modal [data-act=submit]').click()
        before = docs()
        loc('#lines [data-act=reuseLines]').click()
        assert loc('#modal [data-act=reuseApply]').is_disabled()
        loc('#reuseLot0').check()
        loc('#reuseFind').fill('plinthes')
        assert loc('#reuseRows [data-post]').count() == 1
        loc('#reuseAll').check()
        assert '545,00€' in compact('#reuseSummary')
        assert '341,00€' in compact('#reuseSummary')
        assert '599,50€' in compact('#reuseSummary')
        assert '2 hors filtre' in loc('#reuseSummary').inner_text()
        assert docs() == before
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#reusePanel').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        loc('#modal [data-act=reuseApply]').click()
        assert compact('#summary .grand b') == '599,50€'
        current, previous = docs()
        assert previous == original
        assert current['client'] == 'Autre client' and not current['notes']
        assert current['groups'][-2] == original['groups'][0]
        assert current['groups'][-1]['rows'] == [original['groups'][-1]['rows'][-1]]
        page.keyboard.press('Control+z')
        assert docs() == before
        page.keyboard.press('Control+Shift+z')
        assert docs()[0] == current
        page.reload()
        loc('#hubChart').wait_for()
        assert docs() == [current, original]
