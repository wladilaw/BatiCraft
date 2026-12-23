"""Parcours utilisateur sur le fichier livré, sans serveur ni données réelles."""
import base64
from datetime import date
import json
from pathlib import Path
import tempfile

from playwright.sync_api import sync_playwright

TARGET = Path(__file__).resolve().parents[1] / 'target'
URL = (TARGET / 'BatiCraft.html').as_uri()


def check(browser):
    context = browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024})
    errors = []
    requests = []
    context.on("request", lambda r: requests.append(r.url) if r.url.startswith("http") else None)

    def start(width=1440):
        p = context.new_page()
        p.set_default_timeout(5000)
        p.set_viewport_size({'width': width, 'height': 1024})
        p.on("pageerror", lambda exc: errors.append(str(exc)))
        p.goto(URL)
        p.wait_for_selector('#summary .grand')
        return p

    page = start()
    loc = page.locator

    def click(action, scope=''):
        loc(f'{scope} [data-act="{action}"]').first.click()

    def total(expected):
        value = ''.join(loc('#summary .grand b').inner_text().split())
        assert value == expected + '€', value

    def cell(label):
        return page.get_by_label(label, exact=True)

    total('5619,02')
    assert '375,10' in loc('#summary .extra').inner_text()
    page.screenshot(path=TARGET / 'atelier.png', full_page=True)
    stale = start()
    # Étude au prix de vente fixe et confidentialité des coûts.
    cell('Prix 1.1.1').click()
    for name, value in [('supplies', '100'), ('labour', '60'), ('fees', '15'), ('price', '200')]:
        loc('#f-' + name).fill(value)
    assert '12,50 %' in loc('#priceStudy').inner_text()
    click('applyPrice', '#modal')
    total('5679,52')
    click('study')
    assert '175,00' in loc('#modal table').inner_text()
    click('close', '#modal')
    click('preview')
    assert 'Déboursé' not in loc('#modal').inner_text()
    assert 'Marge' not in loc('#modal').inner_text()
    assert '175,00' not in loc('#modal').inner_text()
    click('close', '#modal')
    click('undo')
    total('5619,02')
    loc('[data-view=head]').click()
    loc('#f-customer').fill('Client Essai')
    with page.expect_download() as head_export:
        page.keyboard.press('Control+s')
    assert json.loads(head_export.value.path().read_text())['doc']['client'] == 'Client Essai'
    loc('[data-view=lines]').click()
    click('undo')
    cell('Référence 1.1.1').fill('PNT-02')
    cell('Référence 1.1.1').press('Tab')
    assert 'Satin' in cell('Désignation 1.1.1').input_value()
    assert cell('Prix HT 1.1.1').input_value() == '26'
    cell('Référence 1.1.1').fill('PNT-01')
    cell('Référence 1.1.1').press('Escape')
    assert cell('Référence 1.1.1').input_value() == 'PNT-02'
    click('undo')
    total('5619,02')
    click('details')
    assert loc('.component').count() == 0
    click('details')
    assert loc('.component').count() > 0
    click('columns')
    assert not cell('Remise en % 1.1.1').is_visible()
    click('columns')
    cell('Quantité 1.1.1').fill('0')
    assert loc('#summary .error').is_visible()
    click('preview')
    assert not loc('#modal').is_visible()
    cell('Quantité 1.1.1').fill('1')
    total('5619,02')
    cell('Quantité 1.1.1').press('F9')
    assert cell('Désignation 1.1.2').input_value() == ''
    page.keyboard.down('F10')
    page.keyboard.down('F10')
    page.keyboard.up('F10')
    assert loc('.line').count() == 6
    assert cell('Désignation 1.1.2').input_value().startswith('Dépose')
    cell('Quantité 1.1.1').press('Control+e')
    total('5619,02')
    cell('Quantité 1.1.2').press('Control+n')
    total('5179,02')
    click('preview')
    assert 'Protection des sols' not in loc('#modal table').inner_text()
    assert '(option)' in loc('#modal table').inner_text()
    click('close', '#modal')

    click('new')
    loc('#f-title').fill('Essai <chantier> & associés')
    click('submit', '#modal')
    total('0,00')
    click('measure', '.under')
    assert '13,000' in loc('#surface').inner_text()
    click('addarea')
    cell('Prix HT 1.1.1').fill('12,50')
    total('178,75')
    cell('Prix 1.1.1').click()
    assert 'Coût incomplet' in loc('#priceStudy').inner_text()
    click('applyPrice', '#modal')
    click('recap')
    assert 'Coûts incomplets' in loc('#modal').inner_text()
    click('close', '#modal')
    click('catalog', '.under')
    loc('#search').fill('Peinture de finition')
    assert loc('#found button').count() == 2
    loc('#found button').filter(has_text='PNT-02').click()
    assert cell('Prix HT 1.1.2').input_value() == '26'
    total('207,35')
    click('section')
    loc('#f-lot').fill('Autre finition')
    click('submit', '#modal')
    click('add', '.empty')
    cell('Désignation 1.2.1').fill('Variante')
    cell('Prix HT 1.2.1').fill('140')
    cell('Actions du lot 2').click()
    click('toggleLot', '#pop')
    total('207,35')
    cell('Actions ligne 1.2.1').click()
    click('transfer', '#pop')
    loc('#dest').select_option('0')
    click('move', '#modal')
    total('207,35')
    assert 'Option' in loc('.line').last.inner_text()
    # DEV-004. Inverser les deux finitions sans modifier la surface.
    cell('Prix HT 1.1.2').fill('100')
    total('288,75')
    cell('Quantité 1.1.2').press('Control+n')
    cell('Quantité 1.1.3').press('Control+n')
    total('332,75')
    assert '110,00' in loc('#summary .extra').inner_text()
    click('preview')
    assert '(option)' in loc('#modal table').inner_text()
    assert '110,00' in loc('#modal .extra').inner_text()
    click('close', '#modal')
    for _ in range(3):
        click('undo')
    total('207,35')
    loc('[data-view=foot]').click()
    loc('#notes').fill('Une\nDeux\nTrois')
    loc('[data-view=attachments]').click()
    loc('#loadimage').set_input_files({
        'name': 'pixel.png', 'mimeType': 'image/png',
        'buffer': base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
    })
    loc('#imageState button').wait_for()
    click('preview')
    assert loc('#modal .breaks').text_content() == 'Une\nDeux\nTrois'
    assert loc('#modal img').count() == 1
    click('close', '#modal')
    if browser.browser_type.name == 'chromium':
        pdf = page.pdf(prefer_css_page_size=True)
        assert pdf.startswith(b'%PDF') and len(pdf) > 5000
        assert loc('#paper .breaks').text_content() == 'Une\nDeux\nTrois'
        assert loc('#paper img').count() == 1
    stale.locator('[data-act=fold]').first.click()
    assert 'Export requis' in stale.locator('#saved').inner_text()
    page.reload()
    loc('#summary .grand').wait_for()
    total('207,35')
    with tempfile.TemporaryDirectory() as tmp:
        with page.expect_download() as download:
            click('save')
        path = Path(tmp) / 'devis.json'
        download.value.save_as(path)
        doc = json.loads(path.read_text(encoding='utf-8'))['doc']
        assert doc['title'] == 'Essai <chantier> & associés'
        assert doc['groups'][0]['rows'][1]['ref'] == 'PNT-02'
        loc('#loadfile').set_input_files(path)
        page.wait_for_selector('#count:text-is("3")', state="attached")
        assert loc('#ref').inner_text() != doc['ref']
        total('207,35')
        path.write_text('{}')
        loc('#loadfile').set_input_files(path)
        loc('#toast').filter(has_text='Fichier invalide').wait_for()
        total('207,35')
    phone = start(390)
    phone.locator('#hamburger').click()
    assert phone.locator('#side').is_visible()
    # Facturation et règlements sur le devis réimporté, sans données réelles.
    loc('[data-view=head]').click()
    loc('#f-customer').fill('Client Fictif')
    loc('#f-firm').fill('Entreprise Démo')
    loc('[data-view=lines]').click()
    click('transferQuote')
    assert loc('#saleKind').input_value() == 'invoice'
    for field in ('saleDate', 'firstDue', 'dueCount', 'partyCode'):
        assert loc('#' + field).input_value().strip(), field
    reference = loc('#saleRef').input_value().strip()
    assert reference
    click('confirmSale', '#modal')

    def balance(expected):
        value = ''.join(loc('#sales #invoiceBalance').inner_text().split())
        assert value == expected + '€', value

    def pay(amount, *, refused=False):
        click('settle', '#sales')
        loc('#payMode').select_option(value='Virement')
        field = loc('#payAmount')
        field.fill(amount.replace(',', '.') if field.get_attribute('type') == 'number' else amount)
        confirm = loc('#modal [data-act=confirmPay]')
        if not refused or confirm.is_enabled():
            click('confirmPay', '#modal')
        if refused:
            assert loc('#modal #payAmount').is_visible()
            click('close', '#modal')
        else:
            assert not loc('#modal').is_visible()

    balance('207,35')
    pay('207,36', refused=True)
    balance('207,35')
    pay('100')
    balance('107,35')
    pay('107,35')
    balance('0,00')
    page.reload()
    loc('#summary .grand').wait_for()
    click('invoices', '#side')
    click('invoiceRow', '#sales')
    balance('0,00')
    click('invoicePreview', '#sales')
    preview = loc('#modal .page').first.inner_text()
    assert 'Simulation' in preview and reference in preview
    assert 'Déboursé' not in loc('#modal').inner_text()
    click('close', '#modal')
    if browser.browser_type.name == 'chromium':
        invoice_pdf = page.pdf(prefer_css_page_size=True)
        assert invoice_pdf.startswith(b'%PDF') and len(invoice_pdf) > 5000
        printed = loc('#paper .billpaper').text_content()
        assert reference in printed and 'Ne pas émettre' in printed
        assert 'Déboursé' not in printed
    with page.expect_download() as exported:
        click('backup', '#side')
    dossier = json.loads(exported.value.path().read_text(encoding='utf-8'))
    assert dossier['format'] == 'BatiCraft/Dossier-2'
    assert dossier['docs'] and dossier['events']

    def invoice_from_copy(deposit=None):
        click('sourceQuote', '#sales')
        click('copyQuote', '#side')
        total('207,35')
        click('transferQuote', '#quoteCommands')
        if deposit:
            loc('#saleKind').select_option(value='deposit')
            loc('#depositAmount').fill(deposit)
            click('confirmSale', '#modal')
            click('continueSale', '#sales')
        assert loc('#saleKind').input_value() == 'invoice'
        ref = loc('#saleRef').input_value()
        click('confirmSale', '#modal')
        return ref

    def invoice_row(ref):
        return loc(f'#sales [data-act="invoiceRow"][data-key="{ref}"]')

    # Une facture sans échéance reste soldée lorsque l’acompte couvre tout le TTC.
    covered = invoice_from_copy('207,35')
    balance('0,00')
    click('invoices', '#side')
    loc('#saleState').select_option(value='unpaid')
    assert invoice_row(covered).count() == 0
    loc('#saleState').select_option(value='paid')
    invoice_row(covered).click()
    balance('0,00')

    # Un avoir de 40 € doit cibler le solde de 10 € sans toucher l’autre facture.
    other = invoice_from_copy()
    click('newCredit', '#sales')
    loc('#adjAmount').fill('40')
    loc('#reason').fill('Retour de fournitures fictif')
    click('confirmAdj', '#modal')
    balance('40,00')
    credit_ref = loc('#sales [data-act=applyCredit]').get_attribute('data-key')
    target = invoice_from_copy('197,35')
    balance('10,00')
    click('settle', '#sales')
    loc('#payMode').select_option(value='Avoir')
    assert loc('#creditPick').input_value() == credit_ref
    assert loc('#payAmount').input_value() == '10,00'
    assert loc(f'#payRows [data-due="{target}#1"]').input_value() == '10,00'
    assert loc(f'#payRows [data-due="{other}#1"]').input_value() == '0,00'
    click('confirmPay', '#modal')
    balance('0,00')
    for ref, expected in [(other, '207,35'), (credit_ref, '30,00')]:
        click('invoices', '#side')
        invoice_row(ref).click()
        balance(expected)

    # FAC-007. La retenue a sa propre échéance et ne se règle pas par défaut.
    click('sourceQuote', '#sales')
    click('copyQuote', '#side')
    total('207,35')
    click('transferQuote', '#quoteCommands')
    retained_ref = loc('#saleRef').input_value()
    loc('#retentionRate').fill('5')
    issued = date.fromisoformat(loc('#saleDate').input_value())
    release = date.fromisoformat(loc('#retentionDate').input_value())
    anniversary = 28 if (issued.month, issued.day) == (2, 29) else issued.day
    assert release == issued.replace(year=issued.year + 1, day=anniversary)
    click('confirmSale', '#modal')
    balance('207,35')

    def check_retention():
        row = loc('#sales tr').filter(has_text='Retenue de garantie').inner_text()
        assert '10,37' in row and release.strftime('%d/%m/%Y') in row, row
        assert '196,98' in loc('#sales').inner_text()

    check_retention()
    click('invoicePreview', '#sales')
    preview = loc('#modal .page').first.inner_text()
    assert 'Retenue de garantie' in preview and '10,37' in preview
    click('close', '#modal')
    click('settle', '#sales')
    assert loc('#payAmount').input_value() == '196,98'
    guarantee = loc(f'#payRows [data-due="{retained_ref}#RG"]')
    loc('#payAmount').fill('207,35')
    assert guarantee.input_value() == '0,00'
    loc('#payDate').fill(release.isoformat())
    assert guarantee.input_value() == '10,37'
    loc('#payDate').fill(issued.isoformat())
    assert guarantee.input_value() == '0,00'
    loc('#payCashed').fill(issued.isoformat())
    loc('#payAmount').fill('196,98')
    click('confirmPay', '#modal')
    balance('10,37')

    with page.expect_download() as saved:
        click('backup', '#side')
    archive = saved.value.path().read_bytes()
    assert json.loads(archive)['format'] == 'BatiCraft/Dossier-3'
    page.reload()
    loc('#summary .grand').wait_for()
    click('invoices', '#side')
    invoice_row(retained_ref).click()
    balance('10,37')
    check_retention()

    # Un profil vierge évite qu’une restauration défaillante relise le dossier local.
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as fresh:
        fresh.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = fresh.new_page()
        page.set_default_timeout(5000)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.goto(URL)
        loc = page.locator
        loc('#summary .grand').wait_for()
        loc('#loadfile').set_input_files({
            'name': 'dossier.json', 'mimeType': 'application/json', 'buffer': archive,
        })
        click('restoreLedger', '#modal')
        invoice_row(retained_ref).click()
        balance('10,37')
        check_retention()

    assert not errors, errors
    assert not requests, requests
    context.close()
    print("Parcours hors ligne validé", browser.browser_type.name)


if __name__ == '__main__':
    with sync_playwright() as pw:
        with pw.chromium.launch(channel='chrome', headless=True) as browser:
            check(browser)
