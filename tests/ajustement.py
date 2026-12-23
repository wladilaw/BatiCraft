"""Tester les étapes de l'ajustement des prix dans l'éditeur de devis."""

from datetime import datetime, timezone


def check_adjust(browser, url, errors, requests):
    """DEV-017 à 019 sur une tranche de 100 €, avec annulation."""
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

        def field(b, name):
            return loc(f'.line[data-a="0"][data-b="{b}"] [data-field="{name}"]')

        def adjust():
            loc('#quoteCommands [data-act=adjust]').click()
            loc('#adjustScope').select_option(index=1)

        def apply():
            loc('#modal [data-act=adjustApply]').click()
            assert not loc('#modal').is_visible()

        field(0, 'q').fill('1')
        field(0, 'price').fill('100')
        field(1, 'price').fill('0')
        neighbour = loc('#group1').inner_text()
        assert loc('#group0').inner_text() == '100,00'
        adjust()
        loc('#adjustMode').select_option(value='net')
        loc('#adjustTarget').fill('120')
        assert loc('#adjustCoefficient').inner_text() == '1,20'
        loc('#adjustPost').fill('10')
        # Le locator Playwright renvoie l'état du select pour une option.
        # Tester la pseudo-classe native et la saisie effective du montant.
        assert loc('#adjustMode option[value=net]').evaluate("el => el.matches(':disabled')")
        assert loc('#adjustTarget').is_disabled()
        assert loc('#adjustRestriction').is_visible()
        loc('#adjustMode').select_option(value='total')
        loc('#adjustTarget').fill('100')
        loc('#adjustCash').fill('2')
        assert loc('#adjustFinal').inner_text() == '90,00 €'
        loc('#adjustGrant').check()
        assert loc('#adjustFinal').inner_text() == '88,20 €'
        apply()
        assert field(0, 'price').input_value() == '88,20'
        assert loc('#group0').inner_text() == '88,20'
        assert loc('#group1').inner_text() == neighbour
        loc('#undo').click()
        assert field(0, 'price').input_value() == '100'

        field(0, 'disc').fill('10')
        adjust()
        loc('#adjustFactor').fill('1,2')
        loc('#adjustFee').fill('10')
        assert loc('#adjustFinal').inner_text() == '117,00 €'
        assert '118,00 €' in loc('#adjustSummary').inner_text()
        apply()
        assert field(0, 'price').input_value() == '130,00'
        assert field(0, 'disc').input_value() == '10'
        assert loc('#group0').inner_text() == '117,00'
        assert loc('#group1').inner_text() == neighbour
