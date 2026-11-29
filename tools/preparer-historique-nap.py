"""Préparer le lot statique de l'historique pour TEST à partir d'un export vérifié."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
from shutil import copyfile
import subprocess
from unicodedata import normalize
from nap_history_archive import database_lot, national_identity


ROUTE = '/docs/historique-nap-test/'
BIRTH_KEYS = {'b', 'birth', 'birthdate', 'birthyear', 'naissance', 'annéenaissance',
              'anneenaissance', 'datedenaissance'}
LOCAL_LINKS = re.compile(r'file://|[a-z]:[/\\]Users[/\\]|[a-z]:[/\\]Documents[/\\]', re.I)


def word_key(name):
    plain = ''.join(char for char in normalize('NFD', name.lower())
                    if not '\u0300' <= char <= '\u036f')
    return tuple(sorted(re.findall(r'[a-z0-9]+', plain)))


def script_pattern(ident):
    return rf'<script type="application/json" id="{re.escape(ident)}">(.*?)</script>'


def read_script(text, ident):
    matches = re.findall(script_pattern(ident), text, re.S)
    if len(matches) != 1:
        raise ValueError(f'Bloc {ident} absent ou dupliqué')
    return json.loads(matches[0])


def check_data(data):
    if isinstance(data, dict):
        for field, value in data.items():
            key = re.sub(r'[^a-zé]', '', field.lower())
            if key in BIRTH_KEYS and value not in (None, '', 0, '?'):
                values = value if isinstance(value, list) else [value]
                if not all(re.fullmatch(r'(?:18|19|20)\d{2}', str(year)) for year in values):
                    raise ValueError(f'Année seule attendue pour {field}')
            if key in {'identitykey', 'licence', 'licensenumber', 'email', 'phone', 'local'}:
                raise ValueError(f'Champ absent de l’export public attendu pour {field}')
            check_data(value)
    elif isinstance(data, list):
        for item in data:
            check_data(item)
    elif isinstance(data, str) and LOCAL_LINKS.search(data):
        raise ValueError('Un chemin local figure dans les données')


def summaries(national, international, bindings, selection_editions):
    names = {}
    by_alias = defaultdict(set)
    national_medals = defaultdict(Counter)
    national_rows = defaultdict(list)

    def attach(result, year, club, rank):
        primary = result.get('canonical') or result['n']
        birth = result.get('b')
        ident = national_identity(result, year, club)
        names.setdefault(ident, primary)
        national_rows[ident].append(result)
        for alias in (primary, result['n'], result.get('alias'), result.get('sourceName')):
            if birth and alias:
                by_alias[word_key(alias), int(birth), result['s']].add(ident)
        national_medals[ident][rank] += 1

    for row in national['rows']:
        attach(row, row['y'], row['cl'], row['r'])
    for team in national['teams']:
        for member in team['members']:
            attach(member, team['y'], team['cl'], team['r'])

    people = international['people']
    for ident, person in people.items():
        linked = person.get('national') or ident
        names.setdefault(linked, person['name'])
        if person.get('birth'):
            for alias in [person['name'], *person['aliases']]:
                by_alias[word_key(alias), int(person['birth']), ''].add(linked)
    links = {}
    redirects = {}
    used = set()
    for binding in bindings:
        live_id = str(binding['id'])
        if not re.fullmatch(r'\d{1,10}', live_id) or live_id in links:
            raise ValueError('Identifiant LivePalmes invalide ou dupliqué')
        sex = {'F':'F', 'M':'H'}[binding['sex']]
        candidates = set()
        for alias in binding['names']:
            key = word_key(alias), int(binding['birthYear'])
            candidates.update(by_alias[(*key, sex)])
            candidates.update(by_alias[(*key, '')])
        reviewed = binding.get('historicalIdentities')
        if reviewed:
            ident = binding['preferredHistoricalIdentity']
            if candidates != set(reviewed) or ident not in candidates or not national_rows[ident]:
                raise ValueError(f'Les alias vérifiés ont changé pour {live_id}')
            for other in candidates - {ident}:
                redirects[other] = ident
                for row in national_rows[other]:
                    row['canonical'] = names[ident]
                national_medals[ident].update(national_medals.pop(other, Counter()))
        elif len(candidates) == 1:
            ident, = candidates
        else:
            raise ValueError(f'Rapprochement historique non unique pour {live_id}: {len(candidates)}')
        if ident in used:
            raise ValueError('Une identité historique est liée à deux fiches LivePalmes')
        used.add(ident)
        links[live_id] = ident

    for ident, person in people.items():
        target = redirects.get(person.get('national') or ident)
        if target:
            person['national'] = target
    international_medals = defaultdict(set)
    international_selections = defaultdict(set)
    for ident, person in people.items():
        linked = person.get('national') or ident
        international_selections[linked].update(selection_editions[person['name']])
    for edition in international['editions']:
        for award in edition['medals']:
            for ident in award['athletes']:
                linked = people[ident].get('national') or ident
                international_medals[linked].add((award['id'], int(award['rank'])))

    result = {}
    for live_id, ident in links.items():
        if ident in redirects:
            raise ValueError('Une identité regroupée est déjà liée à une autre fiche')
        intl = Counter(rank for _, rank in international_medals[ident])
        result[live_id] = dict(
            name=names[ident], athlete=ident,
            international=[intl[rank] for rank in (1, 2, 3)],
            selections=len(international_selections[ident]),
            national=[national_medals[ident][rank] for rank in (1, 2, 3)],
        )
    return result


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n',
                    encoding='utf-8')


def build(source, bindings, output, prepare_database=False, identity_map=None):
    html = source.read_text(encoding='utf-8-sig')
    if LOCAL_LINKS.search(html):
        raise ValueError('Partir de la version d’aperçu Web, sans chemins locaux')
    archive = {key: read_script(html, key)
               for key in ('data', 'international-data', 'international-document')}
    national = archive['data']
    if {'issues', 'distanceSources'}.intersection(national):
        raise ValueError('Un relevé privé figure dans le lot')
    check_data(national)
    check_data(archive['international-data'])
    check_data(read_script(archive['international-document'], 'archive'))
    international = archive['international-data']
    selections = subprocess.run(
        ['node', str(Path(__file__).with_name('historique-nap-selections.js'))],
        input=json.dumps(dict(
            archive=archive['international-document'],
            names=sorted({person['name'] for person in international['people'].values()}),
        ), ensure_ascii=False),
        encoding='utf-8', capture_output=True, timeout=60,
    )
    if selections.returncode:
        raise ValueError(f'Calcul des sélections impossible\n{selections.stderr.strip()}')
    selection_editions = json.loads(selections.stdout)
    figures = summaries(national, international, bindings, selection_editions)
    if prepare_database:
        lot = database_lot(national, international, selection_editions, figures, bindings,
                           read_script(archive['international-document'], 'archive'), identity_map)

    scripts = re.findall(r'<script>(.*?)</script>', html, re.S)
    if len(scripts) != 1:
        raise ValueError('Script principal absent ou dupliqué')
    html = html.replace('<script>' + scripts[0] + '</script>', '')
    for key in archive:
        html = re.sub(script_pattern(key), f'<script type="application/json" id="{key}"></script>', html,
                      count=1, flags=re.S)
    if '<head>' not in html:
        html = html.replace('<html lang="fr">', '<html lang="fr"><head>', 1)
        html = html.replace('<body class="palmares-preview">', '</head>\n<body class="palmares-preview">', 1)
    html = html.replace('<head>', '<head>\n<meta name="robots" content="noindex, nofollow">\n'
        '<link rel="stylesheet" href="/assets/public/livepalmes-public-shell.css?v=20261119-a6-1">\n'
        '<script defer src="/assets/livepalmes-environment.js?v=20261009-nap-source-2"></script>\n'
        '<script defer src="/assets/public/livepalmes-public-shell.js?v=20261126-records-regionaux"></script>\n'
        f'<script defer src="{ROUTE}charger.js"></script>\n')
    html = html.replace('<body class="palmares-preview">', '<body class="palmares-preview public-shell-page" '
        'data-public-section="performances" data-public-label="Historique de la nage avec palmes">')
    if f'src="{ROUTE}charger.js"' not in html or '</head>' not in html:
        raise ValueError('Le modèle HTML ne permet pas de charger l’archive')
    html = html.replace('<header class="page-header">', '<header class="page-header" style="margin-top:.45rem">'
        '<a href="/performances/nageur.html" rel="up">Recherche nageur LivePalmes</a>')
    html = html.replace('</header><div class="history-nav-row">',
                        '</header><p id="archive-loading" role="status">Chargement de l’historique…</p><div class="history-nav-row">')

    output.mkdir(parents=True, exist_ok=True)
    (output/'bilans').mkdir(exist_ok=True)
    (output/'historique.html').write_text(html, encoding='utf-8')
    (output/'interface.js').write_text(scripts[0], encoding='utf-8')
    copyfile(Path(__file__).with_name('historique-nap-charger.js'), output/'charger.js')
    write_json(output/'historique.json', archive)
    if prepare_database:
        write_json(output/'lot-nap.json', lot)
    for stale in (output/'bilans').glob('*.json'):
        if stale.stem not in figures and re.fullmatch(r'\d{1,10}', stale.stem):
            stale.unlink()
    for ident, summary in figures.items():
        write_json(output/'bilans'/f'{ident}.json', summary)
    print(f"{len(national['rows'])} médailles nationales individuelles, {len(national['teams'])} places collectives, "
          f"{len(figures)} fiches rapprochées.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('preview', type=Path)
    parser.add_argument('bindings', type=Path, help='Registre privé hors du dépôt')
    parser.add_argument('--output', type=Path, required=True, help='Dossier de travail hors du dépôt public')
    parser.add_argument('--prepare-database', action='store_true', help='Générer aussi le lot pour l’import à blanc')
    parser.add_argument('--identity-map', type=Path, help='Correspondances historiques vérifiées lors d’une correction')
    args = parser.parse_args()
    output = args.output.resolve()
    if output.is_relative_to(Path(__file__).resolve().parents[1]):
        raise SystemExit('L’export réel doit rester hors du dépôt public.')
    if args.identity_map and not args.prepare_database:
        parser.error('--identity-map exige --prepare-database')
    identity_map = json.loads(args.identity_map.read_text(encoding='utf-8-sig')) if args.identity_map else None
    build(args.preview, json.loads(args.bindings.read_text(encoding='utf-8-sig')), output, args.prepare_database, identity_map)


if __name__ == '__main__':
    main()
