"""SAV sur un dossier local fictif, du contrat au brouillon de dépannage."""

from datetime import datetime, timezone
import json


def check_service(browser, url, errors, requests):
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

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def archive():
            with page.expect_download() as downloaded:
                click('backup', '#side')
            return json.loads(downloaded.value.path().read_bytes())

        click('hubStart', '#tourNotice')
        click('hubExample', '#modal')
        initial = archive()['docs'][0]
        click('service', '#side')
        click('savNew')
        loc('#savTitle').fill('Entretien de la chaudière')
        loc('#savStart').fill('2026-01-01')
        loc('#savWarranty').fill('2026-02-28')
        loc('#savFee').fill('600')
        loc('#savAgent').fill('Lucie')
        assert '01/10/2026' in loc('#savSchedule').inner_text()
        click('savContractSave', '#modal')
        assert loc('#sales [data-act=savReport]').count() == 4
        click('savNotice')
        with page.expect_download() as notice:
            click('savDownload', '#modal')
        text = notice.value.path().read_text()
        assert '01/04/2026' in text and 'Reims' in text and initial['client'] in text
        click('close', '#modal')
        click('savCall')
        loc('#savReason').fill('Fuite')
        loc('#savWhen').fill('2026-03-05')
        assert 'hors forfait' in loc('#savRegime').inner_text()
        click('savCallSave', '#modal')
        loc('.savRow').filter(has_text='Fuite').locator('[data-act=savReport]').click()
        loc('#savNote').fill('Remplacement du joint')
        loc('#savMark').select_option(value='ESSAI-A')
        for field, value in [
            ('Hours', '2'), ('Cost', '40'), ('Rate', '65'), ('Part', 'Joint'),
            ('Qty', '1'), ('PartCost', '30'), ('PartPrice', '42'),
        ]:
            loc('#sav' + field).fill(value)
        assert '110,00€' in compact('#savAmounts') and '172,00€' in compact('#savAmounts')
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#modal').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        click('savReportSave', '#modal')
        click('savAgain', '#modal')
        assert 'Une seule copie' in loc('#savReceipt').inner_text()
        click('savQuote', '#modal')
        click('savQuoteSave', '#modal')
        assert loc('#rows .line').count() == 2
        assert loc('#rows .line [data-field=q]').first.input_value() == '2'
        assert loc('#rows .line [data-field=price]').last.input_value() == '42,00'
        draft = loc('#ref').inner_text()
        assert draft != initial['ref']
        snapshot = archive()
        assert len(snapshot['docs']) == 2 and initial in snapshot['docs']
        reports = [e['data'] for e in snapshot['purchases']
                   if e['op'] == 'service' and e['data']['kind'] == 'report']
        assert len(reports) == 1 and reports[0]['mark'] == 'ESSAI-A'

        page.reload()
        loc('#hubChart').wait_for()
        click('service', '#side')
        click('savOpen')
        click('savRead')
        assert draft in loc('#modal').inner_text() and 'ESSAI-A' in loc('#modal').inner_text()
        click('close', '#modal')
        click('savRenew')
        loc('#savRevision').fill('5')
        click('savRevise', '#modal')
        assert loc('#savFee').input_value() == '630,00'
        click('savContractSave', '#modal')
        assert '630,00€' in compact('.savFigures')
        assert '600,00€' in compact('#sales')
        assert '01/01/2027' in loc('#sales').inner_text()
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
