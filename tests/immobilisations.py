"""FIN-001 / FIN-002. Fiche, plan, OD, sauvegarde et sortie d'un engin fictif."""
import csv
from datetime import datetime, timezone
from io import StringIO
import json


def check_assets(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def register():
            loc('#hubChart').wait_for()
            loc('#side [data-act=closing]').click()
            loc('#clTabs [data-cl=assets]').click()
            loc('#imAdd').wait_for()

        def value(selector):
            return ''.join(loc(selector).inner_text().split())

        def close():
            loc('#modal [data-act=close]').first.click()

        def fit(selector='#sales'):
            for width in (960, 390, 320, 1440):
                page.set_viewport_size({'width': width, 'height': 1024})
                assert loc(selector).evaluate('el => el.scrollWidth <= el.clientWidth + 1'), (selector, width)

        def download(selector):
            with page.expect_download() as downloaded:
                loc(selector).click()
            return downloaded.value.path().read_bytes()

        def rows(selector):
            text = download(selector).decode('utf-8-sig')
            return list(csv.DictReader(StringIO(text), delimiter=';'))

        page.goto(url)
        register()
        assert loc('#imCsv').is_disabled()
        loc('#imAdd').click()
        loc('#imInventory').fill('M-120')
        loc('#imLabel').fill('Mini-pelle <M12>')
        loc('#imPiece').fill('F-125')
        loc('#imDate').fill('2026-02-02')
        loc('#imService').fill('2026-07-01')
        loc('#imCost').fill('12000')
        loc('#imResidual').fill('12000,00')
        loc('#imMonths').fill('60')
        loc('#imSave').click()
        assert 'résiduelle' in loc('#imFormError').inner_text()
        loc('#imResidual').fill('1200')
        assert '1080,00€' in value('#imHint')
        fit('#imForm')
        loc('#imSave').click()
        asset = loc('#imTable [data-im-ref="IM-001"]')
        asset.wait_for()
        assert 'Mini-pelle <M12>' in asset.inner_text()
        assert not loc('#imTable m12').count()
        assert '10920,00€' in value('.imMetrics')
        fit()
        loc('#imSearch').fill('m-120')
        loc('[data-im-mode=pending]').click()
        asset.click()
        fit('#imForm')
        assert loc('#imSchedule tbody tr').count() == 6
        plan = rows('#imPlanCsv')
        assert plan[0]['Dotation EUR'] == '1080,00'
        assert plan[-1]['VNC EUR'] == '1200,00'
        loc('#imPrepare').click()
        assert '681120' in loc('#imForm').inner_text() and '281540' in loc('#imForm').inner_text()
        loc('#imSave').click()
        assert loc('#imConsent').is_visible()
        loc('#imConsent').check()
        loc('#imSave').click()
        asset.wait_for()
        data = rows('#imCsv')
        assert data[0]['OD nettes EUR'] == '1080,00'
        assert data[0]['À préparer EUR'] == '0,00'
        asset.click()
        assert not loc('#imPrepare').count()
        assert 'OD-001' in loc('#imHistory').inner_text()
        loc('#imRetire').click()
        loc('#imReason').fill('Rotation du parc')
        loc('#imRetireDate').fill('2026-11-01')
        loc('#imSave').click()
        assert 'Contrepassez' in loc('#imFormError').inner_text()
        close()
        raw = download('#side [data-act=backup]')
        assert [x['op'] for x in json.loads(raw)['purchases'][-2:]] == ['assetNew', 'glEntry']
        assert not page.evaluate('localStorage.length')

        page.reload()
        loc('#hubChart').wait_for()
        loc('#loadfile').set_input_files({'name': 'parc.json', 'mimeType': 'application/json', 'buffer': raw})
        loc('#modal [data-act=hubRestore]').click()
        loc('#tourNotice').wait_for(state='hidden')
        page.reload()
        register()
        asset.click()
        loc('#imLedger').click()
        assert '281540' in value('#glAccountName')
        loc('#glRows [data-line]').first.click()
        loc('#glCorrect').click()
        loc('#glReason').fill('Sortie anticipée')
        loc('#glSave').click()
        loc('#side [data-act=closing]').click()
        loc('#clTabs [data-cl=assets]').click()
        asset.click()
        assert 'Contrepassée' in loc('#imHistory').inner_text()
        loc('#imRetire').click()
        loc('#imRetireDate').fill('2026-10-01')
        loc('#imReason').fill('Rotation du parc')
        loc('#imSave').click()
        asset.wait_for()
        data = rows('#imCsv')
        assert data[0]['Motif'] == 'Rotation du parc'
        assert data[0]['En parc à la fin'] == 'Non'
        assert data[0]['Dotation prévue EUR'] == '540,00'
        assert data[0]['OD nettes EUR'] == '0,00'
        assert data[0]['À préparer EUR'] == '540,00'
        assert json.loads(download('#side [data-act=backup]'))['purchases'][-1]['op'] == 'assetRetire'
