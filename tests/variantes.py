"""DEV-004 / MV-001. Mur, couvertines, option et réduction sur deux documents."""
from datetime import datetime, timezone
from pathlib import Path
import json


def check_variants(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1150}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        ctx.on("request", lambda r: requests.append(r.url) if r.url.startswith("http") else None)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        loc = page.locator

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def total(value):
            assert compact('#summary .grand b') == value + '€', loc('#summary').inner_text()

        def run(action, scope='#variants'):
            loc(f'{scope} [data-act="{action}"]').click()

        def close():
            run('close', '#modal .dialogbar')

        page.goto(url)
        loc('#hubChart').wait_for()
        run('new', '#side')
        loc('#f-title').fill('Construction d’un mur de clôture')
        loc('#f-client').fill('Camille Martin')
        loc('#f-business').fill('Maison Delcourt')
        loc('#f-site').fill('Reims · Jardin côté rue')
        run('submit', '#modal')
        loc('[data-view=variants]').click()
        run('varExample')
        loc('#varSave').click()
        total('2856,00')
        assert '−60,00€' in compact('#varChoices')
        run('newOption')
        loc('#varName').fill('Protection hydrofuge du mur')
        loc('#varPrice').fill('80')
        loc('#varTax').select_option(value='20')
        loc('#varSave').click()
        total('2856,00')
        assert '96,00€' in compact('#summary .extra')
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1150})
            assert loc('#variants').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        run('varDeduct')
        loc('#varReason').fill('Évacuation assurée par le client')
        loc('#varAmount').fill('2400')
        assert loc('#varSave').is_disabled()
        loc('#varAmount').fill('100')
        assert '2736,00€' in compact('#varCalc')
        loc('#varSave').click()
        total('2736,00')
        run('template', '#quoteCommands')
        loc('#f-lh-trade').fill('Maçonnerie générale & restauration')
        loc('#f-lh-address').fill('18 rue de l’Exemple, 51100 Reims')
        loc('#f-lh-email').fill('travaux@example.invalid')
        loc('#lhAccent').select_option(value='navy')
        run('templateSave', '#modal')
        quote = loc('#modal .lh-quote')
        assert 'Couvertines en béton' in quote.locator('.lh-base').inner_text()
        assert 'Couvertines en tuiles' in quote.locator('.lh-choices').inner_text()
        assert 'hydrofuge' in quote.locator('.lh-extra').inner_text()
        assert '−100,00€' in compact('#modal .lh-deduction')
        # Cadrer la feuille entière sans superposer les commandes du dialogue.
        page.set_viewport_size({'width': 1440, 'height': 1600})
        page.mouse.move(1, 1)
        quote.screenshot(path=Path(__file__).resolve().parents[1] / 'target' / 'atelier.png')
        page.set_viewport_size({'width': 1440, 'height': 1150})
        close()
        run('varPick')
        assert '2664,00€' in compact('#varCalc')
        loc('#varSave').click()
        total('2664,00')
        assert 'Couvertines en tuiles' in loc('.varBase').inner_text()
        assert '+60,00€' in compact('.varChoice')
        loc('[data-view=lines]').click()
        loc('#undo').click()
        total('2736,00')
        loc('#redo').click()
        total('2664,00')
        with page.expect_download() as downloaded:
            run('backup', '#side')
        data = json.loads(downloaded.value.path().read_bytes())
        assert data['format'] == 'BatiCraft/Dossier-9'
        assert data['docs'][0]['deductions'][0]['amount'] == '10000'
        page.reload()
        loc('#hubChart').wait_for()
        run('hubCurrent', '#side')
        total('2664,00')
        loc('#transferButton').click()
        loc('#mvApply').check()
        loc('#mvReason').fill('Nettoyage pris en charge')
        loc('#mvAmount').fill('20')
        run('confirmSale', '#modal')
        assert compact('#invoiceBalance') == '2640,00€'
        run('invoicePreview', '#sales')
        content = loc('#modal .billpaper').inner_text()
        assert 'Couvertines en tuiles' in content
        assert 'Couvertines en béton' not in content and 'hydrofuge' not in content
        assert 'Évacuation assurée' in content and 'Nettoyage pris en charge' in content

        # Les acomptes couvrent exactement le prix du devis. Les deux
        # demi-centimes à 50 % ne doivent pas empêcher sa facturation.
        loc('#modal [data-act=close]').first.click()
        run('sourceQuote', '#sales')
        run('copyQuote', '#side')
        total('2664,00')
        loc('#transferButton').click()
        for amount in ('399,99', '2264,01'):
            loc('#saleKind').select_option(value='deposit')
            loc('#depositAmount').fill(amount)
            run('confirmSale', '#modal')
            run('continueSale', '#sales')
        loc('#saleKind').select_option(value='progress')
        loc('#policy').select_option(value='proportional')
        loc('#progress').fill('50')
        assert '1332,00€' in compact('#saleReview')
        assert compact('#saleReview .grand').endswith('0,00€')
        run('confirmSale', '#modal')
        assert compact('#invoiceBalance') == '0,00€'
        run('continueSale', '#sales')
        assert loc('#progress').input_value() == '100'
        run('confirmSale', '#modal')
        assert compact('#invoiceBalance') == '0,00€'
