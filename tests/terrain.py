"""Simulation terrain, publication d’un PNG synthétique et copie hors ligne."""
import base64
from datetime import datetime, timezone
import json

PIXEL = base64.b64decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=')


def check_field(browser, url, errors, requests):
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

        def find(text):
            loc('#fieldSearch').fill(text)

        def team_only():
            contents = loc('#fieldView').inner_text()
            assert 'Bureau confidentiel' not in contents
            assert 'Fournitures et prestations' not in contents
            assert 'Sarah Morel' not in contents and '€' not in contents
            assert not loc('#modal [data-act=fieldWrite]').count()
            assert not loc('#modal .fieldCosts').count()

        click('sites', '#side')
        loc('#siteList [data-act=siteOpen][data-key="EX-D101"]').click()
        click('fieldView', '#siteDetail')
        assert loc('#fieldRole').input_value() == 'team'
        team_only()
        loc('#fieldRole').select_option(value='office')
        find('Fournitures et prestations')
        assert loc('#fieldResults .fieldCosts').count() == 1
        find('')

        loc('#modal [data-act=fieldWrite]').first.click()
        loc('#fieldContent').fill('Isolation terminée <A>')
        loc('#fieldAudience').select_option(value='team')
        loc('#fieldPhoto').set_input_files({
            'name': 'essai.png', 'mimeType': 'image/png', 'buffer': b'pas une photo'})
        loc('#fieldError').filter(has_text='PNG').wait_for()
        assert loc('#fieldContent').input_value() == 'Isolation terminée <A>'
        loc('#fieldPhoto').set_input_files({
            'name': 'pixel.png', 'mimeType': 'image/png', 'buffer': PIXEL})
        loc('#fieldPicture img').wait_for()
        click('fieldSave')
        loc('#modal [data-act=fieldWrite]').first.click()
        loc('#fieldContent').fill('Bureau confidentiel')
        assert loc('#fieldAudience').input_value() == 'office'
        click('fieldSave')
        find('confidentiel')
        assert 'Bureau confidentiel' in loc('#fieldResults').inner_text()

        click('fieldToggle')
        assert loc('#fieldRole').is_disabled()
        team_only()
        assert 'Isolation terminée <A>' in loc('#fieldResults').inner_text()
        assert loc('#fieldResults img').count() == 1
        click('fieldToggle')
        assert loc('#fieldRole').input_value() == 'office'
        assert 'Bureau confidentiel' in loc('#fieldResults').inner_text()
        with page.expect_download() as downloaded:
            click('fieldExport')
        data = downloaded.value.path().read_text(encoding='utf-8')
        assert 'data:image/png;base64,' in data and 'Isolation terminée &lt;A&gt;' in data
        for private in ['Bureau confidentiel', 'Fournitures et prestations', 'Sarah Morel',
                        'Léa Martin', '€', '<script', 'data-act=', 'https://']:
            assert private not in data, private

        loc('#fieldRole').select_option(value='team')
        for keyword in ['confidentiel', 'Fournitures et prestations', 'Sarah Morel']:
            find(keyword)
            assert not loc('#fieldResults .fieldTask').count()
            team_only()
        find('isolation terminee')
        assert loc('#fieldResults .fieldTask').count() == 1
        for width in (390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#modal').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        loc('#modal .dialogbar [data-act=close]').click()
        with page.expect_download() as downloaded:
            click('backup', '#side')
        log = json.loads(downloaded.value.path().read_bytes())['purchases']
        saved = [e for e in log if e['op'] == 'field' and e['source'] == 'EX-D101']
        assert [e['audience'] for e in saved[-2:]] == ['team', 'office']
        assert saved[-2]['photo'].startswith('data:image/png;base64,')
        assert not page.evaluate('localStorage.length')
