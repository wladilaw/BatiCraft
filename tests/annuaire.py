"""Achats et devis. Vérifier les échanges CSV, les étiquettes et l’actualisation ciblée."""

from datetime import datetime, timezone
import json


def check_catalog(browser, url, errors, requests):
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

        def csv_upload(data):
            loc('#catFile').set_input_files({
                'name': 'tarifs.csv', 'mimeType': 'text/csv', 'buffer': data,
            })

        def export_list():
            with page.expect_download() as downloaded:
                click('catDownload')
            return downloaded.value.path().read_bytes()

        click('hubStart', '#tourNotice')
        click('hubExample', '#modal')
        click('vendors', '#side')
        click('vendorNew')
        loc('#catCode').fill('0007')
        loc('#catName').fill('Métaux ; "Étoile"')
        loc('#catDiscount').fill('10')
        click('catSave', '#modal')
        assert '10,00 %' in loc('.catStats').inner_text()

        # Accents, zéros initiaux, doublons et import simultané de deux autres tiers.
        click('vendors', '#side')
        csv = export_list()
        assert '"0007";"Métaux ; ""Étoile"""' in csv.decode('utf-8-sig')
        click('catImport')
        csv_upload(csv + csv.splitlines(keepends=True)[1])
        loc('#catError:not(:empty)').wait_for()
        assert 'double' in loc('#catError').inner_text()
        assert loc('[data-act=catApply]').is_disabled()
        supplement = '0008;Tôles;supplier;;15;manual\n0009;Éric;subcontractor;;0;manual\n'
        csv_upload(csv + supplement.encode())
        loc('#catPreview tr').last.wait_for()
        assert 'Identique' in loc('#catPreview').inner_text()
        click('catApply', '#modal')
        assert loc('#catList tbody tr').count() == 3
        loc('#catSearch').fill('eric')
        assert loc('#catList tbody tr').count() == 1
        assert 'Sous-traitant' in loc('#catList').inner_text()

        # Le prix net de base est distinct du prix de la palette.
        click('supplies', '#side')
        click('itemNew')
        loc('#catCode').fill('0001')
        loc('#catName').fill('Câble gainé')
        loc('#catFamily').fill('Électricité')
        loc('#catTax').select_option(value='5,5')
        loc('#catVendor').select_option(value='0007')
        loc('#catUnit').select_option(value='ml')
        loc('#catConverter summary').click()
        click('catMultiply', '#modal')
        assert loc('#catPack').input_value() == '200'
        loc('.catAssist summary').last.click()
        loc('#catGross').fill('12')
        click('catDiscounted', '#modal')
        assert loc('#catPrice').input_value() == '10,80'
        click('catSave', '#modal')
        assert '2160,00' in ''.join(loc('.catStats').inner_text().split())

        # La famille suggère son taux, l'utilisateur peut le modifier.
        click('supplies')
        click('itemNew')
        loc('#catCode').fill('0002')
        loc('#catKind').select_option(value='service')
        assert loc('#catUnit').input_value() == 'h'
        assert loc('#catTarget').is_disabled()
        loc('#catVendor').select_option(value='0009')
        loc('#catName').fill('Pose')
        loc('#catFamily').fill('Électricité')
        assert loc('#catTax').input_value() == '5,5'
        loc('#catTax').select_option(value='20')
        loc('#catPrice').fill('42,99')
        click('catSave', '#modal')
        click('supplies')
        loc('#catAll').check()
        click('catLabels')
        page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
        labels = loc('#paper .catLabels > div')
        assert labels.count() == 2
        for i, (code, name) in enumerate([('0001', 'Câble gainé'), ('0002', 'Pose')]):
            assert labels.nth(i).locator('strong').text_content() == code
            assert labels.nth(i).locator('span').text_content() == name
        click('close', '#modal')
        csv = export_list()
        click('catImport')
        csv_upload(csv)
        loc('#catPreview tr').last.wait_for()
        assert loc('#catPreview').inner_text().count('Identique') == 2
        assert loc('[data-act=catApply]').is_disabled()
        click('close', '#modal')

        # L'impression et la liste restent utilisables au petit format.
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        click('materialAdd', key='0002')
        service = loc('#rows .line:has([data-field="ref"][value="0002"])')
        assert service.locator('[data-field=unit]').input_value() == 'h'
        click('supplies', '#side')
        click('materialAdd', key='0001')
        line = loc('#rows .line:has([data-field="ref"][value="0001"])')
        assert line.locator('[data-field=unit]').input_value() == 'ml'
        assert line.locator('button.cost').inner_text() == '10,80'
        line.locator('button.cost').click()
        loc('#f-fees').fill('3,21')
        loc('#f-price').fill('19,99')
        click('applyPrice', '#modal')
        original = loc('#ref').inner_text()
        click('copyQuote', '#side')
        duplicate = loc('#ref').inner_text()
        assert duplicate != original

        # La révision du tarif puis l'actualisation du devis sont deux décisions distinctes.
        click('supplies', '#side')
        click('itemOpen', key='0001')
        click('itemEdit')
        loc('#catVendor').select_option(value='0008')
        loc('#catPrice').fill('9,12')
        click('catSave', '#modal')
        assert loc('#sales [data-act=catChoose]').count() == 1
        click('hubCurrent', '#side')
        assert line.locator('button.cost').inner_text() == '10,80'
        click('supplies', '#side')
        click('itemOpen', key='0001')
        click('materialRefresh')
        click('materialConfirm', '#modal')
        assert line.locator('button.cost').inner_text() == '9,12'
        assert line.locator('[data-field=price]').input_value() == '19,99'
        with page.expect_download() as archive:
            click('backup', '#side')
        docs = json.loads(archive.value.path().read_bytes())['docs']
        for q in docs:
            row = next(r for g in q['groups'] for r in g['rows'] if r['ref'] == '0001')
            assert row['fees'] == '3,21' and row['price'] == '19,99'
            assert row['supplies'] == ('9,12' if q['ref'] == duplicate else '10,80')
        assert {q['ref'] for q in docs} == {original, duplicate}

        # Le pied du devis ouvre les besoins par tiers. Une palette couvre la ligne.
        click('orderQuote', '#quoteCommands')
        loc('#buyGroup').select_option(value='0008')
        click('buyGroup', '#modal')
        assert loc('#buyVendor').input_value() == '0008'
        assert loc('#buyLines .buyCode').input_value() == '0001'
        assert loc('#buyLines .buyQty').input_value() == '200'
        assert loc('#buyLines .buyPrice').input_value() == '9,12'
        click('buySave', '#modal')
        assert duplicate in loc('#buyDetail').inner_text()
        assert '1824,00' in ''.join(loc('#sales').inner_text().split())
