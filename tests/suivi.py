"""DEV-022, DEV-023, ENV-001. Liste des devis, envoi, relance, refus et suppression d’un brouillon."""
from datetime import datetime, timezone


def check_follow(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        # Le navigateur ne doit ouvrir aucune messagerie pendant l’essai : on lit seulement le lien.
        page.add_init_script("""window.mails = []; const click = HTMLAnchorElement.prototype.click;
          HTMLAnchorElement.prototype.click = function () {
            if (this.href.startsWith('mailto:')) window.mails.push(this.href); else click.call(this); };""")
        loc = page.locator

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').first.click()

        def compact(selector):
            return ''.join(loc(selector).first.inner_text().split())

        def row(text):
            return loc('#results tbody tr', has_text=text)

        def quote(title, client, price, first=False):
            if first:
                click('hubStart', '#tourNotice')
                click('hubBlank')
            else:
                click('new', '#side')
            loc('#f-title').fill(title)
            loc('#f-client').fill(client)
            loc('#f-client').dispatch_event('change')
            known = loc('#f-clientEmail').input_value()
            if not known:
                loc('#f-clientEmail').fill('mme@example')
                loc('#f-business').fill('Maçonnerie fictive')
                click('submit')
                assert 'e-mail' in loc('#formError').inner_text()
                loc('#f-clientEmail').fill('mme@example.invalid')
                loc('#f-clientAddress').fill('12 rue du Modèle, 10000 Troyes')
            click('submit')
            click('add', '.empty')
            loc('[aria-label="Désignation 1.1.1"]').fill('Ouvrage <fictif>')
            loc('[aria-label="Prix HT 1.1.1"]').fill(price)
            loc('[aria-label="TVA 1.1.1"]').select_option('20')
            return known

        page.goto(url)
        loc('#hubChart').wait_for()
        assert quote('Mur de clôture', 'Mme Exemple', '1000', first=True) == ''
        reference = page.evaluate('doc.ref')
        # Le client connu apporte son adresse et son e-mail au devis suivant.
        assert quote('Portail', 'Mme Exemple', '500') == 'mme@example.invalid'
        assert page.evaluate('doc.clientAddress') == '12 rue du Modèle, 10000 Troyes'

        click('quoteMail', '#quoteCommands')
        assert '600,00 €' in loc('#mailBody').input_value().replace('\u00a0', ' ').replace('\u202f', ' ')
        click('mailOpen')
        mail = page.evaluate('window.mails[0]')
        assert mail.startswith('mailto:mme@example.invalid?subject=Devis%20') and '\n' not in mail, mail
        click('mailDone')
        click('documents', '#side')
        assert 'Envoyé' in row('Portail').inner_text()
        assert 'Brouillon' in row('Mur de clôture').inner_text()
        assert 'Enattentederéponse600,00€' in compact('#quoteTotals')
        assert 'TotalTTCaffiché1800,00€' in compact('#quoteTotals')
        loc('#quoteState').select_option('waiting')
        with page.expect_download() as downloaded:
            loc('#qCSV').click()
        exported = downloaded.value.path().read_text(encoding='utf-8-sig')
        assert 'Portail' in exported and 'Mur de clôture' not in exported
        assert '2026-12-23' in exported and '2027-01-02' in exported
        loc('#quoteState').select_option('')

        # Dix jours sans réponse : le devis remonte dans les relances.
        page.clock.set_fixed_time(datetime(2027, 1, 3, 12, tzinfo=timezone.utc))
        page.reload()
        loc('#hubChart').wait_for()
        assert '1 devis à relancer' in loc('.quoteDash').inner_text()
        click('quotesLate', '.quoteDash')
        assert loc('#quoteState').input_value() == 'remind'
        assert loc('#results tbody tr').count() == 1
        row('Portail').locator('[data-act=quoteMail]').click()
        assert 'Relance' in loc('#f-mailSubject').input_value()
        click('mailDone')
        assert not row('Portail').count()
        loc('#quoteState').select_option('')
        row('Portail').locator('[data-act=quoteFollow]').click()
        assert '1 fois' in loc('.quoteSteps').inner_text()
        click('quoteRefuse')
        loc('#f-refusal').fill('Autre <artisan>')
        click('quoteRefused')
        assert 'Refusé' in row('Portail').inner_text()
        row('Portail').locator('[data-act=quoteFollow]').click()
        assert 'Autre <artisan>' in loc('.quoteSteps').inner_text()
        click('quoteReopen')
        assert 'Refusé' not in row('Portail').inner_text()

        # Un brouillon se supprime. Un devis facturé ne le propose plus.
        row('Portail').locator('[data-act=quoteFollow]').click()
        click('quoteDelete')
        click('quoteDeleted')
        assert loc('#results tbody tr').count() == 1
        row('Mur de clôture').locator('[data-act=switch]').click()
        click('transferQuote', '#quoteCommands')
        click('confirmSale')
        click('invoiceMail', '#sales')
        assert 'Il reste 1 200,00 €' in loc('#mailBody').input_value().replace('\u00a0', ' ').replace('\u202f', ' ')
        click('mailDone')
        loc('#sales [data-act=billTab][data-key=head]').click()
        assert '03/01/2027 · mme@example.invalid' in loc('#sales').inner_text()
        with page.expect_download() as downloaded:
            click('invoices', '#side')
            click('invoicesCsv', '#sales')
        table = downloaded.value.path().read_text(encoding='utf-8-sig')
        assert '"FA-2027-0001"' in table and ';1200,00;' in table, table
        loc('#sales [data-act=invoiceRow]').first.click()
        click('fixInvoice', '#sales')
        assert loc('[name=fixMode][value=early]').is_disabled()
        click('close', '#modal .dialogbar')
        click('documents', '#side')
        assert 'Facturé' in row(reference).inner_text()
        row(reference).locator('[data-act=quoteFollow]').click()
        assert not loc('#modal [data-act=quoteDelete]').count()
        click('close', '#modal .dialogbar')
        page.reload()
        loc('#hubChart').wait_for()
        assert page.evaluate('docs.length') == 1
