"""FAC-013 · Reporter un retrait depuis un complément déjà facturé en partie."""
from datetime import datetime, timezone
import json


def example():
    row = dict(ref='MUR', name='Mur de clôture', q='10', unit='ml', disc='0', price='100',
               tax='20', option=False, hidden=False)
    quote = dict(ref='D1', date='2026-09-10', title='Clôture', site='Cour', image='', notes='',
                 client='Camille Exemple', business='Entreprise fictive',
                 groups=[dict(name='Maçonnerie', option=False, rows=[row])])
    extra = dict(ref='AVT-01', name='Piliers <acier>', q='2', unit='u', price='250',
                 tax='10', approved='2026-11-29', proof='ACCORD-PRIVE')
    first = dict(op='progress', quote='D1', party='CLI-01', ref='S1', count=1,
                 date='2026-11-30', first='2026-11-30', bps=3333, lineBps=[4000, 2000], extras=[extra])
    return dict(format='BatiCraft/Dossier-11', purchases=[], sites=[], slots=[], docs=[quote], events=[first])


def check_reduction_source(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1100}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        loc('#loadfile').set_input_files({
            'name': 'devis.json', 'mimeType': 'application/json', 'buffer': json.dumps(example()).encode()
        })
        click('hubRestore')
        page.evaluate("Sales.detail('S1')")
        click('continueSale', '#sales')
        loc('#slRate0').fill('60')
        loc('#slRate1').fill('80')
        loc('#slAdd').click()
        loc('#adKind').select_option('reduction')
        loc('#adSource').select_option('1')
        assert '400,00€' in compact('#adSourceInfo')
        loc('#adFraction').fill('101')
        assert loc('#adUse').is_disabled()
        loc('#adFraction').fill('50')
        loc('#adProof').fill('ACCORD-ANTERIEUR')
        loc('#adUse').click()
        assert loc('#adPrice').input_value() == '200,00'
        assert loc('#adUnit').input_value() == 'forfait' and loc('#adTax').input_value() == '10'
        assert loc('#adProof').input_value() == ''
        assert loc('#adName').input_value() == 'Retrait · Piliers <acier>'
        loc('#adName').fill('Retrait d’un parement')
        loc('#adApproved').fill('2026-12-23')
        loc('#adProof').fill('ACCORD-RETRAIT')
        loc('#adInsert').click()
        assert '350,00€' in compact('#saleReview')
        loc('#slAdd').click()
        loc('#adKind').select_option('reduction')
        loc('#adSource').select_option('1')
        assert 'Déjàreporté200,00€' in compact('#adSourceInfo')
        loc('#adUse').click()
        assert loc('#adPrice').input_value() == '200,00'
        loc('#adCancel').click()
        assert '350,00€' in compact('#saleReview')
        click('confirmSale')
        saved = page.evaluate('JSON.parse(Sales.serialize())')
        assert saved['events'][0] == example()['events'][0]
        assert saved['events'][1]['lineBps'] == [6000, 8000, 10000]
        changes = saved['events'][1]['extras']
        assert len(changes) == 1 and changes[0]['name'] == 'Retrait d’un parement'
        assert set(changes[0]) == set(example()['events'][0]['extras'][0]) | {'reduction'}
