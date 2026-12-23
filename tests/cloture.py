"""FIN-004 à FIN-006. Exercice précédent synthétique, révision, exports et reprise."""
from datetime import datetime, timezone
from pathlib import Path
from zipfile import ZipFile
from io import BytesIO
import json
import re


def check_closing(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def value(selector):
            return ''.join(loc(selector).inner_text().split())

        def download(selector):
            with page.expect_download() as downloaded:
                loc(selector).click()
            return downloaded.value.path().read_bytes()

        def backup():
            return json.loads(download('#side [data-act=backup]'))

        def fit():
            for width in (960, 390, 320, 1440):
                page.set_viewport_size({'width': width, 'height': 1024})
                assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width

        def tab(view):
            loc(f'#clTabs [data-cl="{view}"]').click()
            loc(f'#clTabs [data-cl="{view}"][aria-pressed=true]').wait_for()

        def close_modal():
            loc('#modal [data-act=close]').first.click()

        def review():
            loc('#hubChart').wait_for()
            loc('#side [data-act=closing]').click()
            loc('#clFinish, #clReopen').wait_for()

        page.goto(url)
        review()
        assert '01/01/2026' in value('#clPeriod')
        assert loc('#clFinish').is_disabled()
        assert loc('[data-step]').count() == 6
        page.mouse.move(1, 1)
        page.screenshot(path=Path(__file__).resolve().parents[1] / 'target' / 'fin-exercice.png', full_page=True)
        fit()
        loc('[data-target=docs]').click()
        assert loc('#clForm [data-key=FA-001]').count() == 1
        close_modal()
        tab('stock')
        fit()
        assert 'Quantité comptée' in download('#clCount').decode()
        tab('carry')
        assert loc('#clCarry').is_disabled()
        fit()
        loc('#clDownload').click()
        with ZipFile(BytesIO(download('#clSave'))) as archive:
            assert archive.testzip() is None
            assert len(archive.namelist()) == 11
            assert 'FA-001' in archive.read('Reserves.csv').decode()
            assert 'Note' in archive.read('Historique.csv').decode()
            assert 'Quantité comptée' in archive.read('Inventaire.csv').decode()
            assert 'Contrôle ventes' in archive.read('TVA.csv').decode()
        assert not page.evaluate('localStorage.length')

        # Le relevé physique ajoute une observation, sans mouvement de stock.
        tab('stock')
        loc('[aria-label="Compter CIM-25 · Dépôt"]').click()
        loc('#clActual').fill('19')
        assert '-1 u' in loc('#clDelta').inner_text()
        assert loc('#clMemo').evaluate('el => el.required')
        loc('#clMemo').fill('Sac abîmé <fictif>')
        loc('#clSave').click()
        loc('#clStockSummary').filter(has_text=re.compile(r'1 écart')).wait_for()
        assert not loc('.clCountNote fictif').count()
        assert 'Sac abîmé <fictif>' in download('#clCount').decode()
        data = backup()
        assert data['purchases'][-1]['op'] == 'clCount'
        assert data['purchases'][-1]['data']['actual'] == '19000'
        assert not page.evaluate('localStorage.length')

        # L'exercice précédent comporte seulement une prime d'assurance fictive.
        def leg(code, name, debit, credit):
            return dict(account=code, accountName=name, debit=debit, credit=credit, party='', name='')
        data['purchases'].append(dict(
            op='glEntry', ref='OD-ASSUR', date='2025-12-01',
            data=dict(journal='OD', piece='ASS-25', label='Assurance de démonstration',
                      pieceDate='2025-12-01', lines=[
                          leg('616000', 'Assurances', '120000', '0'),
                          leg('512000', 'Banque', '0', '120000')])
        ))
        page.reload()
        loc('#hubChart').wait_for()
        loc('#loadfile').set_input_files({
            'name': 'exercice.json', 'mimeType': 'application/json',
            'buffer': json.dumps(data).encode()})
        loc('#modal [data-act=hubRestore]').click()
        loc('#tourNotice').wait_for(state='hidden')
        page.reload()
        review()
        tab('stock')
        loc('[aria-label="Compter CIM-25 · Dépôt"]').click()
        assert loc('#clActual').input_value() == '19'
        assert loc('#clMemo').input_value() == 'Sac abîmé <fictif>'
        close_modal()
        tab('review')
        loc('#clPrev').click()
        loc('#clPeriod').filter(has_text='2025').wait_for()
        tab('cutoff')
        loc('#coStart').fill('2025-12-01')
        loc('#coEnd').fill('2026-01-31')
        assert '600,00' in value('#coDeferred')
        loc('#coConfirm').check()
        loc('#coPost').click()
        loc('#coHistory').filter(has_text='Extourne').wait_for()
        entries = backup()['purchases'][-2:]
        assert [x['op'] for x in entries] == ['glEntry', 'glReverse']
        assert [x['date'] for x in entries] == ['2025-12-31', '2026-01-01']
        assert entries[0]['data']['lines'][0]['account'] == '486000'

        tab('review')
        for idx, step in enumerate(['docs', 'bank', 'stock', 'assets', 'vat', 'books']):
            loc(f'[data-step="{step}"]').click()
            if idx == 0:
                loc('#clMemo').fill('Contrôle <test> réalisé')
            loc('#clDone').check()
            loc('#clSave').click()
            loc(f'[data-step="{step}"].done').wait_for()
        assert loc('.clNote test').count() == 0
        assert 'Contrôle <test>' in loc('.clNote').first.inner_text()
        assert loc('#clFinish').is_enabled(), loc('.clAside').inner_text()
        loc('#clFinish').click()
        loc('#clMemo').fill('Revue sur données fictives')
        loc('#clSave').click()
        loc('#clReopen').wait_for()
        tab('carry')
        assert '600,00' in value('.clTotals')
        loc('#clCarry').click()
        loc('#clAccept').check()
        loc('#clSave').click()
        loc('#clSeeOpening').wait_for()
        assert loc('#clCarry').is_disabled()
        posted = backup()['purchases'][-1]
        assert posted['date'] == '2026-01-01' and posted['data']['journal'] == 'AN'
        assert any(row['account'] == '129000' and row['debit'] == '60000'
                   for row in posted['data']['lines'])
        page.reload()
        review()
        loc('#clPrev').click()
        loc('#clReopen').wait_for()
        loc('#clReopen').click()
        loc('#clMemo').fill('Corriger une référence')
        loc('#clSave').click()
        loc('#clFinish').wait_for()
        assert not loc('[data-step].done').count()
        assert backup()['purchases'][-1]['op'] == 'clReopen'
