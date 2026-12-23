"""GL-001 / GL-005. Comptes, dossiers et corrections hors ligne sur pièces fictives."""
from datetime import datetime, timezone
from pathlib import Path
from zipfile import ZipFile
import json


def check_general(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def value(selector):
            return ''.join(loc(selector).inner_text().split())

        def ledger():
            loc('#hubChart').wait_for()
            loc('#side [data-act=general]').click()
            loc('#glAccounts').wait_for()

        def fit():
            for width in (960, 390, 320, 1440):
                page.set_viewport_size({'width': width, 'height': 1024})
                assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
                if loc('#glAccounts').count():
                    assert loc('#glFind').evaluate(
                        "el => el.getBoundingClientRect().bottom <= document.getElementById('glAccounts').getBoundingClientRect().top"
                    ), width

        page.goto(url)
        ledger()
        assert '411000' in value('#glAccountName')
        assert '24550,35€D' == value('#glBalance'), value('#glBalance')
        assert loc('#glRows [data-line]').count() == 20
        fit()
        page.screenshot(path=Path(__file__).resolve().parents[1] / 'target' / 'grand-livre.png', full_page=True)
        loc('#glIssues summary').click()
        assert 'FA-001' in loc('#glIssues').inner_text()
        loc('#glIssues [data-act=cabBuy][data-key=FA-001]').click()
        loc('#cabTax').wait_for()
        loc('#modal [data-act=close]').first.click()
        loc('#sales [data-act=cabTab][data-key=entries]').click()
        loc('#sales [data-act=generalMonth]').click()
        assert '01/12/2026' in loc('#glPeriod').inner_text()
        loc('#side [data-act=general]').click()
        loc('#glJournal').select_option('VE')
        assert loc('#glRows [data-line]').count() == 10
        loc('#glFindLine').fill('EX-F104')
        assert loc('#glRows [data-line]').count() == 1
        loc('#glRows [data-line]').click()
        assert loc('#modal [data-leg]').count() >= 3
        loc('#modal [data-act=close]').first.click()
        loc('#glTabs [data-gl=trial]').click()
        assert '253749,65€' in value('#glReport .cabMetrics')
        fit()
        loc('#glReport [data-trial="512000"]').click()
        assert '512000' in value('#glAccountName')
        fit()

        loc('#glNew').click()
        loc('#glPiece').fill('FRAIS-1')
        loc('#glFees').click()
        loc('#glInputs [data-gl-field=debit]').first.fill('12,50')
        loc('#glSave').click()
        assert 'montant' in loc('#glFormError').inner_text()
        loc('#glEven').click()
        assert loc('#glInputs [data-gl-field=credit]').last.input_value() == '12,50'
        loc('#glSave').click()
        assert '627000' in value('#glAccountName')
        assert '12,50€D' == value('#glBalance')
        loc('#glArchive').click()
        with page.expect_download() as downloaded:
            loc('#glSave').click()
        with ZipFile(downloaded.value.path()) as z:
            assert set(z.namelist()) == {'Grand-livre.csv', 'Balance.csv', 'Etats.csv', 'Controles.csv', 'Lire-moi.txt'}
            assert 'FA-001' in z.read('Controles.csv').decode()
            assert 'FRAIS-1' in z.read('Grand-livre.csv').decode()
            assert '627000' in z.read('Balance.csv').decode()

        loc('#glRows [data-line]').click()
        loc('#glCorrect').click()
        loc('#glReason').fill('Frais saisis en double')
        loc('#glSave').click()
        assert value('#glBalance') == '0,00€'
        with page.expect_download() as backup:
            loc('#side [data-act=backup]').click()
        data = backup.value.path().read_bytes()
        assert [x['op'] for x in json.loads(data)['purchases'][-2:]] == ['glEntry', 'glReverse']
        assert not page.evaluate('localStorage.length')
        page.reload()
        loc('#hubChart').wait_for()
        loc('#loadfile').set_input_files({'name': 'travail.json', 'mimeType': 'application/json', 'buffer': data})
        loc('#modal [data-act=hubRestore]').click()
        loc('#tourNotice').wait_for(state='hidden')
        page.reload()
        ledger()
        loc('#glFind').fill('627000')
        loc('#glAccounts button').click()
        assert loc('#glRows [data-line]').count() == 2
        assert value('#glBalance') == '0,00€'
        loc('#glRows [data-line]').first.click()
        assert not loc('#glCorrect').count()
        loc('#modal [data-act=close]').first.click()
        loc('#glPeriod').click()
        loc('#glFrom').fill('2027-01-01')
        loc('#glSave').click()
        assert 'période' in loc('#glFormError').inner_text()
        loc('#glTo').fill('2027-12-31')
        loc('#glSave').click()
        assert 'Aucun mouvement' in loc('#glReport').inner_text()
        assert loc('#glArchive').is_disabled()
