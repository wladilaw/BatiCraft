"""GL-004. Contrôle hors ligne du brouillon et d’un fichier d’essai, sans import."""

from datetime import datetime, timezone
from decimal import Decimal


def check_fec(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator
        loc('#hubChart').wait_for()
        loc('#side [data-act=general]').click()
        loc('#glTabs [data-gl=fec]').click()
        loc('#fcGrid tbody tr').first.wait_for()
        assert 'ne pas transmettre au fisc' in loc('.fcNotice').inner_text()
        assert loc('#fcGrid thead th').count() == 18
        assert loc('#fcPrev').is_disabled()
        if loc('#fcNext').is_enabled():
            loc('#fcNext').click()
            assert 'Lignes 36' in loc('#fcPage').inner_text()
            loc('#fcPrev').click()
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        with page.expect_download() as downloaded:
            loc('#fcDownload').click()
        assert downloaded.value.suggested_filename == 'BatiCraft-BROUILLON-2026-01-01_2026-12-31.txt'
        draft = downloaded.value.path().read_bytes()
        header, *rows = [line.split('\t') for line in draft.decode('utf-8-sig').splitlines()]
        assert len(rows) >= 2 and len(header) == 18
        assert all(len(row) == 18 and not row[2] and not row[15] for row in rows)
        assert any(row[0] == 'VE' and row[3] == row[9] for row in rows)
        assert sum(Decimal(row[11].replace(',', '.')) - Decimal(row[12].replace(',', '.'))
                   for row in rows) == 0
        assert loc('#fcGrid tbody tr').first.locator('td').all_text_contents() == [
            v or '—' for v in rows[0]
        ]

        def review(data, expected):
            loc('#fcFile').set_input_files({'name': 'essai.txt', 'mimeType': 'text/plain', 'buffer': data})
            loc('#fcStatus').filter(has_text=expected).wait_for()

        review(draft, 'Date de validation')
        review(b'journal\tdebit\tcredit\n', 'En-tête inattendu')
        review(b'\xff', 'Fichier illisible')
        example = ('|'.join(header) + '\n'
                   'OD|Opérations diverses|1|20260301|512000|Banque|||OD1|20260301|Test|0,00|10,00|||20260302||\n'
                   'OD|Opérations diverses|1|20260301|627000|Frais|||OD1|20260301|Test|10,00|0,00|||20260302||\n')
        review(example.encode(), 'Aucune anomalie')
        bad = example.replace('OD1', '<em>OD1</em>').replace('10,00|0,00', '10,01|0,00')
        review(bad.encode(), 'déséquilibrée')
        assert '<em>OD1</em>' in loc('#fcStatus').inner_text()
        assert not loc('#fcStatus em').count()
        assert not page.evaluate('localStorage.length')
        loc('#fcGrid [data-fc-account]').first.click()
        loc('#fcGrid').wait_for(state='detached')
