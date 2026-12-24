"""MV-001 · Calculer un retrait par taux ou quantité puis vérifier le montant sauvegardé."""
from datetime import datetime, timezone


def check_quote_allowances(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1050}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        loc = page.locator

        def click(action, scope='#variants'):
            loc(f'{scope} [data-act="{action}"]').click()

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubBlank', '#modal')
        loc('#f-title').fill('Reprise des couvertines')
        loc('#f-client').fill('Camille Exemple')
        loc('#f-business').fill('Entreprise fictive')
        click('submit', '#modal')
        loc('[data-view=variants]').click()
        click('varExample')
        loc('#varSave').click()
        click('varDeduct', '#varDeductions .varHead')
        loc('#varMode').select_option('percent')
        loc('#varPercent').fill('100')
        assert loc('#varSave').is_disabled()
        loc('#varPercent').fill('10')
        assert '10 %' in loc('#varReason').input_value()
        assert '−238,00€' in compact('#varCalc')
        assert '2570,40€' in compact('#varCalc')
        loc('#varSave').click()
        click('varDeduct', '#varDeductions .varHead')
        loc('#varMode').select_option('post')
        source = loc('#varPost option').filter(has_text='Couvertines en béton').get_attribute('value')
        loc('#varPost').select_option(source)
        assert loc('#varRate').is_disabled()
        assert '−432,00€' in compact('#varCalc')
        assert '−238,00€' in compact('#varPriorList')
        assert loc('#varSave').is_disabled()
        loc('#varChecked').check()
        assert loc('#varSave').is_enabled()
        loc('#varPostQty').fill('10,001')
        assert loc('#varSave').is_disabled()
        loc('#varPostQty').fill('2')
        assert not loc('#varChecked').is_checked()
        assert loc('#varSave').is_disabled()
        assert 'Couvertines en béton' in loc('#varReason').input_value()
        loc('#varReason').fill('Pose partielle à la demande du client')
        loc('#varPostQty').fill('2,5')
        assert '−108,00€' in compact('#varCalc')
        assert '−21,60€' in compact('#varCalc')
        assert '2440,80€' in compact('#varCalc')
        loc('#varChecked').check()
        for width in (390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1050})
            assert loc('#varForm').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
        loc('#varSave').click()
        loc('[data-view=lines]').click()
        loc('#undo').click()
        assert compact('#summary .grand b') == '2570,40€'
        loc('#redo').click()
        assert compact('#summary .grand b') == '2440,80€'
        page.reload()
        loc('#hubChart').wait_for()
        click('hubCurrent', '#side')
        assert page.evaluate('doc.deductions[1]') == {
            'reason': 'Pose partielle à la demande du client', 'rate': '20', 'amount': '10800'
        }
        assert page.evaluate('doc.groups.at(-1).rows[1].q') == '10'
        loc('[data-view=variants]').click()
        click('varDeduct', '#varDeductions .varHead')
        loc('#varMode').select_option('post')
        loc('#varPost').select_option(source)
        assert loc('#varPriorList li').count() == 2
        assert 'Pose partielle' in loc('#varPriorList').inner_text()
        assert loc('#varSave').is_disabled()
        loc('#varChecked').check()
        loc('#varPost').select_option(index=0)
        assert not loc('#varChecked').is_checked()
        assert loc('#varSave').is_disabled()
        loc('#varMode').select_option('target')
        loc('#varTarget').fill('2440,77')
        assert loc('#varSave').is_disabled()
        assert '2440,78€' in compact('#varSuggestions button:first-child')
        assert '2440,76€' in compact('#varSuggestions button:last-child')
        loc('#varSuggestions button:last-child').click()
        assert loc('#varTarget').input_value() == '2440,76'
        assert loc('#varSave').is_enabled()
        assert page.evaluate('doc.deductions.length') == 2
        loc('#varTarget').fill('2320,80')
        assert '−100,00€' in compact('#varCalc')
        loc('#varSave').click()
        loc('[data-view=lines]').click()
        assert compact('#summary .grand b') == '2320,80€'
        loc('#undo').click()
        assert compact('#summary .grand b') == '2440,80€'
