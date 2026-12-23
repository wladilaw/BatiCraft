"""Parcours utilisateur sur le fichier livré, sans serveur ni données réelles."""
import base64
from datetime import date, datetime, timezone
import json
from pathlib import Path
import tempfile

from playwright.sync_api import sync_playwright

from pilotage import check_portfolio
from achats import check_purchases
from annuaire import check_catalog
from magasin import check_stock
from pointage import check_hours
from consultation import check_tender
from ouvrages import check_assemblies
from contacts import check_contacts
from journaux import check_journals
from dematerialisation import check_einvoice
from metres import check_measures
from dossiers import check_folders
from maintenance import check_service
from tranches import check_sections
from situations import check_progress
from livraisons import check_delivery
from presentation import check_paperwork
from ajustement import check_adjust
from etats import check_reports
from terrain import check_field
from cabinet import check_cabinet
from rapprochement import check_reconcile
from grand_livre import check_general
from lettrage import check_matching
from etats_generaux import check_statements
from controle_fec import check_fec
from paiements_ttc import check_ttc
from immobilisations import check_assets
from controle_tva import check_vat_control
from cloture import check_closing
from entetes import check_letterhead
from invoice_batch import check_invoice_batch
from revision import check_revision
from reuse import check_reuse
from follow_up import check_follow_up
from choices import check_choices
from collection import check_collection
from situation_lines import check_situation_lines
from addenda import check_addenda
from reductions import check_reductions
from allowance_cap import check_allowance_cap
from quote_allowances import check_quote_allowances
from reduction_source import check_reduction_source
from post_replacement import check_post_replacement
from markets import check_markets
from statement_market import check_statement_market
from quote_pricing import check_quote_pricing
from variantes import check_variants
from moins_facture import check_invoice_deduction
from acomptes_attente import check_advances
from papier import check_paper
from corrections import check_corrections
from suivi import check_follow
from textes import check_texts
from facture_directe import check_direct

TARGET = Path(__file__).resolve().parents[1] / 'target'
URL = (TARGET / 'BatiCraft.html').as_uri()


def open_quote(page):
    """Sélection explicite de l’atelier historique depuis l’accueil."""
    page.locator('#hubChart').wait_for()
    if page.locator('#tourNotice').is_visible():
        page.locator('[data-act=hubStart]').click()
        page.locator('[data-act=hubExample]').click()
    else:
        if not page.locator('#side').is_visible():
            page.locator('#hamburger').click()
        page.locator('#side [data-act=hubCurrent]').click()


def check_dashboard(browser, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on("request", lambda r: requests.append(r.url) if r.url.startswith("http") else None)
        page = ctx.new_page()
        page.set_default_timeout(5000)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        page.goto(URL)
        loc = page.locator
        loc('.hubBar').first.wait_for()
        assert loc('.hubBar').count() == 6
        assert loc('#side [aria-current=page]').count() == 1
        assert '126500,00€' in ''.join(loc('.hubMetrics').inner_text().split())
        assert not page.evaluate('localStorage.length')
        page.screenshot(path=TARGET / 'tableau-de-bord.png', full_page=True)
        for width in (1024, 720, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1000})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
            assert loc('#sales').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        loc('#hubRange').select_option(value='12')
        assert loc('.hubBar').count() == 12
        loc('.hubBar').last.click()
        loc('#sales [data-act=invoiceRow]').first.click()
        loc('#invoiceBalance').wait_for()
        loc('#side [data-act=customers]').click()
        loc('#hubCustomers').fill('Sarah')
        assert loc('.hubTable tbody tr').count() == 1
        loc('.hubTable [data-act=siteOpen]').click()
        loc('#siteDetail').wait_for()
        page.keyboard.press('Control+k')
        loc('#hubSearch').fill('combles')
        loc('#hubMatches [data-act=hubQuote]').first.click()
        assert loc('#quoteWarning').is_visible()
        assert not page.evaluate('localStorage.length')
        loc('#side [data-act=dashboard]:not(.brand)').click()
        loc('#side [data-act=new]').click()
        assert 'dossier local' in loc('#modalTitle').inner_text()
        loc('#f-title').fill('Ma première affaire')
        loc('#modal [data-act=submit]').click()
        saved = page.evaluate('JSON.parse(localStorage.getItem("baticraft.dossier.2"))')
        assert len(saved['docs']) == 1 and saved['docs'][0]['title'] == 'Ma première affaire'
        assert saved['events'] == [] and 'sites' not in saved
        page.reload()
        loc('#hubChart').wait_for()
        assert loc('.hubBar').count() == 0
        assert not loc('#tourNotice').is_visible()
        # Un dossier endommagé reste récupérable et ne cède jamais sa place à la démo.
        page.evaluate('localStorage.setItem("baticraft.dossier.2", "{illisible")')
        page.reload()
        with page.expect_download() as recovered:
            loc('#recover').click()
        assert recovered.value.path().read_text() == '{illisible'
        assert page.evaluate('localStorage.getItem("baticraft.dossier.2")') == '{illisible'


def check(browser):
    context = browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024})
    errors = []
    requests = []
    # Chaque parcours possède un contexte isolé. Afficher tous les échecs du lot.
    failures = []
    for scenario in (check_allowance_cap, check_quote_allowances, check_reduction_source, check_post_replacement,
                     check_markets, check_reductions, check_addenda, check_statement_market, check_quote_pricing,
                     check_situation_lines, check_choices, check_collection,
                     check_follow_up, check_invoice_batch, check_revision, check_reuse,
                     check_letterhead, check_paper, check_corrections, check_follow, check_texts, check_direct,
                     check_invoice_deduction, check_advances,
                     check_closing, check_variants, check_assets, check_vat_control,
                     check_general, check_matching, check_statements, check_fec, check_ttc,
                     check_cabinet, check_reconcile, check_journals, check_measures, check_einvoice, check_folders,
                     check_service, check_sections, check_progress, check_delivery,
                     check_paperwork, check_adjust, check_reports, check_field):
        try:
            scenario(browser, URL, errors, requests)
        except Exception as error:
            error.add_note(scenario.__name__)
            failures.append(error)
    if failures:
        raise ExceptionGroup('Parcours de gestion', failures)
    context.on("request", lambda r: requests.append(r.url) if r.url.startswith("http") else None)

    def start(width=1440):
        p = context.new_page()
        p.set_default_timeout(5000)
        p.set_viewport_size({'width': width, 'height': 1024})
        p.on("pageerror", lambda exc: errors.append(str(exc)))
        p.goto(URL)
        open_quote(p)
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
    page.screenshot(path=TARGET / 'devis.png', full_page=True)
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
    open_quote(page)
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
    open_quote(page)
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
    # Sans réception effective cette date reste prévisionnelle, même à son terme.
    assert guarantee.input_value() == '0,00'
    guarantee.fill('10,37')
    assert guarantee.input_value() == '10,37'
    loc('#payAmount').fill('196,98')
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
    open_quote(page)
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
        open_quote(page)
        loc = page.locator
        loc('#summary .grand').wait_for()
        loc('#loadfile').set_input_files({
            'name': 'dossier.json', 'mimeType': 'application/json', 'buffer': archive,
        })
        click('restoreLedger', '#modal')
        invoice_row(retained_ref).click()
        balance('10,37')
        check_retention()

    check_dashboard(browser, errors, requests)
    check_portfolio(browser, URL, errors, requests)
    check_purchases(browser, URL, errors, requests)
    check_catalog(browser, URL, errors, requests)
    check_stock(browser, URL, errors, requests)
    check_hours(browser, URL, errors, requests)
    check_tender(browser, URL, errors, requests)
    check_assemblies(browser, URL, errors, requests)
    check_contacts(browser, URL, errors, requests)
    check_france(browser, errors, requests)
    check_consumer(browser, errors, requests)
    check_work_process(browser, errors, requests)
    assert not errors, errors
    assert not requests, requests
    context.close()
    print("Parcours hors ligne validé", browser.browser_type.name)


def check_private_trial(browser, errors, requests):
    """Un onglet éphémère ne lit ni ne remplace le dossier du navigateur."""
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.set_default_timeout(5000)
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        ctx.on('page', lambda p: p.on('pageerror', lambda exc: errors.append(str(exc))))
        original = ctx.new_page()
        original.goto(URL)
        open_quote(original)
        original.locator('#summary .grand').wait_for()
        original.locator('[data-view=head]').click()
        original.locator('#f-customer').fill('Dossier local témoin')
        original.locator('[data-view=lines]').click()
        snapshot = 'localStorage.getItem("baticraft.dossier.2")'
        before = original.evaluate(snapshot)
        assert json.loads(before)['docs'][0]['client'] == 'Dossier local témoin'

        # Détecter aussi une tentative de lecture interceptée par un try/catch.
        ctx.add_init_script("""
            window.trialStorageAccesses = 0;
            Object.defineProperty(window, 'localStorage', {
                get() { window.trialStorageAccesses++; throw Error('Accès au stockage local'); }
            });
        """)
        with ctx.expect_page() as opened:
            original.locator('#openTrial').click()
        trial = opened.value
        trial.locator('#summary .grand').wait_for()
        assert trial.url == URL + '#essai-prive' and trial.evaluate('window.opener === null')
        assert original.url == URL and not original.locator('#trialNotice').is_visible()
        assert 'rechargement' in trial.locator('#trialNotice').inner_text()
        assert 'en clair' in trial.locator('#trialNotice').inner_text()
        assert 'Dossier local témoin' not in trial.locator('#client').inner_text()
        assert trial.locator('#saved').inner_text() == 'En mémoire'
        trial.locator('#transferButton').click()
        trial.locator('#modal [data-act=confirmSale]').click()
        trial.locator('#sales #invoiceBalance').wait_for()
        trial.locator('#sales [data-act=sourceQuote]').click()
        assert trial.locator('#quoteWarning').is_visible()
        assert trial.evaluate('window.trialStorageAccesses') == 0
        trial.reload()
        trial.locator('#summary .grand').wait_for()
        assert trial.locator('#invoiceCount').text_content() == '0'
        assert trial.evaluate('window.trialStorageAccesses') == 0
        assert original.evaluate(snapshot) == before


def check_france(browser, errors, requests):
    """FAC-009 et EDI-006 sur une copie neuve, sans service de transmission."""
    check_private_trial(browser, errors, requests)
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 14, 12, tzinfo=timezone.utc))
        page.goto(URL)
        open_quote(page)
        loc = page.locator

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def set_vat(mode):
            loc('#fr-vat').select_option(value=mode)
            if mode == 'reverse':
                loc('#fr-subcontract').check()
            loc('[data-view=lines]').click()

        assert compact('#summary .grand b') == '5619,02€'
        loc('[data-view=france]').click()
        loc('#fr-kind').select_option(value='pro')
        # Identifiants de test. L’adresse de l’émetteur manque volontairement.
        loc('#fr-sellerId').fill('000123455')
        loc('#fr-sellerVat').fill('FR31000123455')
        loc('#fr-sellerAddress').fill('')
        loc('#fr-buyerId').fill('000987651')
        loc('#fr-buyerVat').fill('FR03000987651')
        loc('#fr-buyerAddress').fill('1 rue de la Démonstration, 51100 Reims')
        set_vat('reverse')
        assert compact('#summary .grand b') == '5108,20€'
        loc('#quoteCommands [data-act=preview]').click()
        assert 'Autoliquidation' in loc('#modal .page').inner_text()
        loc('#modal [data-act=close]').first.click()

        # Les taux des lignes doivent pouvoir être rétablis sans ressaisie.
        loc('[data-view=france]').click()
        set_vat('normal')
        assert compact('#summary .grand b') == '5619,02€'
        loc('[data-view=france]').click()
        set_vat('reverse')
        loc('#quoteCommands [data-act=transferQuote]').click()
        loc('#saleDate').fill('2026-12-23')
        loc('#fr-performed').fill('2026-12-14')
        # Les deux variantes « 45 jours fin de mois » donnent des dates distinctes.
        for mode, due in [('1', '2027-02-21'), ('2', '2027-02-28'),
                          ('3', '2027-02-14'), ('0', '2027-01-13')]:
            loc('#fr-delay').select_option(value=mode)
            actual = loc('#firstDue').input_value()
            assert actual == due, (mode, actual, due)
        loc('#modal [data-act=confirmSale]').click()
        assert compact('#sales #invoiceBalance') == '5108,20€'
        loc('#sales [data-act=frCheck]').click()
        result = loc('#modal #frResult').inner_text().lower()
        assert 'bloquée' in result, result
        loc('#modal [data-act=close]').first.click()
        loc('#sales [data-act=invoicePreview]').click()
        preview = compact('#modal .page')
        assert 'Autoliquidation' in preview and '40€' in preview, preview
        loc('#modal [data-act=close]').first.click()

        # La copie destinée à un particulier ne reprend pas les règles B2B.
        loc('#sales [data-act=sourceQuote]').click()
        loc('#side [data-act=copyQuote]').click()
        loc('[data-view=france]').click()
        loc('#fr-kind').select_option(value='person')
        assert loc('#fr-vat').input_value() != 'reverse'
        assert loc('#fr-vat option[value=reverse]:enabled').count() == 0
        set_vat('franchise')
        assert compact('#summary .grand b') == '5108,20€'
        loc('#quoteCommands [data-act=transferQuote]').click()
        assert loc('#modal #fr-delay').count() == 0
        loc('#fr-performed').fill('2026-12-14')

        # Une retenue excessive bloque la pièce sans figer la copie.
        loc('#retentionRate').fill('6')
        confirm = loc('#modal [data-act=confirmSale]')
        if confirm.is_enabled():
            confirm.click()
        assert loc('#modal #retentionRate').is_visible()
        assert confirm.is_disabled() or loc('#salesError').inner_text().strip()
        loc('#retentionRate').fill('0')
        confirm.click()
        assert compact('#sales #invoiceBalance') == '5108,20€'
        loc('#sales [data-act=invoicePreview]').click()
        preview = compact('#modal .page')
        assert '293B' in preview and 'Autoliquidation' not in preview, preview
        assert '40€' not in preview and '40,00€' not in preview, preview
        loc('#modal [data-act=close]').first.click()

        # La réception fixe la date indicative. Une opposition exclut la retenue des relances.
        loc('#sales [data-act=sourceQuote]').click()
        loc('#side [data-act=copyQuote]').click()
        loc('#quoteCommands [data-act=transferQuote]').click()
        ref = loc('#saleRef').input_value()
        loc('#fr-performed').fill('2026-12-10')
        loc('#retentionRate').fill('5')
        loc('#fr-reception').fill('2026-12-10')
        assert loc('#retentionDate').input_value() == '2027-12-10'
        loc('#fr-opposed').check()
        confirm.click()
        row = loc('#sales tr').filter(has_text='Retenue de garantie')
        assert 'à confirmer' in row.inner_text().lower()
        assert '10/12/2027' in row.inner_text() and '255,41' in row.inner_text()

        with page.expect_download() as exported:
            loc('#side [data-act=backup]').click()
        data = json.loads(exported.value.path().read_bytes())
        assert data['format'] == 'BatiCraft/Dossier-4'
        assert [e['op'] for e in data['events']] == ['invoice'] * 3
        assert data['events'][-1]['france']['opposed'] is True
        assert data['events'][-1]['retention']['date'] == '2027-12-10'
        refs = {e['ref'] for e in data['events']}
        assert len(refs) == 3 and ref in refs

        page.reload()
        open_quote(page)
        loc('#summary .grand').wait_for()
        # Retirer le marqueur de version 4 ne doit pas rendre le dossier importable en version 3.
        loc('#loadfile').set_input_files({
            'name': 'ancien-format.json', 'mimeType': 'application/json',
            'buffer': json.dumps({**data, 'format': 'BatiCraft/Dossier-3'}).encode(),
        })
        loc('#toast').filter(has_text='Fichier invalide').wait_for()
        assert not loc('#modal').is_visible()
        loc('#side [data-act=invoices]').click()
        assert set(loc('#sales [data-act=invoiceRow]').all_text_contents()) == refs
        loc(f'#sales [data-act=invoiceRow][data-key="{ref}"]').click()
        assert 'à confirmer' in row.inner_text().lower()
        assert compact('#sales #invoiceBalance') == '5108,20€'

        page.clock.set_fixed_time(datetime(2027, 12, 11, 12, tzinfo=timezone.utc))
        loc('#side [data-act=deadlines]').click()
        assert 'à confirmer' in row.inner_text().lower()
        loc('#sales [data-act=late]').click()
        assert row.count() == 0
        # Le terme ordinaire de la même facture reste bien dans la sélection.
        assert loc(f'#sales [data-act=payDue][data-key="{ref}#1"]').count() == 1
        assert loc(f'#sales [data-act=payDue][data-key="{ref}#RG"]').count() == 0

        # La levée explicite, tracée, rend la retenue échue de nouveau sélectionnable.
        loc('#side [data-act=invoices]').click()
        loc(f'#sales [data-act=invoiceRow][data-key="{ref}"]').click()
        loc('#sales [data-act=frReceipt]').click()
        loc('#fr-hold').select_option(value='no')
        loc('#fr-reason').fill('Levée fictive')
        loc('#modal [data-act=frRecord]').click()
        assert 'Levée fictive' in loc('#sales').inner_text()
        loc('#side [data-act=deadlines]').click()
        loc('#sales [data-act=late]').click()
        assert loc(f'#sales [data-act=payDue][data-key="{ref}#RG"]').count() == 1


def check_consumer(browser, errors, requests):
    """FAC-003. Contrat de services hors établissement et acompte, sans pièce réelle."""
    def open_demo(ctx):
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 10, 12, tzinfo=timezone.utc))
        page.goto(URL)
        open_quote(page)
        page.locator('#summary .grand').wait_for()
        page.clock.set_fixed_time(datetime(2026, 12, 22, 12, tzinfo=timezone.utc))
        return page

    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        page = open_demo(ctx)
        loc = page.locator
        loc('[data-view=france]').click()
        away = loc('[data-macro=away]')
        away.click()
        assert loc('#fr-kind').input_value() == 'person'
        assert loc('#fr-channel').input_value() == 'away'
        loc('[data-macro=undo]').click()
        assert loc('#fr-kind').input_value() == 'demo'

        # La macro choisit le parcours. La preuve et la nature de l'avance restent à saisir.
        away.click()
        assert loc('#fr-notice').input_value() == ''
        assert loc('#fr-advance').input_value() == 'unknown'
        loc('#fr-sellerVat').fill('FR31 000 123 455')
        loc('[data-macro=siren]').click()
        assert loc('#fr-sellerId').input_value() == '000123455'
        loc('[data-macro=undo]').click()
        assert loc('#fr-sellerId').input_value() == ''
        assert loc('#fr-sellerVat').input_value() == 'FR31 000 123 455'
        loc('[data-macro=siren]').click()
        loc('#fr-signed').fill('2026-12-14')
        loc('#fr-notice').fill('Remise fictive ABC')
        loc('#fr-advance').select_option(value='deposit')
        loc('[data-macro=free]').click()
        assert 'gratuit' in loc('#fr-fee').input_value().lower()
        dates = loc('#frDates').inner_text()
        assert '22/12/2026' in dates and '28/12/2026' in dates, dates
        loc('[data-act=frApply]').click()

        # Le septième jour reste bloqué. La tentative rejetée ne doit rien enregistrer.
        loc('#quoteCommands [data-act=transferQuote]').click()
        loc('#saleKind').select_option(value='deposit')
        loc('#saleDate').fill('2026-12-21')
        loc('#depositAmount').fill('300')
        confirm = loc('#modal [data-act=confirmSale]')
        if confirm.is_enabled():
            confirm.click()
        assert loc('#modal #depositAmount').is_visible()
        assert '22/12/2026' in loc('#salesError').inner_text()
        loc('#saleDate').fill('2026-12-22')
        ref = loc('#saleRef').input_value()
        confirm.click()
        with page.expect_download() as exported:
            loc('#side [data-act=backup]').click()
        archive = exported.value.path().read_bytes()
        data = json.loads(archive)
        assert data['format'] == 'BatiCraft/Dossier-5'
        assert [(e['op'], e['date'], e['ref']) for e in data['events']] == [
            ('deposit', '2026-12-22', ref),
        ]
        contract = data['docs'][0]['france']['contract']
        assert contract['channel'] == 'away' and contract['signed'] == '2026-12-14'
        assert contract['notice'] == 'Remise fictive ABC' and contract['advance'] == 'deposit'

    # Le contrôle doit aussi s'appliquer au rejeu hors du profil initial, sans conflit local.
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as fresh:
        page = open_demo(fresh)
        loc = page.locator
        data['events'][0].update(date='2026-12-21', cashed='2026-12-21')
        loc('#loadfile').set_input_files({
            'name': 'antidate.json', 'mimeType': 'application/json', 'buffer': json.dumps(data).encode(),
        })
        loc('#toast').filter(has_text='Fichier invalide').wait_for()
        assert not loc('#modal').is_visible()
        loc('#loadfile').set_input_files({
            'name': 'intact.json', 'mimeType': 'application/json', 'buffer': archive,
        })
        loc('#modal [data-act=restoreLedger]').click()
        loc(f'#sales [data-act=invoiceRow][data-key="{ref}"]').click()
        loc('#sales [data-act=sourceQuote]').click()
        loc('[data-view=france]').click()
        assert loc('#fr-signed').is_disabled()
        assert loc('#fr-signed').input_value() == '2026-12-14'

        # Une nouvelle proposition ne doit pas hériter des engagements de l'original.
        loc('#side [data-act=copyQuote]').click()
        loc('[data-view=france]').click()
        assert loc('#fr-channel').input_value() == 'away'
        assert loc('#fr-signed').is_enabled() and loc('#fr-signed').input_value() == ''
        assert loc('#fr-notice').input_value() == ''
        assert loc('#fr-advance').input_value() == 'unknown'


def check_work_process(browser, errors, requests):
    """Le parcours de signature reste indépendant du régime du contrat."""
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 10, 12, tzinfo=timezone.utc))
        page.goto(URL)
        open_quote(page)
        loc = page.locator
        loc('#summary .grand').wait_for()
        page.clock.set_fixed_time(datetime(2026, 12, 22, 12, tzinfo=timezone.utc))

        def preview_deposit():
            loc('#quoteCommands [data-act=transferQuote]').click()
            loc('#saleKind').select_option(value='deposit')
            loc('#saleDate').fill('2026-12-22')
            loc('#depositAmount').fill('300')
            return loc('#salesError').inner_text().strip()

        loc('[data-view=france]').click()
        loc('[data-macro=email]').click()
        assert loc('#fr-kind').input_value() == 'person'
        assert loc('#fr-method').input_value() == 'email'
        assert loc('#fr-channel').input_value() == 'unknown'
        loc('#fr-work').select_option(value='repair')
        loc('#fr-pricing').fill('Dépannage fictif à 60 € TTC par heure')
        loc('[data-macro=portal]').click()
        assert loc('#fr-method').input_value() == 'portal'
        assert loc('#fr-channel').input_value() == 'unknown'
        loc('#fr-work').select_option(value='energy')
        assert not loc('#fr-pricing').is_visible()
        loc('#fr-channel').select_option(value='online')
        loc('#fr-signed').fill('2026-12-14')
        loc('#fr-acceptRef').fill('Acceptation fictive X1')
        loc('#fr-notice').fill('Remise fictive X2')
        loc('#fr-webRef').fill('Contrôle fictif X3')
        loc('#fr-aid').select_option(value='cee')
        loc('#fr-trades').fill('Isolation fictive')
        loc('#fr-qualifications').fill('Qualification fictive X4')
        loc('#fr-impact').fill('Conditions fictives de la prime')
        loc('#fr-annexRef').fill('Annexe fictive X5')
        loc('#fr-partners').select_option(value='none')
        loc('#fr-advance').select_option(value='deposit')

        loc('#fr-offerDate').fill('2026-12-15')
        warnings = [s for s in loc('#frLive li').all_text_contents()
                    if 'CEE' in s and 'avant' in s.lower()]
        assert warnings, loc('#frLive').inner_text()
        loc('#fr-offerDate').fill('2026-12-13')
        assert not set(warnings).intersection(loc('#frLive li').all_text_contents())
        loc('[data-act=frApply]').click()
        with page.expect_download() as exported:
            loc('#side [data-act=backup]').click()
        data = json.loads(exported.value.path().read_bytes())
        assert data['format'] == 'BatiCraft/Dossier-6' and not data['events']
        contract = data['docs'][0]['france']['contract']
        assert contract['channel'] == 'online' and contract['work'] == 'energy'
        assert not contract['pricing']
        process = contract['process']
        assert process['method'] == 'portal' and process['aid'] == 'cee'
        assert process['offerDate'] == '2026-12-13'

        page.reload()
        open_quote(page)
        loc('#summary .grand').wait_for()
        error = preview_deposit()
        assert not error, error
        assert loc('#saleReview .billReview').is_visible()
        loc('#modal [data-act=close]').first.click()
        loc('[data-view=france]').click()
        assert loc('#fr-offerDate').input_value() == '2026-12-13'
        loc('#fr-work').select_option(value='newbuild')
        dates = loc('#frDates').inner_text().lower()
        assert 'construction' in dates and '28/12/2026' not in dates, dates
        loc('[data-act=frApply]').click()
        error = preview_deposit()
        assert 'construction' in error.lower(), error
        assert not loc('#saleReview .billReview').is_visible()
        assert loc('#invoiceCount').text_content() == '0'


if __name__ == '__main__':
    with sync_playwright() as pw:
        with pw.chromium.launch(channel='chrome', headless=True) as browser:
            check(browser)
