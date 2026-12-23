"""Modifier le découpage du devis sans altérer les postes ni doubler les montants."""

from datetime import datetime, timezone
import json


def check_sections(browser, url, errors, requests):
    """DEV-003, DEV-013, DEV-014 et DEV-016 depuis le devis de démonstration."""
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

        def value(selector):
            return int(''.join(c for c in loc(selector).inner_text() if c.isdigit()))

        def start(kind='branch', index=0):
            loc('#lines [data-act=sectionTree]').click()
            loc(f'#sectionNodes [data-kind="{kind}"][data-start="{index}"]').first.click()

        def action(op):
            loc('#sectionAction').select_option(value=op)

        def apply():
            loc('#modal [data-act=sectionApply]').click()
            assert not loc('#modal').is_visible()

        def discount(a, b):
            return loc(f'.line[data-a="{a}"][data-b="{b}"] [data-field=disc]').input_value()

        initial = value('#group-1')
        third = value('#group2')
        start('lot')
        action('wrap')
        loc('#sectionName').fill('Préparation et peinture')
        loc('#sectionUntil').select_option(index=1)
        apply()
        assert value('#group-1') == initial
        with page.expect_download() as downloaded:
            page.keyboard.press('Control+s')
        groups = json.loads(downloaded.value.path().read_bytes())['doc']['groups']
        assert groups[0]['path'] == groups[1]['path'] == ['Préparation et peinture']
        assert 'path' not in groups[2]

        start()
        action('discount')
        loc('#sectionDiscount').fill('100,01')
        loc('[data-act=sectionApply]').click()
        assert 'remise' in loc('#sectionError').inner_text()
        loc('#sectionDiscount').fill('10')
        apply()
        assert discount(0, 0) == discount(1, 1) == '10'
        assert discount(2, 0) == '0'
        assert value('#group2') == third
        assert value('#group-1') < initial
        loc('#undo').click()
        assert value('#group-1') == initial
        assert discount(1, 1) == '5'

        start()
        action('delete')
        loc('[data-act=sectionApply]').click()
        assert 'Confirmez' in loc('#sectionError').inner_text()
        loc('#sectionConfirm').check()
        apply()
        assert value('#group-1') == third
        assert loc('.line').count() == 2
        loc('#undo').click()
        assert value('#group-1') == initial
        assert loc('.line').count() == 6

        start()
        action('move')
        loc('#sectionPlacement').select_option(value='after')
        loc('#sectionDestination').select_option(index=0)
        apply()
        assert value('#group0') == third
        assert value('#group-1') == initial
        start('branch', 1)
        action('unwrap')
        apply()
        assert value('#group-1') == initial
        assert loc('.line').count() == 6
        start('lot', 0)
        assert loc('#sectionNodes [data-kind=branch]').count() == 0
