"""Accord reçu et pagination réelle dans Chromium, sur un devis fictif."""
from datetime import datetime, timezone
import json
import re


def check_paperwork(browser, url, errors, requests):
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

        click('hubStart', '#tourNotice')
        click('hubExample')
        click('template', '#quoteCommands')
        loc('#f-paperHeading').fill('Atelier fictif · Lot A')
        loc('#pageStart').select_option(value='1')
        click('templateSave')
        assert loc('#modal .printTotals').count() == 1
        assert loc('#modal .quotePrintHeader').inner_text() == 'Atelier fictif · Lot A'
        assert loc('#modal .newQuotePage').count() == 1
        loc('#modal .dialogbar [data-act=close]').click()
        pdf = page.pdf(format='A4', margin={k: '12mm' for k in ['left', 'top', 'right', 'bottom']})
        assert len(re.findall(rb'/Type\s*/Page\b', pdf)) == 2

        # La proposition est facultative. Quitter n’émet aucune facture.
        click('transferQuote', '#quoteCommands')
        click('agreement')
        click('agreeSave')
        assert loc('#agreeError').inner_text()
        loc('#f-signedProof').fill('MAIL-001')
        loc('#f-signedCode').fill('4')
        click('agreeSave')
        loc('#quoteWarning').wait_for()
        assert 'état 4' in loc('#quoteWarning').inner_text()
        assert loc('#rows .line [data-field=q]').first.is_disabled()
        page.reload()
        loc('#hubChart').wait_for()
        with page.expect_download() as downloaded:
            click('backup', '#side')
        data = json.loads(downloaded.value.path().read_bytes())
        assert not data['events'] and data['purchases'][0]['method'] == 'email'
        assert data['docs'][0] == data['purchases'][0]['snapshot']
        click('hubCurrent', '#side')
        assert 'état 4' in loc('#quoteWarning').inner_text()
        click('copyQuote', '#side')
        assert loc('#rows .line [data-field=q]').first.is_editable()
