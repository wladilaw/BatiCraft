"""Fiches commerciales fictives, historique et publipostage local."""
from datetime import datetime, timezone
import json


def check_contacts(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator
        loc('#hubChart').wait_for()

        def click(action, scope='#sales'):
            loc(f'{scope} [data-act="{action}"]').click()

        def archive():
            with page.expect_download() as downloaded:
                click('backup', '#side')
            return json.loads(downloaded.value.path().read_bytes())

        before = archive()
        click('customers', '#side')
        click('contacts')
        rows = loc('#ctRows tbody tr')
        for ref, rep, custom in [
            ('EX-D101', 'Léa Est', 'T-24'),
            ('EX-D102', 'Sam Ouest', 'T-25'),
            ('EX-D103', 'Léa Est', 'T-24'),
        ]:
            loc(f'[data-act=contactEdit][data-key="{ref}"]').click()
            loc('#ctBilling').fill('Siège ' + ref)
            loc('#ctDelivery').fill('Livraison ' + ref)
            loc('#ctRepName').fill(rep)
            loc('#ctCustomName').fill(custom)
            click('contactSave', '#modal')
        after = archive()
        assert before['docs'] == after['docs']
        assert before['events'] == after['events']
        assert [x['op'] for x in after['purchases'][-3:]] == ['contact'] * 3

        loc('#ctCustom').select_option(value='T-24')
        assert rows.count() == 2
        loc('#ctCustom').select_option(value='')
        loc('#ctSearch').fill('t-24')
        assert rows.count() == 2
        loc('#ctSearch').fill('')
        loc('#ctRep').select_option(value='Léa Est')
        click('contactSwitch')
        loc('#ctType').select_option(value='quote')
        assert rows.count() == 2
        loc('#ctRep').select_option(value='Sam Ouest')
        assert rows.count() == 1
        assert 'EX-D102' in rows.first.inner_text()
        loc('#ctType').select_option(value='paper')
        assert 'EX-F102' in rows.first.inner_text()

        click('contactSwitch')
        loc('#ctRep').select_option(value='Léa Est')
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        loc('#ctAll').check()
        click('contactMail')
        loc('#ctTemplate').fill('{inconnu}')
        assert 'inconnu' in loc('#ctError').inner_text()
        loc('#ctTemplate').fill('{client} · {devis} · {facturation} · {livraison} · {reference} <avoine>')
        assert loc('#ctLetters article').count() == 2
        assert not loc('#ctLetters avoine').count()
        with page.expect_download() as downloaded:
            click('contactDownload', '#modal')
        letters = downloaded.value.path().read_text(encoding='utf-8')
        assert letters.count('<article>') == 2 and 'EX-D102' not in letters
        assert 'Siège EX-D101' in letters and 'Livraison EX-D103' in letters
        assert '&lt;avoine&gt;' in letters and '<avoine>' not in letters
        assert not page.evaluate('localStorage.length')

