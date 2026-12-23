"""DEV-011 / REG-004. Le suivi client reste à part des pièces de vente."""
from datetime import datetime, timezone
import json


def check_follow_up(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1050}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        ctx.on("request", lambda r: requests.append(r.url) if r.url.startswith("http") else None)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def run(action, area='#modal'):
            loc(f'{area} [data-act="{action}"]').click()

        def close():
            run('close', '#modal .dialogbar')

        page.goto(url)
        loc('#hubChart').wait_for()
        loc('[data-act=hubStart]').click()
        run('hubExample')
        run('followQuote', '#quoteCommands')
        loc('#fuAction').select_option(value='sent')
        loc('#fuNext').fill('2026-12-23')
        loc('#fuNote').fill('Interne <coût> à vérifier')
        run('fuSave')
        assert loc('#fuHistory article').count() == 1
        assert 'Interne' not in loc('#fuText').input_value()
        assert 'Relance' in loc('#fuTemplate option:checked').inner_text()
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1050})
            assert loc('.fuWrap').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        close()
        run('documents', '#side')
        loc('#qState').select_option(value='ready')
        assert loc('#results tbody tr').count() == 1
        assert 'Envoyé' in loc('#results').inner_text()
        with page.expect_download() as exported:
            loc('#qCSV').click()
        csv = exported.value.path().read_text(encoding='utf-8-sig')
        assert '5619,02' in csv and 'Interne' not in csv
        close()
        page.reload()
        loc('#hubChart').wait_for()
        run('followLedger', '#side')
        run('followQuote', '#fuList')
        run('fuSource')
        loc('#transferButton').click()
        run('confirmSale')
        run('followInvoice', '#sales')
        loc('#fuAction').select_option(value='promise')
        run('fuSave')
        assert 'date de paiement' in loc('#fuError').inner_text()
        loc('#fuQuick [data-key="7"]').click()
        assert loc('#fuNext').input_value() == '2026-12-30'
        run('fuSave')
        assert loc('#fuHistory article').count() == 1
        close()
        run('followLedger', '#side')
        assert not loc('#fuList tbody tr').count()
        loc('#fuScope').select_option(value='later')
        assert loc('#fuList tbody tr').count() == 1
        with page.expect_download() as downloaded:
            run('backup', '#side')
        saved = json.loads(downloaded.value.path().read_bytes())
        assert len(saved['events']) == 1
        assert [x['op'] for x in saved['purchases']] == ['clientTouch', 'clientTouch']
        assert saved['format'] == 'BatiCraft/Dossier-9'
