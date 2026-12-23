"""Dossier mensuel, justificatif fictif, ventilation et reprise en contexte hors ligne."""
import csv
from datetime import datetime, timezone
from decimal import Decimal
from io import BytesIO, StringIO
from pathlib import Path
from zipfile import ZipFile


def check_cabinet(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator
        page.goto(url)
        loc('#hubChart').wait_for()

        def click(action, scope='#sales'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def tab(key):
            loc(f'[data-act=cabTab][data-key="{key}"]').click()

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def fit():
            for width in (960, 390, 320, 1440):
                page.set_viewport_size({'width': width, 'height': 1024})
                assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width

        def archive(proof):
            click('cabPack')
            assert not loc('#cabInclude').is_checked()
            if proof:
                loc('#cabInclude').check()
            with page.expect_download() as downloaded:
                click('cabZip', '#modal')
            return ZipFile(BytesIO(downloaded.value.path().read_bytes()))

        click('cabinet', '#side')
        assert loc('#cabMonth').input_value() == '2026-12'
        assert '24150,00€' in compact('.cabMetrics')
        assert loc('#cabResults tbody tr').count() == 3
        fit()
        click('cabProfile')
        loc('#cab-name').fill('Cabinet Démo')
        loc('#cab-folder').fill('BT-001')
        loc('#cab-bank').fill('411000')
        click('cabSaveProfile', '#modal')
        assert 'déjà utilisé' in loc('#cabDialogError').inner_text()
        loc('#cab-bank').fill('512100')
        click('cabSaveProfile', '#modal')
        click('payables', '#side')
        click('cabBuy')
        loc('#cabTax').fill('65,52')
        assert '393,12€' in compact('#cabGross')
        loc('#cabState').select_option(value='ready')
        click('cabSaveReview', '#modal')
        assert 'Joignez' in loc('#cabDialogError').inner_text()
        data = b'%PDF-1.4\n% Justificatif fictif\n%%EOF\n'
        loc('#cabFile').set_input_files({'name': 'piece.pdf', 'mimeType': 'application/pdf', 'buffer': data})
        click('cabSaveReview', '#modal')
        loc('#modal').wait_for(state='hidden')
        assert '393,12€' in compact('#cabResults')
        loc('[data-act=cabReview][data-key=sale-EX-F101]').first.click()
        loc('#cabState').select_option(value='ask')
        loc('#cabMemo').fill('Confirmer le compte de travaux')
        click('cabSaveReview', '#modal')
        loc('#modal').wait_for(state='hidden')
        assert 'Question au cabinet' in loc('#cabResults').inner_text()
        assert '1/3' in compact('.cabMetrics')
        page.mouse.move(1, 1)
        loc('#toast').wait_for(state='hidden', timeout=7000)
        page.screenshot(path=Path(__file__).resolve().parents[1] / 'target' / 'cabinet.png', full_page=True)
        tab('entries')
        assert '512100' in loc('#cabResults').inner_text()
        loc('#cabFilter').select_option(value='AC')
        assert loc('#cabResults tbody tr').count() == 3
        assert '393,12€' in compact('#cabResults')
        fit()
        tab('aged')
        assert '24550,35€' in compact('.cabMetrics')
        assert '227,60€' in compact('.cabMetrics')
        fit()
        tab('pieces')
        loc('#cabSearch').fill('introuvable')
        assert loc('#cabResults tbody tr').count() == 0
        with archive(False) as z:
            assert z.testzip() is None and len(z.namelist()) == 6
        with archive(True) as z:
            assert z.testzip() is None
            proof = [name for name in z.namelist() if name.startswith('Justificatifs/')]
            assert len(proof) == 1 and z.read(proof[0]) == data
            register = z.read('Pieces.csv').decode('utf-8-sig')
            assert 'EX-F101' in register and 'EX-F102' not in register and proof[0] in register
            assert 'Confirmer le compte de travaux' in register
            lines = z.read('Propositions.csv').decode('utf-8-sig')
            entries = list(csv.DictReader(StringIO(lines), delimiter=';'))
            debit, credit = (
                sum(Decimal(r[key].replace(',', '.')) for r in entries)
                for key in ('Débit EUR', 'Crédit EUR')
            )
            assert debit == credit == Decimal('41497.37'), (debit, credit)
        click('cabMonthStep')
        assert loc('#cabMonth').input_value() == '2026-11'
        assert 'EX-F102' in loc('#cabResults').inner_text()
        assert 'FA-001' not in loc('#cabResults').inner_text()
        with page.expect_download() as downloaded:
            click('backup', '#side')
        saved = downloaded.value.path().read_bytes()
        page.reload()
        loc('#hubChart').wait_for()
        loc('#loadfile').set_input_files({'name': 'cabinet.json', 'mimeType': 'application/json', 'buffer': saved})
        click('hubRestore', '#modal')
        loc('#tourNotice').wait_for(state='hidden')
        page.reload()
        loc('#hubChart').wait_for()
        click('cabinet', '#side')
        assert 'Cabinet Démo' in loc('.hubHeading').inner_text()
        assert '1/3' in compact('.cabMetrics')
        assert 'Justificatif joint' in loc('#cabResults').inner_text()
        click('cabPack')
        page.evaluate("localStorage.setItem('baticraft.dossier.2', '{}')")
        click('cabZip', '#modal')
        assert 'autre onglet' in loc('#cabDialogError').inner_text()
