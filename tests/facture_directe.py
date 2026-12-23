"""FAC-020. Facture sans devis : préparation, validation, reprise et duplication."""
from datetime import datetime, timezone


def check_direct(browser, url, errors, requests):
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

        page.goto(url)
        loc('#hubChart').wait_for()
        click('hubStart', '#tourNotice')
        click('hubExample')
        click('invoices', '#side')
        click('newInvoice', '#sales')
        assert loc('#f-business').input_value() == 'Atelier Modèle'
        loc('#f-title').fill('Dépannage de clôture')
        loc('#f-client').fill('M. Fictif')
        click('submit')
        assert loc('#docKind').inner_text() == 'Facture à valider'
        assert loc('#transferButton').inner_text() == 'Valider la facture'
        assert not loc('#quoteCommands [data-act=agreement]').is_visible()
        click('add', '.empty')
        loc('[aria-label="Désignation 1.1.1"]').fill('Remise en place d’un poteau')
        loc('[aria-label="Prix HT 1.1.1"]').fill('150')
        loc('[aria-label="TVA 1.1.1"]').select_option('20')
        click('preview', '#quoteCommands')
        draft = loc('#modal .lh-quote').inner_text()
        assert 'Projet de facture' in draft and 'Bon pour accord' not in draft
        click('close', '#modal .dialogbar')

        # Le brouillon figure dans les factures, sans total, et jamais dans les devis.
        click('documents', '#side')
        assert loc('#results tbody tr').count() == 1
        assert 'Dépannage' not in loc('#results').inner_text()
        click('invoices', '#side')
        assert 'À valider' in loc('#saleRows tbody tr').first.inner_text()
        assert 'Resteàencaisser0,00€' in compact('#saleTotals')
        loc('#saleRows [data-act=switch]').click()

        click('transferQuote', '#quoteCommands')
        assert loc('#saleKind option').count() == 1
        click('confirmSale')
        assert compact('#invoiceBalance') == '180,00€'
        # La saisie figée à l’écran n’empêche pas d’en ouvrir une autre.
        click('newInvoice', '#side')
        loc('#f-title').wait_for()
        click('close', '#modal .dialogbar')
        click('invoicePreview', '#sales')
        paper = loc('#modal .billpaper').inner_text()
        assert 'Selon devis' not in paper and 'FA-2026-0001' in paper
        click('close', '#modal .dialogbar')
        page.reload()
        loc('#hubChart').wait_for()
        click('invoices', '#side')
        assert loc('#saleRows tbody tr').count() == 1
        loc('#saleRows [data-act=invoiceRow]').click()

        # Reprise avant envoi : même numéro, montant corrigé, aucun avoir.
        click('fixInvoice', '#sales')
        loc('[name=fixMode][value=early]').check()
        loc('#f-fixReason').fill('Prix')
        click('fixConfirm')
        assert loc('#docKind').inner_text() == 'Facture à valider'
        loc('[aria-label="Prix HT 1.1.1"]').fill('100')
        click('transferQuote', '#quoteCommands')
        assert loc('#saleRef').input_value() == 'FA-2026-0001'
        click('confirmSale')
        assert compact('#invoiceBalance') == '120,00€'

        click('invoiceCopy', '#sales')
        assert page.evaluate('[doc.direct, doc.ref]') == [True, 'BF-2026-002']
        loc('[data-view=head]').click()
        loc('#f-customer').fill('Mme Autre')
        click('transferQuote', '#quoteCommands')
        click('confirmSale')
        assert compact('#invoiceBalance') == '120,00€'
        state = page.evaluate("""() => [...Sales.snapshot().papers.values()].map(p => [p.ref, p.kind, p.party, p.quote.client])""")
        assert state == [['FA-2026-0001', 'invoice', 'CL0001', 'M. Fictif'],
                         ['FA-2026-0002', 'invoice', 'CL0002', 'Mme Autre']], state
