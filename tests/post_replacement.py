"""FAC-013 · Remplacement d’une finition après une première situation."""
from datetime import datetime, timezone
import json


def example():
    variant = dict(ref='TUI', name='Couvertines en tuiles', q='10', unit='ml', disc='0', price='80',
                   tax='20', supplies='', labour='', fees='')
    row = dict(ref='BET', name='Couvertines en béton', q='10', unit='ml', disc='0', price='100',
               tax='20', option=False, hidden=False, variants=[variant])
    quote = dict(ref='D1', date='2026-09-10', title='Clôture', site='Cour', image='', notes='',
                 client='Camille Exemple', business='Entreprise fictive',
                 groups=[dict(name='Maçonnerie', option=False, rows=[row])])
    first = dict(op='progress', quote='D1', party='CLI-01', ref='S1', count=1,
                 date='2026-11-30', first='2026-11-30', bps=4000)
    return dict(format='BatiCraft/Dossier-9', purchases=[], sites=[], slots=[], docs=[quote], events=[first])


def check_post_replacement(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1100}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        loc = page.locator

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def swap():
            loc('#slSwap').click()
            assert not loc('#adTax option[value="0"]').count()
            loc('#adChoice').select_option('0')
            assert loc('#adQty').input_value() == '6'
            assert '−600,00€' in compact('#adSwapPreview')
            assert '−144,00€' in compact('#adSwapPreview')
            loc('#adRate').fill('50')
            loc('#adProof').fill('ACCORD-PRIVE')
            loc('#adInsert').click()
            assert loc('#adError').inner_text()
            loc('#adApproved').fill('2026-12-23')
            paper = page.evaluate("document.getElementById('adEditor').project()")
            assert 'ACCORD-PRIVE' not in paper
            assert 'Couvertines en tuiles' in paper and 'Couvertines en béton' in paper
            loc('#adInsert').click()
            assert loc('#slRate0').is_disabled() and loc('#slRate1').is_disabled()
            assert '288,00€' in compact('#saleReview .grand')

        page.goto(url)
        loc('#hubChart').wait_for()
        loc('#tourNotice [data-act="hubStart"]').click()
        loc('#loadfile').set_input_files({
            'name': 'devis.json', 'mimeType': 'application/json', 'buffer': json.dumps(example()).encode()
        })
        loc('#modal [data-act="hubRestore"]').click()
        page.evaluate("Sales.detail('S1')")
        loc('#sales [data-act=continueSale]').click()
        loc('#slMode').check()
        loc('#slRate0').fill('65')
        swap()
        loc('#adRevise0').click()
        assert loc('#adQty').input_value() == '6'
        assert loc('#adProof').input_value() == 'ACCORD-PRIVE'
        loc('#adPrice').fill('90')
        assert loc('#adProof').input_value() == ''
        loc('#adCancel').click()
        assert '288,00€' in compact('#saleReview .grand')
        loc('#adRevise0').click()
        assert loc('#adPrice').input_value() == '80'
        loc('#adPrice').fill('90')
        loc('#adProof').fill('NOUVEL-ACCORD')
        loc('#adApproved').fill('2026-12-23')
        loc('#adInsert').click()
        assert '324,00€' in compact('#saleReview .grand')
        assert len(page.evaluate("JSON.parse(Sales.serialize())")['events']) == 1
        loc('#slTarget').fill('30')
        loc('#slAll').click()
        assert loc('#slRate0').input_value() == loc('#slRate1').input_value() == '100'
        assert loc('#slRate2').input_value() == '30'
        loc('#adUndo0').click()
        assert loc('#slRate0').input_value() == '65' and loc('#slRate0').is_enabled()
        assert not loc('#slRate1').count()
        swap()
        loc('#modal [data-act=confirmSale]').click()
        saved = page.evaluate("JSON.parse(Sales.serialize())")
        assert saved['events'][0] == example()['events'][0]
        assert saved['events'][1]['lineBps'] == [10000, 10000, 5000]
        minus, new = saved['events'][1]['extras']
        assert minus['reduction'] and minus['price'] == '600,00'
        assert new['price'] == '80' and minus['proof'] == new['proof'] == 'ACCORD-PRIVE'
        assert saved['docs'] == example()['docs']
        page.reload()
        loc('#hubChart').wait_for()
        assert page.evaluate("JSON.parse(Sales.serialize())") == saved
