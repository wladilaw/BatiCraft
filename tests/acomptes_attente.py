"""ACO-001. Acompte en attente, correction sans avoir, reprise et conversion unique."""
from datetime import datetime, timezone
import json


def check_advances(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def snapshot():
            return page.evaluate('JSON.parse(localStorage.getItem("baticraft.dossier.2"))')

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def click(action):
            loc(f'#modal [data-act="{action}"]').first.click()

        def create(amount):
            click('advCreate')
            loc('#advAmount').fill(amount)
            loc('#advMemo').fill('Reçu <fictif>')
            loc('#advSave').click()
            loc('#advRows').wait_for()

        page.goto(url)
        loc('#hubChart').wait_for()
        loc('[data-act=hubStart]').click()
        loc('[data-act=hubExample]').click()
        loc('#advanceButton').click()
        create('300,25')
        assert '5318,77€' in compact('.advStats')
        assert not loc('#advRows fictif').count()
        data = snapshot()
        assert data['format'] == 'BatiCraft/Dossier-9' and not data['events']
        assert data['purchases'][-1]['data']['amount'] == '30025'

        click('advEdit')
        loc('#advAmount').fill('0')
        loc('#advSave').click()
        assert 'positif' in loc('#advError').inner_text()
        loc('#advAmount').fill('450')
        loc('#advSave').click()
        assert '5169,02€' in compact('.advStats')
        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1024})
            assert loc('#advRows').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        click('close')
        assert not loc('#quoteWarning').is_visible()
        assert loc('[aria-label="Quantité 1.1.1"]').is_enabled()

        # Le brouillon ne déclenche ni verrouillage ni déduction implicite.
        loc('#transferButton').click()
        assert 'préparations' in loc('#salesError').inner_text()
        loc('#advSeparate').check()
        assert '5619,02€' in compact('#saleReview .grand')
        click('close')
        loc('#advanceButton').click()
        click('advRemove')
        click('advDrop')
        assert not snapshot()['events']
        assert snapshot()['purchases'][-1]['op'] == 'dropDeposit'
        click('close')
        loc('#transferButton').click()
        loc('#saleKind').select_option(value='deposit')
        loc('#depositAmount').fill('200')
        loc('#depositMemo').fill('Virement à confirmer')
        click('advKeep')
        assert loc('#advAmount').input_value() == '200'
        assert loc('#advMemo').input_value() == 'Virement à confirmer'
        loc('#advSave').click()
        loc('#advRows').wait_for()
        click('close')
        with page.expect_download() as downloaded:
            loc('#side [data-act=backup]').click()
        saved = json.loads(downloaded.value.path().read_bytes())
        assert not saved['events']
        assert [x['op'] for x in saved['purchases']] == [
            'preDeposit', 'preDeposit', 'dropDeposit', 'preDeposit']

        # Retour par la barre latérale sur le dossier enregistré en local.
        page.reload()
        loc('#hubChart').wait_for()
        loc('#advanceDirectory').click()
        assert loc('#advRows [data-plan]').count() == 1
        click('advTransfer')
        assert loc('#depositAmount').input_value() == '200,00'
        click('confirmSale')
        assert not snapshot()['events']
        loc('#advReceived').check()
        click('confirmSale')
        loc('#sales [data-act=continueSale]').wait_for()
        issued = snapshot()['events']
        assert len(issued) == 1 and issued[0]['op'] == 'deposit'
        assert issued[0]['preDeposit'] == saved['purchases'][-1]['ref']
        loc('#sales [data-act=continueSale]').click()
        assert '5419,02€' in compact('#saleReview .grand')
        click('confirmSale')
        assert '5419,02€' in compact('#invoiceBalance')
        assert [e['op'] for e in snapshot()['events']] == ['deposit', 'invoice']
        page.reload()
        loc('#hubChart').wait_for()
        loc('#advanceDirectory').click()
        assert not loc('#advRows [data-act=advTransfer]').count()
        click('advHistory')
        assert loc('#advRows [data-plan]').count() == 2
        assert 'Annulée sans émission' in loc('#advRows').inner_text()
        assert issued[0]['ref'] in loc('#advRows').inner_text()
