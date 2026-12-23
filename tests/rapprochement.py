"""CAB-004. Pointer deux crédits fictifs, les contrôler hors ligne et annuler."""

from datetime import datetime, timezone


def check_reconcile(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator
        loc('#hubChart').wait_for()
        loc('#side [data-act=cabinet]').click()
        loc('[data-act=cabTab][data-key=bank]').click()
        loc('#rcInput').fill('Date;Libellé;Montant\n31/11/2026;Essai;3,00')
        loc('#rcRun').click()
        assert 'Date invalide' in loc('#rcError').inner_text()
        assert not loc('#rcResults').is_visible()

        loc('#rcSample').click()
        source = loc('#rcInput').input_value()
        assert 'EX-R101' in source and 'EX-R109' in source
        loc('#rcRun').click()
        assert loc('#rcList .rcEntry').count() == 3
        assert '0 / 3' in loc('#rcStats').inner_text()
        first = loc('#rcList [data-line="2"]')
        assert first.locator('select').input_value() == 'EX-R101'
        first.locator('[data-rc=match]').click()
        assert '1 / 3' in loc('#rcStats').inner_text()
        assert 'EX-R101' not in loc('#rcPending').text_content()
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        with page.expect_download() as downloaded:
            loc('#rcExport').click()
        csv = downloaded.value.path().read_bytes().decode('utf-8-sig')
        assert 'Rapproché;2;' in csv and 'EX-R101' in csv and 'EX-F101' in csv
        assert 'Livre sans crédit' in csv and 'EX-R109' in csv
        assert 'Crédit sans pièce' in csv and 'Frais de tenue' not in csv
        first.locator('[data-rc=undo]').click()
        assert '0 / 3' in loc('#rcStats').inner_text()
        loc('#rcReset').click()
        loc('#rcClear').click()
        assert not loc('#rcInput').input_value()

        # Un doublon du relevé ne peut pas monopoliser deux fois la même pièce.
        lines = source.splitlines()
        data = '\n'.join([lines[0], lines[1], lines[1], '23/12/2026;<b>Fictif</b>;0,01'])
        loc('#rcFile').set_input_files({
            'name': 'controle.csv', 'mimeType': 'text/csv', 'buffer': data.encode('utf-8-sig')})
        loc('#rcStatus').filter(has_text='Fichier chargé').wait_for()
        loc('#rcRun').click()
        assert not loc('#rcList [data-line="4"] b').count()
        assert '<b>Fictif</b>' in loc('#rcList').inner_text()
        assert first.locator('[data-rc=match]').is_disabled()
        first.locator('select').select_option(value='EX-R101')
        first.locator('[data-rc=match]').click()
        assert not loc('#rcList [data-line="3"] select').count()
        assert not page.evaluate('localStorage.length')
