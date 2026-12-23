"""FAC-018, FAC-019, DEV-021. Corriger une facture et faire suivre l’acompte, au centime."""
from datetime import datetime, timezone
import json


def check_corrections(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def compact(selector):
            return ''.join(loc(selector).first.inner_text().split())

        def fill(line, name, qty, price, unit):
            loc(f'[aria-label="Désignation 1.1.{line}"]').fill(name)
            loc(f'[aria-label="Unité 1.1.{line}"]').select_option(unit)
            loc(f'[aria-label="Quantité 1.1.{line}"]').fill(qty)
            loc(f'[aria-label="Prix HT 1.1.{line}"]').fill(price)
            loc(f'[aria-label="TVA 1.1.{line}"]').select_option('20')

        def reopen():
            page.reload()
            loc('#hubChart').wait_for()

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubBlank')
        loc('#f-title').fill('Mur de clôture')
        loc('#f-client').fill('Mme Exemple')
        loc('#f-business').fill('Maçonnerie fictive')
        click('submit')
        reference = page.evaluate('doc.ref')
        click('add', '.empty')
        fill(1, 'Mur en parpaings', '36', '95', 'm²')
        click('add', '.under')
        fill(2, 'Couvertine en béton', '20', '28', 'ml')
        assert compact('#summary .grand b') == '4776,00€'

        # La moins-value oubliée se corrige sur le devis, sans avoir ni nouveau numéro.
        click('transferQuote', '#quoteCommands')
        click('confirmSale')
        invoice = loc('#sales .saleTools h2').inner_text().split(' · ')[0]
        click('fixInvoice', '#sales')
        click('fixConfirm')
        assert 'client' in loc('#fixError').inner_text()
        loc('[name=fixMode][value=early]').check()
        click('fixConfirm')
        assert 'corrigé' in loc('#fixError').inner_text()
        loc('#f-fixReason').fill('Moins-value <oubliée>')
        click('fixConfirm')
        assert page.evaluate('doc.ref') == reference
        assert not loc('#quoteWarning').is_visible()
        click('varDeduct', '.under')
        loc('#varReason').fill('Enduit non réalisé')
        loc('#varAmount').fill('450')
        loc('#varSave').click()
        assert compact('#summary .grand b') == '4236,00€'

        # L’acompte versé reste attaché au devis quand celui-ci change.
        click('transferQuote', '#quoteCommands')
        loc('#saleKind').select_option('deposit')
        loc('#depositAmount').fill('1000')
        click('confirmSale')
        click('sourceQuote', '#sales')
        assert '1000,00€' in compact('#quoteWarning')
        click('versionNew', '#quoteWarning')
        assert page.evaluate('doc.ref') == reference + '-V2'
        assert not loc('#workspace.locked').count()
        reopen()
        page.evaluate('ref => useDoc(docs.find(d => d.ref === ref))', reference + '-V2')
        click('preview', '#quoteCommands')
        totals = compact('#modal .printTotals')
        assert 'Acomptedéjàversé−1000,00€' in totals and 'Resteàpayer3236,00€' in totals
        click('close', '#modal .dialogbar')
        click('transferQuote', '#quoteCommands')
        click('confirmSale')
        assert loc('#sales .saleTools h2').inner_text().startswith(invoice)
        assert compact('#invoiceBalance') == '3236,00€'

        # Facture reçue et payée en partie : une seule validation annule, remplace et reprend.
        click('settle', '#sales')
        loc('#payAmount').fill('2000')
        click('confirmPay')
        click('fixInvoice', '#sales')
        assert loc('[name=fixMode][value=early]').is_disabled()
        assert loc('[name=fixMode][value=late]').is_checked()
        loc('#f-fixReason').fill('Couvertines en tuiles')
        click('fixConfirm')
        assert invoice in loc('#quoteWarning').inner_text()
        reopen()
        page.evaluate('ref => useDoc(docs.find(d => d.ref === ref))', reference + '-V3')
        loc('[aria-label="Prix HT 1.1.2"]').fill('46')
        loc('[aria-label="Désignation 1.1.2"]').fill('Couvertine en tuiles')
        click('transferQuote', '#quoteWarning')
        review = compact('#saleReview')
        assert 'Netàpayer3668,00€' in review and 'Resteàpayer1668,00€' in review, review
        click('confirmSale')
        assert compact('#invoiceBalance') == '1668,00€'
        click('invoicePreview', '#sales')
        assert invoice in loc('#modal .lh-replaces').inner_text()
        click('close', '#modal .dialogbar')
        click('invoices', '#side')
        rows = loc('#saleRows tbody tr').all_inner_texts()
        assert len(rows) == 4 and sum('Remplacée' in r for r in rows) == 1, rows
        loc('#saleState').select_option('dropped')
        assert 'Moins-value <oubliée>' in loc('#saleRows').inner_text()
        reopen()
        state = page.evaluate("""() => { const b = Sales.snapshot(); return {
          due: String([...b.papers.values()].reduce((n, p) => n + (p.dues.length ? p.balance : 0n), 0n)),
          credit: [...b.papers.values()].filter(p => p.kind === 'credit').map(p => String(p.balance)),
          locked: docs.map(d => !!Sales.locked(d)) }; }""")
        assert state == {'due': '166800', 'credit': ['0'], 'locked': [True, True, True]}, state

        # Une correction abandonnée ne laisse aucune trace.
        click('invoices', '#side')
        loc('#sales [data-act=invoiceRow]').first.click()
        before = page.evaluate('Sales.serialize()')
        click('fixInvoice', '#sales')
        loc('#f-fixReason').fill('Essai')
        click('fixConfirm')
        click('fixCancel', '#quoteWarning')
        after = page.evaluate('({events: JSON.parse(Sales.serialize()).events.length, docs: docs.length})')
        assert after == {'events': len(json.loads(before)['events']), 'docs': 3}, after
