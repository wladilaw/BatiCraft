"""DEV-027 · Choisir la finition du mur sans altérer la pièce d’origine."""
import json
from datetime import datetime, timezone


def check_choices(browser, url, errors, requests):
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1150}) as ctx:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        ctx.on("request", lambda r: requests.append(r.url) if r.url.startswith("http") else None)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        loc = page.locator

        def run(action, scope='#variants'):
            loc(f'{scope} [data-act="{action}"]').click()

        def compact(selector):
            return ''.join(loc(selector).inner_text().split())

        def total(value):
            assert compact('#summary .grand b') == value + '€', loc('#summary').inner_text()

        page.goto(url)
        loc('#hubChart').wait_for()
        run('new', '#side')
        loc('#f-title').fill('Mur de clôture')
        loc('#f-client').fill('Camille Martin')
        loc('#f-business').fill('Maison Delcourt')
        loc('#f-site').fill('Jardin côté rue')
        run('submit', '#modal')
        loc('[data-view=variants]').click()
        run('varExample')
        loc('#varSave').click()
        run('newOption')
        loc('#varName').fill('Protection hydrofuge du mur')
        loc('#varPrice').fill('80')
        loc('#varTax').select_option(value='20')
        loc('#varSave').click()
        run('varDeduct')
        loc('#varReason').fill('Évacuation assurée par le client')
        loc('#varAmount').fill('100')
        loc('#varSave').click()
        total('2736,00')
        run('clientChoices')
        pick = loc('#choiceList select')
        option = loc('.choiceItem').filter(has_text='Protection hydrofuge').locator('input')
        assert loc('#choiceApply').is_disabled()
        pick.select_option(value='1')
        assert '−72,00€' in compact('#choiceTotals')
        loc('#choiceConfirm').check()
        option.check()
        assert loc('#choiceApply').is_disabled()
        assert '2300,00€460,00€2760,00€' in compact('#choiceTotals')
        assert '+24,00€' in compact('#choiceTotals')

        # Laisser le dialogue ouvert, déclencher le même événement que l’impression
        # et vérifier la feuille qui serait transmise au navigateur, sans PDF réel.
        stored = page.evaluate('localStorage.getItem("baticraft.dossier.2")')
        title = page.title()
        page.evaluate("""() => {
            const original = window.print;
            window.print = () => {
                window.print = original;
                window.dispatchEvent(new Event('beforeprint'));
                window.dispatchEvent(new Event('afterprint'));
            };
        }""")
        loc('#choicePrint').click()
        paper = loc('#paper .choicePaper').text_content()
        for label in ('Maison Delcourt', 'Camille Martin', 'Simulation sans accord client',
                      'Couvertines en béton', 'Couvertines en tuiles', 'Évacuation assurée',
                      'Protection hydrofuge', 'Option retenue', 'Variante retenue'):
            assert label in paper, label
        assert '+24,00€' in ''.join(paper.split())
        assert page.title() == title
        assert loc('#choicePanel').is_visible()
        assert pick.input_value() == '1' and option.is_checked()
        assert not loc('#choiceConfirm').is_checked()
        assert page.evaluate('localStorage.getItem("baticraft.dossier.2")') == stored
        total('2736,00')

        for width in (960, 390, 320, 1440):
            page.set_viewport_size({'width': width, 'height': 1150})
            assert loc('#choicePanel').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), width
        loc('#choiceReset').click()
        assert pick.input_value() == '0' and not option.is_checked()
        assert loc('#choiceApply').is_disabled()
        for lot in loc('.choiceLot input').all():
            lot.uncheck()
        assert loc('#choiceError').inner_text() and loc('#choiceConfirm').is_disabled()
        assert loc('#choicePrint').is_disabled()
        run('close', '#modal .dialogbar')
        total('2736,00')
        run('clientChoices', '#quoteCommands')
        pick.select_option(value='1')
        option.check()
        loc('#choiceConfirm').check()
        loc('#choiceApply').click()
        total('2760,00')
        loc('#undo').click()
        total('2736,00')
        loc('#redo').click()
        total('2760,00')

        # L’acompte et le prix du devis d’origine sont conservés.
        ref = loc('#ref').inner_text()
        loc('#transferButton').click()
        loc('#saleKind').select_option(value='deposit')
        loc('#depositAmount').fill('300')
        run('confirmSale', '#modal')
        run('sourceQuote', '#sales')
        run('clientChoices', '#quoteCommands')
        assert ref + '-R01' in loc('#choiceApply').inner_text()
        pick.select_option(value='1')
        assert '2832,00€' in compact('#choiceTotals')
        loc('#choiceConfirm').check()
        loc('#choiceApply').click()
        assert loc('#ref').inner_text() == ref + '-R01'
        total('2832,00')
        with page.expect_download() as downloaded:
            run('backup', '#side')
        data = json.loads(downloaded.value.path().read_bytes())
        original = next(q for q in data['docs'] if q['ref'] == ref)
        assert any('Couvertines en tuiles' in r['name'] for g in original['groups'] for r in g['rows'])
        assert data['docs'][0]['deductions'] == original['deductions']
