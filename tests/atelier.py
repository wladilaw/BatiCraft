"""Parcours utilisateur sur le fichier livré, sans serveur ni données réelles."""
import base64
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
    cell('Quantité 1.1').fill('0')
    assert loc('#summary .error').is_visible()
    click('preview')
    assert not loc('#modal').is_visible()
    cell('Quantité 1.1').fill('1')
    total('5619,02')
    cell('Quantité 1.1').press('F9')
    assert cell('Désignation 1.2').input_value() == ''
    page.keyboard.down('F10')
    page.keyboard.down('F10')
    page.keyboard.up('F10')
    assert loc('.line').count() == 6
    assert cell('Désignation 1.2').input_value().startswith('Dépose')
    cell('Quantité 1.1').press('Control+e')
    total('5619,02')
    cell('Quantité 1.2').press('Control+n')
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
    cell('Prix HT 1.1').fill('12,50')
    total('178,75')
    click('catalog', '.under')
    loc('#search').fill('Peinture de finition')
    assert loc('#found button').count() == 2
    loc('#found button').filter(has_text='PNT-02').click()
    assert cell('Prix HT 1.2').input_value() == '26'
    total('207,35')
    click('section')
    loc('#f-lot').fill('Autre finition')
    click('submit', '#modal')
    click('add', '.empty')
    cell('Désignation 2.1').fill('Variante')
    cell('Prix HT 2.1').fill('140')
    cell('Actions du lot 2').click()
    click('toggleLot', '#pop')
    total('207,35')
    cell('Actions ligne 2.1').click()
    click('transfer', '#pop')
    loc('#dest').select_option('0')
    click('move', '#modal')
    total('207,35')
    assert 'Option' in loc('.line').last.inner_text()
    # DEV-004. Inverser les deux finitions sans modifier la surface.
    cell('Prix HT 1.2').fill('100')
    total('288,75')
    cell('Quantité 1.2').press('Control+n')
    cell('Quantité 1.3').press('Control+n')
    total('332,75')
    assert '110,00' in loc('#summary .extra').inner_text()
    click('preview')
    assert '(option)' in loc('#modal table').inner_text()
    assert '110,00' in loc('#modal .extra').inner_text()
    click('close', '#modal')
    for _ in range(3):
        click('undo')
    total('207,35')
    loc('#notes').fill('Une\nDeux\nTrois')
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
    assert not errors, errors
    assert not requests, requests
    context.close()
    print("Parcours hors ligne validé", browser.browser_type.name)


if __name__ == '__main__':
    with sync_playwright() as pw:
        with pw.chromium.launch(channel='chrome', headless=True) as browser:
            check(browser)
