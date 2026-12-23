"""Contrôler les raccourcis et les reports de quantités sur plusieurs tranches."""

from datetime import datetime, timezone
import json


def check_measures(browser, url, errors, requests):
    """IHM-005 et MET-001 à 004 dans le devis modifiable de la démonstration."""
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator
        page.goto(url)
        loc('#hubChart').wait_for()
        loc('#side [data-act=hubCurrent]').click()

        def qty(a, b):
            return loc(f'.line[data-a="{a}"][data-b="{b}"] [data-field=q]')

        def scope(key):
            loc(f'[data-act=metreScope][data-key="{key}"]').click()

        def apply():
            loc('[data-act=metreSave]').click()
            assert not loc('#modal').is_visible()

        # Le métré général n'a accès à aucune variable de tranche.
        qty(1, 0).press('Control+F8')
        assert loc('#metreGeneral').is_visible()
        assert not loc('#metreSheet').is_visible()
        loc('#metreGeneral').fill('H = 3')
        scope('group')
        loc('#metreGroup').fill('L = 4')
        scope('line')
        assert loc('.metreVariable').count() == 2
        loc('#metreSheet').fill('Arrondi(Rac(2), 2)')
        assert '1,41 m²' in loc('#metreResult').inner_text()
        loc('#metreSheet').fill('H × L')
        loc('#metreComponents > summary').click()
        loc('[data-act=metreAdd]').click()
        loc('.metrePart [data-part=formula]').fill('Parent × 2')
        assert loc('#partQty0').inner_text() == '24 u'
        apply()
        assert qty(1, 0).input_value() == '12'

        # La feuille de la seconde ligne est une copie modifiable.
        qty(1, 1).press('F8')
        assert loc('#metreSheet').is_visible()
        loc('#metreTemplate').select_option(index=3)
        loc('[data-act=metreCopy]').click()
        assert loc('#metreSheet').input_value() == 'H × L'
        loc('#metreSheet').fill('H × L\n-2')
        apply()
        assert qty(1, 1).input_value() == '10'
        assert qty(1, 0).input_value() == '12'

        # Une variable locale absente bloque la validation sans modifier le devis.
        qty(2, 0).press('F8')
        loc('#metreSheet').fill('H × L')
        loc('[data-act=metreSave]').click()
        assert 'inconnue' in loc('#metreError').inner_text()
        scope('group')
        loc('#metreGroup').fill('L = 8')
        apply()
        assert qty(2, 0).input_value() == '24'
        qty(1, 0).press('Control+F8')
        assert loc('.metreVariable').count() == 1
        loc('#metreGeneral').fill('H = 4')
        assert '(3)' in loc('#metreImpact').inner_text()
        apply()
        assert [qty(a, b).input_value() for a, b in [(1, 0), (1, 1), (2, 0)]] == ['16', '14', '32']

        # Un remplacement manuel détache uniquement cette quantité de la feuille.
        qty(1, 0).fill('18')
        with page.expect_download() as downloaded:
            page.keyboard.press('Control+s')
        quote = json.loads(downloaded.value.path().read_bytes())['doc']
        first, second = quote['groups'][1]['rows']
        assert 'metre' not in first and first['q'] == '18'
        assert second['metre']['sheet'] == 'H × L\n-2'
        assert quote['metre'] == 'H = 4'
