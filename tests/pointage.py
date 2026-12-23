"""Parcours hors ligne d'une feuille d'heures depuis le planning."""

import csv
from datetime import datetime, timezone


def check_hours(browser, url, errors, requests):
    """CHA-006, AVA-005 et MOB-002 sur une semaine de démonstration sans autre intervention."""
    with browser.new_context(offline=True, viewport={'width': 1440, 'height': 1024}) as ctx:
        ctx.on('request', lambda r: requests.append(r.url) if r.url.startswith('http') else None)
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.clock.set_fixed_time(datetime(2026, 12, 23, 12, tzinfo=timezone.utc))
        page.goto(url)
        loc = page.locator
        loc('#hubChart').wait_for()

        def click(action, scope='#sales'):
            loc(f'{scope} [data-act="{action}"]').click()

        def shift(date, time, minutes, task, meal=False):
            click('planNew')
            loc('#planRef').select_option(value='EX-D101')
            loc('#planPerson').fill('Nora')
            loc('#planTask').fill(task)
            loc('#planDate').fill(date)
            loc('#planTime').fill(time)
            loc('#planMinutes').fill(str(minutes))
            loc('#planRate').fill('20')
            if meal:
                loc('#planMeal').check()
            click('planSave', '#modal')

        def export():
            with page.expect_download() as downloaded:
                click('planCsv')
            assert downloaded.value.suggested_filename == 'BatiCraft-pointages-2026-12-14.csv'
            with downloaded.value.path().open(encoding='utf-8-sig', newline='') as f:
                return list(csv.DictReader(f, delimiter=';'))

        click('planning', '#side')
        click('planHoursView')
        shift('2026-12-14', '08:00', 180, 'Protection', meal=True)
        shift('2026-12-14', '11:00', 300, 'Enduit')
        shift('2026-12-15', '08:00', 420, 'Ponçage')
        nora = loc('.hourEmployee[data-person="nora"]')
        assert '0 h / 15 h' in nora.inner_text()
        assert loc('[data-act=planCsv]').is_disabled()

        # L'intervention est dupliquée pour un second compagnon sans copier son panier.
        nora.locator('.hourTask').filter(has_text='Protection').locator('.hourLine').click()
        click('planCrew', '#modal')
        assert loc('#planPerson').input_value() == ''
        assert not loc('#planMeal').is_checked()
        loc('#planPerson').fill('Arthur')
        loc('#planRate').fill('25')
        click('planSave', '#modal')
        assert loc('.hourEmployee').count() == 2

        # Le lot est contrôlé avant de remplacer les quatre créneaux, sans les doubler.
        click('planWeekReview')
        assert loc('#hourChecks input').count() == 4
        loc('#hourCheck').uncheck()
        click('planWeekSave', '#modal')
        assert 'Sélectionnez' in loc('#planError').inner_text()
        loc('#hourCheck').check()
        assert '18 h · 1 panier · 375,00 €' in loc('#planReview').inner_text()
        click('planWeekSave', '#modal')
        assert loc('.hourLine.isDone').count() == 4
        assert loc('[data-act=planWeekReview]').is_disabled()
        assert '2 jours · 1 panier' in nora.inner_text()
        assert '15 h / 15 h' in nora.inner_text()
        assert '3 h / 3 h' in loc('.hourEmployee[data-person="arthur"]').inner_text()
        assert '375,00 €' in loc('#hoursSummary').inner_text()

        rows = export()
        assert len(rows) == len({row['Identifiant'] for row in rows}) == 4
        assert {row['Chantier'] for row in rows} == {'EX-D101'}
        assert sum(int(row['Paniers']) for row in rows) == 1
        assert sum(int(row['Minutes']) for row in rows if row['Salarié'] == 'Nora') == 900
        assert sum(int(row['Minutes']) for row in rows if row['Salarié'] == 'Arthur') == 180

        loc('#planFilter').select_option(value='nora')
        assert {row['Salarié'] for row in export()} == {'Nora'}
        click('planGridView')
        assert loc('.planCard.isDone').count() == 3
