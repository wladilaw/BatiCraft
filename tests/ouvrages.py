"""De la bibliothèque temporaire d’ouvrages au devis conservé dans le dossier."""
from datetime import datetime, timezone
import json


def check_assemblies(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 3, 5, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator

        def click(action, scope='#sales', key=None):
            attr = '' if key is None else f'[data-key="{key}"]'
            loc(f'{scope} [data-act="{action}"]{attr}').first.click()

        def value(key, scope='.asmInfo'):
            return loc(f'{scope} [data-asm="{key}"]')

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def new(code, name):
            click('asmNew')
            value('code').fill(code)
            value('name').fill(name)

        click('hubStart', '#tourNotice')
        click('hubExample', '#modal')
        click('supplies', '#side')
        click('assemblies')
        new('PAN', 'Pose de panneaux')
        first, second = '.asmPart[data-index="0"]', '.asmPart[data-index="1"]'
        value('name', first).fill('Panneau')
        value('qty', first).fill('2')
        value('cost', first).fill('25')
        value('rate', first).fill('10')
        click('asmMore', '#modal', 'supply')
        value('kind', second).select_option(value='labour')
        value('qty', second).fill('3')
        value('cost', second).fill('30')
        value('rate', second).fill('40')
        value('rate', '.asmSide').fill('20')
        value('mode', '.asmSide').select_option(value='parts')
        summary = compact('#asmSummary')
        assert '140,00€' in summary and '168,00€' in summary and '181,00€' in summary
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#modal').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        click('asmSave', '#modal')

        new('MUR', 'Mur complet')
        value('kind', first).select_option(value='work')
        value('source', first).select_option(value='PAN')
        value('qty', first).fill('2')
        value('price', '.asmSide').fill('410')
        value('quantity', '.asmSide').fill('3')
        assert '280,00€' in compact('#asmSummary')
        assert '1230,00€' in compact('#asmSummary')
        click('asmAdd', '#modal')
        row = loc('#rows .line:has([data-field="ref"][value="MUR"])')
        assert row.locator('button.cost').inner_text() == '280,00'
        assert row.locator('[data-field=price]').input_value() == '410,00'
        assert row.locator('[data-field=q]').input_value() == '3'

        click('supplies', '#side')
        click('assemblies')
        with page.expect_download() as downloaded:
            click('asmExport')
        data = downloaded.value.path().read_bytes()
        assert len(json.loads(data)['works']) == 2

        # La composition est à réimporter. La ligne chiffrée, elle, est toujours disponible.
        page.reload()
        loc('#hubChart').wait_for()
        click('hubCurrent', '#side')
        assert row.locator('button.cost').inner_text() == '280,00'
        click('supplies', '#side')
        click('assemblies')
        assert loc('.asmEntry').count() == 0
        click('asmImport')
        loc('#asmFile').set_input_files({
            'name': 'ouvrages.json', 'mimeType': 'application/json', 'buffer': data,
        })
        click('asmAdopt', '#modal')
        assert loc('.asmEntry').count() == 2
        click('asmEdit', key='MUR')
        assert '280,00€' in compact('#asmSummary')
        click('close', '#modal')
        click('supplies', '#side')
        click('itemNew')
        loc('#catCode').fill('mur')
        loc('#catName').fill('Autre référence')
        loc('#catPrice').fill('5')
        click('catSave', '#modal')
        assert 'ouvrage' in loc('#catError').inner_text()
