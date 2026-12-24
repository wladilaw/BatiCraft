"""MV-002 · Acompte élevé, arrondi TTC et plafond du solde après retenue."""
from datetime import datetime, timezone
import json


def example():
    row = dict(ref='MUR', name='Mur de clôture', q='10', unit='ml', disc='0', price='100',
               tax='20', option=False, hidden=False)
    quote = dict(ref='D1', date='2026-09-10', title='Clôture', site='Cour', image='', notes='',
                 client='Camille Exemple', business='Entreprise fictive',
                 groups=[dict(name='Maçonnerie', option=False, rows=[row])])
    deposit = dict(op='deposit', quote='D1', party='CLI-01', ref='AC1', amount='108000',
                   date='2026-10-12', cashed='2026-10-12', mode='Virement', memo='')
    first = dict(op='progress', quote='D1', party='CLI-01', ref='S1', count=1,
                 date='2026-11-30', first='2026-11-30', bps=4000,
                 policy='proportional', depositBasis='gross')
    return dict(format='BatiCraft/Dossier-9', purchases=[], sites=[], slots=[],
                docs=[quote], events=[deposit, first])


def check_allowance_cap(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1050}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        loc = page.locator

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def saved():
            return page.evaluate('JSON.parse(Sales.serialize())')

        page.goto(url)
        loc('#hubChart').wait_for()
        loc('#tourNotice [data-act="hubStart"]').click()
        loc('#loadfile').set_input_files({
            'name': 'devis.json', 'mimeType': 'application/json', 'buffer': json.dumps(example()).encode()
        })
        loc('#modal [data-act="hubRestore"]').click()
        page.evaluate("Sales.detail('S1')")
        loc('#sales [data-act=continueSale]').click()
        loc('#mvApply').check()
        loc('#mvReason').fill('Reprise des finitions')
        assert '60,00€HT' in compact('#mvCap') and '648,00€' in compact('#mvCap')
        loc('#mvAmount').fill('100')
        assert '48,00€' in compact('#mvCompare')
        assert loc('#salesError').inner_text()
        loc('#modal [data-act=confirmSale]').click()
        assert saved()['events'] == example()['events']
        loc('#mvMode').select_option('net')
        loc('#mvAmount').fill('73')
        assert 'inférieure' in loc('#salesError').inner_text()
        loc('#modal [data-act=confirmSale]').click()
        assert saved()['events'] == example()['events']
        loc('#mvAmount').fill('36')
        assert '−30,00€' in compact('#mvCompare')
        assert '36,00€' in compact('#saleReview .grand')
        loc('#mvMode').select_option('percent')
        loc('#mvAmount').fill('5')
        assert '−30,00€' in compact('#mvCompare')
        assert '36,00€' in compact('#saleReview .grand')
        loc('#mvMode').select_option('ttc')
        loc('#mvAmount').fill('0,03')
        assert 'centime' in loc('#salesError').inner_text()
        assert '0,02€' in compact('#mvNear')
        loc('#mvNear').click()
        assert loc('#mvAmount').input_value() == '0,02'
        loc('#retentionRate').fill('5')
        loc('#dueCount').select_option('2')
        assert '31,56€HT' in compact('#mvCap')
        loc('#mvUseMax').click()
        assert loc('#mvAmount').input_value() == '31,56'
        assert '0,02€' in compact('#saleReview .grand')
        loc('#mvMode').select_option('net')
        loc('#mvAmount').fill('0,02')
        assert '−31,56€' in compact('#mvCompare')
        assert '−34,11€' in compact('#mvCompare')
        loc('#retentionRate').fill('0')
        loc('#mvMode').select_option('ttc')
        loc('#dueCount').select_option('12')
        loc('#mvAmount').fill('71,97')
        assert '71,88€' in compact('#mvNear')
        loc('#mvNear').click()
        assert '0,12€' in compact('#saleReview .grand')
        assert not loc('#salesError').inner_text()
        loc('#mvMode').select_option('ttc')
        loc('#mvAmount').fill('72')
        assert '−60,00€' in compact('#mvCompare') and '−72,00€' in compact('#mvCompare')
        assert compact('#saleReview .grand').endswith('0,00€')
        loc('#mvMode').select_option('net')
        loc('#mvAmount').fill('0,03')
        assert 'centime' in loc('#salesError').inner_text()
        assert '0,12€' in compact('#mvTargets button:first-child')
        assert '0,00€' in compact('#mvTargets button:last-child')
        assert saved()['events'] == example()['events']
        loc('#mvTargets button:last-child').click()
        assert loc('#mvAmount').input_value() == '0,00'
        assert '−60,00€' in compact('#mvCompare')
        assert compact('#saleReview .grand').endswith('0,00€')
        loc('#modal [data-act=confirmSale]').click()
        after = saved()
        assert after['events'][:-1] == example()['events']
        assert after['events'][-1]['deduction'] == dict(rate='20', reason='Reprise des finitions', amount='6000')
        assert after['docs'] == example()['docs']
        page.reload()
        loc('#hubChart').wait_for()
        assert saved() == after
