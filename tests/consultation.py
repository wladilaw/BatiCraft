"""Tester la réponse à une consultation, puis l'import d'un seul bloc annulable."""
import csv
from io import StringIO
import json


def check_tender(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.goto(url)
        loc = page.locator
        loc('#hubChart').wait_for()

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').click()

        def snapshot():
            with page.expect_download() as downloaded:
                click('backup', '#side')
            return json.loads(downloaded.value.path().read_bytes())['docs'][0]['groups']

        click('hubCurrent', '#side')
        before = snapshot()
        click('tender', '#lines')
        click('tenderExample')
        click('tenderPreview')
        loc('.tenderPrice').nth(0).fill('50')
        loc('.tenderPrice').nth(1).fill('4')
        assert '200,00€' in ''.join(loc('#tenderTotal').inner_text().split())
        with page.expect_download() as downloaded:
            click('tenderExport')
        body = downloaded.value.path().read_bytes().decode('utf-8-sig')
        rows = list(csv.reader(StringIO(body), delimiter=';'))
        assert len(rows) == 4 and 'PRE-01' in rows[1] and 'PRE-02' in rows[3]
        assert '150,00' in rows[1] and '50,00' in rows[3]
        click('tenderApply')
        after = snapshot()
        assert after[:-1] == before
        entries = after[-1]['rows']
        assert [r['ref'] for r in entries] == ['PRE-01', '', 'PRE-02']
        assert entries[1]['textOnly'] and entries[2]['q'] == '12,5'
        click('undo', '#lines')
        assert snapshot() == before
        click('redo', '#lines')
        assert snapshot() == after
        page.reload()
        loc('#hubChart').wait_for()
        click('hubCurrent', '#side')
        ref = loc('#rows .line [data-field=ref]').first
        ref.press('F4')
        loc('#found [data-act=replaceCode]').first.click()
        assert page.evaluate('document.activeElement.dataset.field') == 'q'
        ref.press('Shift+F4')
        loc('#found [data-act=replaceMaterial][data-key="CIM-25"]').click()
        assert page.evaluate('document.activeElement.dataset.field') == 'q'
        assert ref.input_value() == 'CIM-25'
        with page.expect_download() as downloaded:
            page.keyboard.press('Control+F2')
        quote = json.loads(downloaded.value.path().read_bytes())['doc']
        assert quote['groups'][0]['rows'][0]['ref'] == 'CIM-25'
        page.keyboard.press('Control+F5')
        assert 'Ciment gris 25 kg' in loc('#modal .page').inner_text()
        assert 'Brouillon' in loc('#modal .page').inner_text()
