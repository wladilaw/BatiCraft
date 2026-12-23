"""GL-002. Sélection, confirmation, sauvegarde et délettrage d'un groupe de travail."""
import json
from datetime import datetime, timezone


def check_matching(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def open_matching():
            loc('#hubChart').wait_for()
            loc('#side [data-act=general]').click()
            loc('#glTabs [data-gl=match]').click()
            loc('#mtParty').wait_for()

        def save():
            with page.expect_download() as downloaded:
                loc('#side [data-act=backup]').click()
            return downloaded.value.path().read_bytes()

        def fit():
            for width in (960, 390, 320, 1440):
                page.set_viewport_size({'width': width, 'height': 1024})
                assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width

        page.goto(url)
        open_matching()
        before = json.loads(save())
        loc('#mtParty').select_option(value='411000/EX-C101')
        assert loc('#mtSuggest').is_disabled()
        for box in loc('#mtDetails input').all():
            box.check()
        assert loc('#mtConfirm').is_disabled()
        assert 'équilibrée' in loc('#mtStatus').inner_text()

        loc('#mtParty').select_option(value='411000/EX-C104')
        assert loc('#mtDetails input:checked').count() == 0
        loc('#mtSuggest').click()
        assert loc('#mtDetails input:checked').count() == 2
        assert 'EX-F104' in loc('#mtDetails').inner_text()
        assert 'EX-R104' in loc('#mtDetails').inner_text()
        assert '0,00€' == ''.join(loc('#mtDiff').inner_text().split())
        assert not loc('#mtHistory [data-mt-group]').count()
        fit()
        loc('#mtConfirm').click()
        group = loc('#mtHistory [data-mt-group]').first
        assert group.locator('.mtLetter').inner_text() == 'A'
        assert 'EX-F104' in group.inner_text()
        assert not loc('#mtParty option[value="411000/EX-C104"]').count()
        saved = save()
        data = json.loads(saved)
        assert before['events'] == data['events']
        assert data['purchases'][-1]['op'] == 'glMatch'
        assert data['purchases'][-1]['data']['party'] == 'EX-C104'
        assert not page.evaluate('localStorage.length')

        page.reload()
        loc('#hubChart').wait_for()
        loc('#loadfile').set_input_files({
            'name': 'groupe.json', 'mimeType': 'application/json', 'buffer': saved})
        loc('#modal [data-act=hubRestore]').click()
        loc('#tourNotice').wait_for(state='hidden')
        page.reload()
        open_matching()
        assert group.locator('.mtLetter').inner_text() == 'A'
        group.locator('summary').click()
        fit()
        group.locator('[data-mt-undo]').click()
        assert 'motif' in loc('#mtError').inner_text()
        group.locator('input').fill('Revoir la pièce')
        group.locator('[data-mt-undo]').click()
        assert 'Revoir la pièce' in group.inner_text()
        assert group.locator('[data-mt-undo]').count() == 0
        assert loc('#mtParty option[value="411000/EX-C104"]').count() == 1
        after = json.loads(save())
        assert after['events'] == before['events']
        assert after['purchases'][-1]['op'] == 'glUnmatch'
        assert after['purchases'][-1]['data']['source'] == data['purchases'][-1]['ref']
