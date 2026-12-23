"""Les coûts et les pointages restent liés au devis et au journal après rechargement."""

from datetime import datetime, timezone
import json


def check_portfolio(browser, url, errors, requests):
    """CHA-001, CHA-003 et MOB-001 sur un dossier local vierge."""
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 3, 5, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').click()

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def archive():
            with page.expect_download() as downloaded:
                click('backup', '#side')
            return json.loads(downloaded.value.path().read_bytes())

        click('hubStart', '#tourNotice')
        click('hubExample')
        click('hubSite', '#quoteCommands')
        assert loc('#siteBudget').input_value() == '3991,60'
        assert not loc('#siteBudget').is_editable()
        click('siteCreate')
        assert 'Confirmez' in loc('#siteError').inner_text()
        loc('#siteFreeze').check()
        click('siteCreate')
        assert compact('#siteCost') == '0,00€'

        # Contrôler une erreur de saisie puis la correction d'une consommation.
        click('siteAdd', '#siteDetail')
        loc('#siteFromQuote').select_option(value='0')
        assert loc('#siteLabel').input_value().startswith('Protection des sols')
        assert loc('#sitePrice').input_value() == ''
        loc('#siteLabel').fill('Panneaux <essai>')
        loc('#siteUnit').fill('lot')
        loc('#siteQty').fill('4')
        loc('#sitePrice').fill('0')
        click('siteSave')
        assert 'prix' in loc('#siteError').inner_text()
        loc('#sitePrice').fill('1000')
        click('siteSave')
        assert compact('#siteCost') == '4000,00€'
        assert 'Dépassementde8,40€' in compact('#siteGap')
        assert 'Panneaux <essai>' in loc('#siteDetail').inner_text()
        click('siteEdit', '#siteDetail')
        loc('#sitePrice').fill('1025')
        click('siteSave')
        assert compact('#siteCost') == '4100,00€'
        assert loc('#siteDetail [data-act=siteEdit]').count() == 1

        # Déplacer une intervention sans doubler le coût et refuser le chevauchement.
        click('planNew', '#siteDetail')
        loc('#planPerson').fill('Léa')
        loc('#planTask').fill('Pose')
        loc('#planMinutes').fill('420')
        loc('#planRate').fill('20')
        click('planSave')
        assert 'Prévu' in loc('.planCard').inner_text()
        click('planNew', '#sales')
        loc('#planPerson').fill('Léa')
        loc('#planTask').fill('Reprise')
        loc('#planRate').fill('30')
        click('planSave')
        assert 'Conflit' in loc('#planError').inner_text()
        page.keyboard.press('Escape')
        click('planEdit', '#sales')
        loc('#planDate').fill('2026-03-06')
        loc('#planDone').check()
        click('planSave')
        assert 'Pointage futur' in loc('#planError').inner_text()
        page.clock.set_fixed_time(datetime(2026, 3, 6, 12, tzinfo=timezone.utc))
        click('planSave')
        assert loc('.planCard').count() == 1
        assert 'Pointé' in loc('td[data-date="2026-03-06"] .planCard').inner_text()
        loc('#planGroup').select_option(value='site')
        assert '140,00€' in compact('.planSums')
        click('siteOpen', '.planGrid')
        assert compact('#siteCost') == '4240,00€'
        assert 'Dépassementde248,40€' in compact('#siteGap')

        # Une facture reste possible après le gel du devis pour le suivi des coûts.
        click('transferIndex', '#siteDetail')
        click('confirmSale')
        loc('#invoiceBalance').wait_for()
        before = archive()
        assert before['format'] == 'BatiCraft/Dossier-7'
        assert len(before['docs']) == len(before['sites']) == len(before['slots']) == 1
        assert before['sites'][0]['budget'] == '399160'
        assert before['sites'][0]['expenses'][0]['price'] == '102500'
        assert before['slots'][0]['done'] and before['slots'][0]['date'] == '2026-03-06'
        assert before['events'][0]['quote'] == before['sites'][0]['ref'] == before['slots'][0]['ref']

        page.reload()
        loc('#hubChart').wait_for()
        assert archive() == before
        click('sites', '#side')
        loc('#siteFilter').select_option(value='over')
        click('siteOpen', '#siteResults')
        assert compact('#siteCost') == '4240,00€'
        assert '5619,02€' in compact('#siteDetail .siteStats')
        click('siteToggle', '#siteDetail')
        click('siteConfirm')
        assert loc('#siteDetail [data-act=siteAdd]').count() == 0
        click('siteToggle', '#siteDetail')
        click('siteConfirm')
        assert loc('#siteDetail [data-act=siteAdd]').is_visible()
        click('hubQuote', '#siteDetail')
        assert loc('#quoteWarning').is_visible()
        assert page.get_by_label('Prix HT 1.1.1', exact=True).is_disabled()
