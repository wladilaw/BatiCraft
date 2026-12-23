"""Contrôler le magasin et les imputations depuis les écrans du dossier de démonstration."""

from datetime import datetime, timezone


def check_stock(browser, url, errors, requests):
    """Les coûts suivent le chantier imputé et le stock suit le lieu de prélèvement."""
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator
        loc('#hubChart').wait_for()
        first, second = 'EX-D101', 'EX-D102'
        row = loc('#stockRows tr[data-code="CIM-25"]')
        movement = loc('#stockRows tr').filter(has_text='Enduit de façade')

        def click(action, scope='#modal'):
            loc(f'{scope} [data-act="{action}"]').click()

        def tab(name):
            loc(f'[data-act=stockTab][data-key="{name}"]').click()

        def stock(site=''):
            click('stock', '#side')
            if site:
                loc('#stockSite').select_option(value=site)
            loc('#stockSearch').fill('CIM-25')

        def quantity():
            return int(row.locator('.stockQuantity').inner_text().split()[0])

        def site_cost(site):
            stock(site)
            click('siteOpen', '#sales')
            return int(''.join(c for c in loc('#siteCost').inner_text() if c.isdigit()))

        def start(op):
            row.locator('[data-act=stockMove]').click()
            loc('#stockOp').select_option(value=op)

        original_a = site_cost(first)
        original_b = site_cost(second)

        # STK-001. Une tentative de surconsommation ne peut pas altérer le solde.
        stock()
        assert quantity() == 20
        start('out')
        loc('#stockQty').fill('21')
        click('stockSave')
        assert 'insuffisant' in loc('#stockError').inner_text()
        loc('#stockQty').fill('7')
        click('stockSave')
        assert quantity() == 13

        # STK-002. L'inventaire saisit le réel et le journal enregistre l'écart.
        click('stockInventory', '#sales')
        count = loc('#stockCounts input[data-code="CIM-25"]')
        count.fill('12,1234')
        click('stockBatchSave')
        assert 'Corrigez' in loc('#stockError').inner_text()
        count.fill('12')
        assert loc('#stockGap0').inner_text() == '−1'
        assert '1 correction' in loc('#stockPreview').inner_text()
        click('stockBatchSave')
        assert quantity() == 12

        # AVA-003. Le transfert physique ne consomme rien.
        start('transfer')
        loc('#stockTo').select_option(value=first)
        loc('#stockQty').fill('6')
        click('stockSave')
        assert quantity() == 6
        assert site_cost(first) == original_a
        stock(first)
        assert quantity() == 6
        assert 'PMP chantier' in row.inner_text()

        # STK-006. Une saisie de 48 € à 12 € l'unité doit prélever quatre sacs.
        start('consume')
        loc('#stockTo').select_option(value=first)
        loc('#stockTo').select_option(value=second)
        loc('#stockFrom').select_option(value='')
        assert loc('#stockTo').input_value() == second
        loc('#stockFrom').select_option(value=first)
        loc('#stockTo').select_option(value=first)
        loc('#stockMode').select_option(value='amount')
        loc('#stockAmount').fill('48')
        assert loc('#stockPreview').inner_text().startswith('4 u')
        loc('#stockNote').fill('Enduit de façade')
        click('stockSave')
        assert quantity() == 2
        assert site_cost(first) == original_a + 4800

        # STK-004. Une réaffectation ne doit pas prélever la quantité une seconde fois.
        stock(first)
        tab('journal')
        movement.locator('[data-act=stockReassign]').click()
        loc('#stockTo').select_option(value=second)
        loc('#stockNote').fill('Correction du chantier imputé')
        click('stockReplace')
        assert loc('#stockSite').input_value() == second
        assert movement.count() == 1
        assert site_cost(first) == original_a
        assert site_cost(second) == original_b + 4800
        stock(first)
        assert quantity() == 2

        # STK-005. L'annulation exige un motif et rend les quatre sacs à la source.
        tab('journal')
        movement.locator('[data-act=stockVoid]').click()
        click('stockConfirmVoid')
        assert 'motif' in loc('#stockError').inner_text()
        loc('#stockNote').fill('Consommation fictive')
        click('stockConfirmVoid')
        assert movement.count() == 0
        tab('items')
        assert quantity() == 6
        assert site_cost(second) == original_b

        # ACH-005. Le stock du dépôt ne doit pas couvrir un manque local.
        stock(first)
        row.locator('[data-act=stockTarget]').click()
        loc('#stockTargetQty').fill('10')
        click('stockTargetSave')
        tab('needs')
        assert '4 u' in row.inner_text()
        assert row.locator('[data-act=buyRestock]').get_attribute('data-site') == first

        # AVA-006. Le coût augmente sans mouvement de marchandises.
        tab('items')
        loc('#stockSearch').fill('')
        loc('.stockShortcuts [data-op=freight]').click()
        loc('#stockAmount').fill('60')
        loc('#stockNote').fill('Transport exceptionnel')
        click('stockSave')
        assert 'Transport exceptionnel' in loc('#stockRows').inner_text()
        assert site_cost(first) == original_a + 6000
        stock(first)
        assert quantity() == 6
