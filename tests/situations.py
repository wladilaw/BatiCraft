"""Étude HT sur devis, sans création de facture ni de règlement."""

from datetime import datetime, timezone
import json


def check_progress(browser, url, errors, requests):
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

        def globally(value):
            loc('#prGlobal').fill(value)
            click('prSpread', '.prWrap .hubCardHead')

        def archive():
            with page.expect_download() as downloaded:
                click('backup', '#side')
            return json.loads(downloaded.value.path().read_bytes())

        click('hubStart', '#tourNotice')
        click('hubExample', '#modal')
        initial = archive()
        click('progressStudy', '#quoteCommands')
        loc('#prGroup1').fill('60')
        click('prSpread', '.prGroup')
        rates = loc('#prLines .prRate')
        assert rates.count() == 5
        assert rates.nth(1).input_value() == '60,00'
        assert rates.nth(2).input_value() == '0,00'
        globally('40')
        click('prSave')
        assert loc('.prHistory').count() == 1
        globally('35')
        click('prSave')
        assert loc('.prHistory').count() == 2
        click('prCarry')
        click('prConfirm', '#modal')
        assert loc('.prHistory').count() == 3
        assert rates.last.input_value() == '35,00'
        globally('30')
        assert loc('[data-act=prCarry]').is_disabled()
        globally('35')
        click('prExtra')
        loc('.prExtraName').fill('Complément')
        loc('.prExtraNet').fill('500')
        loc('.prExtra .prRate').fill('20')
        assert loc('.prExtra .prDelta').inner_text() == '100,00 €'
        loc('#prProrata').fill('2')
        loc('#prDirect').fill('50')
        assert loc('[data-act=prSave]').is_disabled()
        loc('#prRecipient').fill('Entreprise fictive')
        click('prSave')
        assert loc('.prHistory').count() == 4
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        result = archive()
        assert initial['docs'] == result['docs']
        assert initial['events'] == result['events'] == []
        assert len([e for e in result['purchases'] if e['op'] == 'progressStudy']) == 4
        page.reload()
        loc('#hubChart').wait_for()
        click('hubCurrent', '#side')
        click('progressStudy', '#quoteCommands')
        assert loc('#prRecipient').input_value() == 'Entreprise fictive'
        assert loc('.prExtraName').input_value() == 'Complément'
        click('prView')
        assert 'Complément' in loc('.prRead').inner_text()
