"""REG-010. Relevé, relance et historiques par facture, hors connexion."""
from datetime import datetime, timezone
import json


def check_collection(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1040}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        ctx.on("request", lambda r: requests.append(r.url) if r.url.startswith("http") else None)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def run(action, area='#sales'):
            loc(f'{area} [data-act="{action}"]').click()

        page.goto(url)
        loc('#hubChart').wait_for()
        run('hubStart', '#tourNotice')
        run('hubExample', '#modal')
        refs = []
        for i in range(2):
            if i:
                run('sourceQuote')
                run('copyQuote', '#side')
            loc('#transferButton').click()
            refs.append(loc('#saleRef').input_value())
            run('confirmSale', '#modal')
        page.clock.set_fixed_time(datetime(2026, 12, 24, 12, tzinfo=timezone.utc))
        run('followLedger', '#side')
        run('collectInvoices')
        assert loc('.collectPick:checked').count() == 2
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1040})
            assert loc('.collectWrap').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        loc('#collectMin').fill('9000,00')
        assert loc('#collectText').input_value() == ''
        loc('#collectMin').fill('')
        loc('.collectPick').first.uncheck()
        assert refs[0] not in loc('#collectText').input_value()
        assert refs[1] in loc('#collectText').input_value()
        page.evaluate("window.print = () => window.dispatchEvent(new Event('beforeprint'))")
        run('collectPrint', '#modal')
        assert loc('#paper .collectionPaper tbody tr').count() == 1
        assert refs[1] in loc('#paper').text_content()
        page.evaluate("window.dispatchEvent(new Event('afterprint'))")
        run('collectAll', '#modal')
        run('collectSave', '#modal')
        assert 'Confirmez' in loc('#collectError').inner_text()
        loc('#collectDone').check()
        loc('#collectLevel').select_option(value='2')
        assert not loc('#collectDone').is_checked()
        assert 'Relance ferme' in loc('#collectText').input_value()
        loc('#collectDone').check()
        run('collectSave', '#modal')
        assert loc('#modal').is_hidden()
        page.reload()
        loc('#hubChart').wait_for()
        run('followLedger', '#side')
        assert loc('#fuList tbody tr').count() == 0
        loc('#fuScope').select_option(value='later')
        assert loc('#fuList tbody tr').count() == 2
        with page.expect_download() as downloaded:
            run('backup', '#side')
        saved = json.loads(downloaded.value.path().read_bytes())
        assert len(saved['events']) == 2
        touches = saved['purchases']
        assert len(touches) == 2 and {t['data']['source'] for t in touches} == set(refs)
        assert all(t['op'] == 'clientTouch' and t['data']['next'] == '2026-12-31' for t in touches)
