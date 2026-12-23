"""Comparer le téléchargement d’un journal et son aperçu sans modifier le dossier."""

from datetime import datetime, timezone


def check_journals(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 3, 5, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator

        def click(action, scope='#sales'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        loc('#hubChart').wait_for()
        click('analysis', '#side')
        click('journals')
        assert loc('#jrJournal option[value="ACH"]').count() == 0
        loc('#jrFrom').fill('2026-03-06')
        click('jrPreview')
        assert 'dates' in loc('#jrError').inner_text()
        loc('#jrFrom').fill('2026-03-05')
        click('jrPreview')
        assert 'EX-F101' in loc('#jrPreview').inner_text()
        assert 'EX-F109' in loc('#jrPreview').inner_text()
        loc('#jrSplit summary').click()
        loc('[data-jr-client="EX-C109"]').select_option(value='V02')
        assert not loc('#jrPreview').inner_text()
        click('jrPreview')
        assert 'EX-F109' not in loc('#jrPreview').inner_text()
        loc('#jrJournal').select_option(value='V02')
        click('jrPreview')
        assert 'EX-F101' not in loc('#jrPreview').inner_text()
        assert 'EX-F109' in loc('#jrPreview').inner_text()
        loc('#jrSplit summary').click()
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        downloads = []
        page.on('download', lambda download: downloads.append(download))
        click('jrExport')
        click('close', '#modal .actions')
        assert not downloads
        click('jrPreview')
        click('jrExport')
        with page.expect_download() as downloaded:
            click('jrConfirm', '#modal')
        assert len(downloads) == 1
        data = downloaded.value.path().read_bytes()
        assert b'ESSAI;V02;2026-03-05;EX-F109;' in data
        assert b'EX-F101' not in data
        click('jrRead')
        loc('#jrFile').set_input_files({
            'name': 'journal.csv', 'mimeType': 'text/csv', 'buffer': data,
        })
        loc('#jrMatch:not(:empty)').wait_for()
        assert 'identiques' in loc('#jrMatch').inner_text()
        click('close', '#modal')
        loc('#jrProfile').select_option(value='full')
        loc('#jrJournal').select_option(value='ACH')
        click('jrPreview')
        assert '327,60€' in compact('.jrStats')
        assert 'montants HT' in loc('#jrPreview').inner_text()
        assert not page.evaluate('localStorage.length')
