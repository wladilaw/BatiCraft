"""Parcours hors ligne, du bon de commande au règlement et à la restauration."""
from datetime import datetime, timezone
import json
from pathlib import Path


def check_purchases(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator
        loc('#hubChart').wait_for()

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').click()

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def archive():
            with page.expect_download() as downloaded:
                click('backup', '#side')
            return downloaded.value.path().read_bytes()

        def fit():
            for width in (960, 390, 320, 1440):
                page.set_viewport_size({'width': width, 'height': 1024})
                assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width

        # AVA-007, MOB-003. La fiche du chantier isole ses commandes liées.
        click('purchases', '.supDash')
        fit()
        for ref, count in [('EX-D101', 1), ('EX-D103', 0)]:
            loc('#buyLocation').select_option(value=ref)
            assert loc('#buyResults [data-key="BC-001"]').count() == count
        loc('#buyLocation').select_option(value='EX-D101')
        loc('#buyResults [data-key="BC-001"]').click()
        assert '327,60€' in compact('#buyDetail')
        assert 'BL-201' in loc('#buyDetail').inner_text()
        fit()
        page.screenshot(path=Path(__file__).resolve().parents[1] / 'target' / 'atelier.png')
        click('buyPrepare', '#buyDetail')
        with page.expect_download() as downloaded:
            click('buyJson')
        electronic = json.loads(downloaded.value.path().read_bytes())
        assert electronic['simulation'] and electronic['totalHTCentimes'] == '54600'
        if loc('#modal').is_visible():
            loc('#modal [data-act=close]').first.click()

        # ACH-001. Revoir une commande de trois lignes avant la livraison.
        click('purchases', '#side')
        click('buyNew', '#sales')
        loc('#buyVendor').select_option(value='MAT-01')
        loc('#buyRef').fill('BC-TEST')
        for index, (code, qty, price) in enumerate([
            ('CIM-25', '8', '12'), ('PNT-01', '2', '50'), ('ISO-80', '10', '18'),
        ]):
            if index:
                click('buyAdd')
            row = loc('.buyLine').nth(index)
            row.locator('.buyCode').select_option(value=code)
            row.locator('.buyQty').fill(qty)
            row.locator('.buyPrice').fill(price)
            row.locator('.buySite').select_option(value='')
        assert compact('#buyTotal') == '376,00€'
        click('buySave')
        click('buyEdit', '#buyDetail')
        loc('.buyLine .buyPrice').nth(1).fill('52')
        assert compact('#buyTotal') == '380,00€'
        click('buySave')
        assert '380,00€' in compact('#buyDetail')

        # Ventiler une ligne de huit entre deux emplacements et refuser le dépassement.
        click('buyReceive', '#buyDetail')
        loc('#buyDocument').fill('BL-TEST')
        rows = loc('.buyAllocation')
        for i in [1, 2]:
            rows.nth(i).locator('.buyQty').fill('0')
        rows.first.locator('.buyQty').fill('3')
        rows.first.locator('.buySite').select_option(value='EX-D101')
        rows.first.locator('[data-act=buySplit]').click()
        rows.nth(1).locator('.buySite').select_option(value='EX-D103')
        rows.nth(1).locator('.buyQty').fill('6')
        click('buyPost')
        assert 'reliquat' in loc('#buyError').inner_text()
        rows.nth(1).locator('.buyQty').fill('5')
        click('buyPost')
        assert not loc('#buyDetail [data-act=buyEdit]').count()
        assert '96,00€' in compact('#buyDetail')
        click('buyReturn', '#buyDetail')
        loc('#buyDocument').fill('RET-TEST')
        rows.first.locator('.buyQty').fill('2')
        click('buyPost')
        assert '72,00€' in compact('#buyDetail')
        click('buyBill', '#buyDetail')
        loc('#buyDocument').fill('FACTURE-TEST')
        assert loc('#buyAmount').input_value() == '72,00'
        click('buyPost')
        click('buyPay', '#buyDetail')
        loc('#buyAmount').fill('20')
        click('buyPost')
        click('payables', '#side')
        loc('#buySearch').fill('FACTURE-TEST')
        assert '52,00€' in compact('#buyCount')
        saved = archive()
        data = json.loads(saved)
        assert data['format'] == 'BatiCraft/Dossier-8'
        assert [x['op'] for x in data['purchases'][-6:]] == [
            'order', 'revise', 'receive', 'return', 'bill', 'pay']
        assert not page.evaluate('localStorage.length')

        # DOS-005. Relire le dossier entier après import dans un espace vide.
        page.reload()
        loc('#hubChart').wait_for()
        loc('#loadfile').set_input_files({
            'name': 'essai.json', 'mimeType': 'application/json', 'buffer': saved})
        click('hubRestore')
        loc('#tourNotice').wait_for(state='hidden')
        page.reload()
        loc('#hubChart').wait_for()
        assert json.loads(archive()) == data
        click('stock', '#side')
        loc('#stockSite').select_option(value='EX-D101')
        click('siteOpen', '#sales')
        assert 'BC-001' in loc('#siteSupply').inner_text()
        assert 'BL-TEST' in loc('#siteSupply').inner_text()
        assert 'BC-003' not in loc('#siteSupply').inner_text()
        assert compact('#siteSupplyTotal') == '0,00€HT'
        fit()
