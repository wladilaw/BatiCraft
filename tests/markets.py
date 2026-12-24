"""FAC-017/020 · Du marché multi-devis à la situation d'un seul lot."""
import csv
from datetime import datetime, timezone
import json


def example():
    def quote(ref, title, price, tax, client='Camille Exemple'):
        row = dict(ref='ART', name=title, q='1', unit='forfait', disc='0', price=price,
                   tax=tax, option=False, hidden=False)
        return dict(ref=ref, date='2026-09-10', title=title, site='Cour', image='', notes='',
                    client=client, business='Entreprise fictive',
                    groups=[dict(name='Maçonnerie', option=False, rows=[row])])

    link = dict(quote='D1', party='CLI-01')
    deposit = dict(**link, op='deposit', ref='AC1', date='2026-10-10', cashed='2026-10-10',
                   amount='12000', mode='Virement', memo='')
    stage = dict(**link, op='progress', count=1, policy='first')
    reduction = dict(ref='AVT-01', name='Dernier rang retiré', reduction=True, q='1',
                     unit='forfait', price='100', tax='20', approved='2026-11-29', proof='ACCORD-PRIVE')
    return dict(format='BatiCraft/Dossier-12', purchases=[], sites=[], slots=[], markets=[],
                docs=[quote('D1', 'Mur', '1000', '20'), quote('D2', 'Dallage', '500', '10'),
                      quote('D3', 'Autre cour', '1000', '20', 'Autre client')],
                events=[deposit, dict(**stage, ref='S1', date='2026-10-15', first='2026-10-15', bps=4000),
                        dict(**stage, ref='S2', date='2026-11-30', first='2026-11-30', bps=6667,
                             lineBps=[7000, 10000], extras=[reduction])])


def check_markets(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1100}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def cards():
            return [''.join(txt.split()) for txt in loc('#mkPaper .msCards strong').all_text_contents()]

        def saved():
            return page.evaluate('JSON.parse(Sales.serialize())')

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        loc('#loadfile').set_input_files({
            'name': 'devis.json', 'mimeType': 'application/json', 'buffer': json.dumps(example()).encode()
        })
        click('hubRestore')
        click('documents', '#side')
        click('markets', '#sales')
        loc('#mkNew').click()
        loc('#mkName').fill('Cour <Est>')
        loc('.mkPick[value="D1"]').check()
        assert loc('.mkPick[value="D3"]').is_disabled()
        loc('.mkPick[value="D2"]').check()
        loc('#mkSave').click()
        assert cards() == ['720,00€', '800,00€', '600,00€'], cards()
        assert page.evaluate("Quotes.stateOf(docs[1])") == 'draft'
        assert page.evaluate("Sales.locked(docs[1])")
        assert saved()['events'] == example()['events']
        loc('#mkEdit').click()
        loc('#mkName').fill('Cour <Nord>')
        loc('#mkSave').click()
        assert 'Cour <Nord>' in loc('#mkPaper').inner_text()
        loc('.mkStart[data-ref="D2"]').click()
        assert loc('#partyCode').input_value() == 'CLI-01'
        assert loc('#partyCode').is_editable() is False
        assert loc('#saleKind').input_value() == 'progress'
        assert loc('#saleKind option[value=invoice]').count() == 0
        click('agreement')
        loc('#agreeMethod').select_option('email')
        loc('#f-signedProof').fill('COURRIEL-DALLAGE')
        click('agreeSave')
        loc('#quoteWarning').wait_for()
        assert 'état 4' in loc('#quoteWarning').inner_text()
        click('transferQuote', '#quoteCommands')
        assert loc('#saleKind').input_value() == 'progress'
        loc('#progress').fill('100')
        click('confirmSale')
        click('markets', '#sales')
        assert cards() == ['1270,00€', '300,00€', '1150,00€'], cards()
        before = saved()
        assert before['events'][:-1] == example()['events']
        assert before['events'][-1]['quote'] == 'D2'
        page.reload()
        loc('#hubChart').wait_for()
        click('invoices', '#side')
        click('markets', '#sales')
        loc('.mkOpen').click()
        assert saved() == before
        with page.expect_download() as downloaded:
            loc('#mkCsv').click()
        with downloaded.value.path().open(encoding='utf-8-sig', newline='') as stream:
            rows = list(csv.DictReader(stream, delimiter=';'))
        assert {r['Devis']: r['Facturé TTC'] for r in rows} == {'D1': '720,00', 'D2': '550,00'}
        assert len(rows) == 2 and 'ACCORD-PRIVE' not in str(rows)
        page.evaluate("window.print = () => window.dispatchEvent(new Event('beforeprint'))")
        loc('#mkPrint').click()
        paper = loc('#paper .mkPaper').text_content()
        assert 'Cour <Nord>' in paper and 'AVT-01' in paper
        assert 'ACCORD-PRIVE' not in paper and 'Autre client' not in paper and 'COURRIEL-DALLAGE' not in paper
        assert 'Ventilation de TVA des travaux' in paper
        assert 'Entreprise fictive' in loc('#paper .mkPaper .lh-head').text_content()
        page.evaluate("window.dispatchEvent(new Event('afterprint'))")
        loc('#mkUnlink').click()
        loc('#mkConfirm').click()
        assert saved()['markets'] == []
        assert saved()['events'] == before['events']
