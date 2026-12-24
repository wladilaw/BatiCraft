"""DEV-028 · Contrôler et ajuster la marge du brouillon, puis figer ses prix."""
from datetime import datetime, timezone


def check_quote_pricing(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1040}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def value(selector):
            return ''.join(loc(selector).inner_text().split())

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubExample')
        page.get_by_label('Prix 1.1.1', exact=True).click()
        for name, amount in [('supplies', '100'), ('labour', '60'), ('fees', '15'), ('price', '80')]:
            loc('#f-' + name).fill(amount)
        click('applyPrice')
        assert value('#summary .grand b') == '5547,52€'
        before = page.evaluate('Sales.serialize()')
        click('quotePricing', '#quoteCommands')
        assert loc('.qpPick').count() == 5
        assert 'plinthes' not in loc('#qpPanel').inner_text()
        loc('#qpLosses').click()
        assert loc('.qpPick:checked').count() == 1
        assert value('#qpPrice0-0') == '233,34€'
        assert value('#qpMargin0-0') == '58,34€'
        loc('#qpMode').select_option(value='markup')
        assert value('#qpPrice0-0') == '218,75€'
        assert value('#qpMargin0-0') == '43,75€'
        assert 'Bénéfice sur coût' in loc('#qpSummary').inner_text()
        loc('#qpClear').click()
        loc('#qpBelow').click()
        assert loc('.qpPick[data-item="0-0"]').is_checked()
        assert page.evaluate('Sales.serialize()') == before
        loc('#qpMode').select_option(value='margin')
        loc('#qpLosses').click()
        loc('#qpLot0').check()
        assert loc('.qpPick:checked').count() == 2
        loc('#qpLosses').click()
        loc('#qpConfirm').check()
        loc('#qp-margin').fill('100')
        assert loc('#qpError').inner_text()
        assert not loc('#qpConfirm').is_checked()
        assert loc('#qpApply').is_disabled()
        loc('#qpMode').select_option(value='coefficients')
        assert value('#qpPrice0-0') == '221,00€'
        assert value('#qpMargin0-0') == '46,00€'
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1040})
            assert loc('#qpPanel').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        assert page.evaluate('Sales.serialize()') == before
        loc('#qpConfirm').check()
        loc('#qpApply').click()
        assert value('#summary .grand b') == '5702,62€'
        loc('#undo').click()
        assert page.evaluate('Sales.serialize()') == before
        loc('#redo').click()
        assert value('#summary .grand b') == '5702,62€'
        click('preview', '#quoteCommands')
        assert 'Revient' not in loc('#modal').inner_text()
        assert 'Marge' not in loc('#modal').inner_text()
        click('close', '#modal .dialogbar')
        click('transferQuote', '#quoteCommands')
        click('confirmSale')
        click('sourceQuote', '#sales')
        stored = page.evaluate('Sales.serialize()')
        click('quotePricing', '#quoteCommands')
        assert loc('#qpApply').count() == 0
        assert loc('#qpPanel [data-act=reviseQuote]').is_visible()
        loc('#qpAll').click()
        click('close', '#modal .dialogbar')
        assert page.evaluate('Sales.serialize()') == stored
