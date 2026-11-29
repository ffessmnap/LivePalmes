"""Projection des résultats historiques vérifiés vers un lot NAP versionné."""

from hashlib import sha256
import json
import re
from unicodedata import normalize
from urllib.parse import urlsplit


def name_key(name):
    plain = normalize('NFD', name.lower())
    return ''.join(ch for ch in plain if re.fullmatch(r'[a-z0-9]', ch))


def national_identity(person, year, club):
    name = person.get('canonical') or person['n']
    birth = person.get('b') or f'{year}-{club}'
    return f"{person['s']}|{name_key(name)}|{birth}"


def identity(*parts):
    return sha256(json.dumps(parts, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()


def public_url(value):
    if isinstance(value, str):
        url = urlsplit(value)
        if url.scheme == 'https' and url.hostname and not url.username and not url.password:
            return value
    return None


def database_lot(national, international, selection_editions, figures, bindings, source_archive, identity_map=None):
    identity_map = {} if identity_map is None else identity_map
    if not isinstance(identity_map, dict) or any(
        not isinstance(value, str) or not re.fullmatch(r'[a-f0-9]{64}', generated)
        or not re.fullmatch(r'[a-f0-9]{64}', value) or generated == value
        for generated, value in identity_map.items()
    ):
        raise ValueError('Correspondances historiques invalides')
    people = {}
    generated_ids = {}
    awards = {}
    selections = {}
    sources = {}
    editions = {str(row['id']): row for row in source_archive['editions']}
    medals = {str(row['id']): row for row in source_archive['medailles']}

    def person(key, name, birth, aliases=()):
        generated = identity('person', key)
        person_id = identity_map.get(generated, generated)
        if generated_ids.setdefault(person_id, generated) != generated:
            raise ValueError('Deux identités historiques utilisent le même identifiant conservé')
        birth = int(birth) if str(birth).isdigit() else None
        entry = people.setdefault(person_id, dict(id=person_id, name=name, birthYear=birth, napId=None, aliases=set()))
        if birth and entry['birthYear'] and entry['birthYear'] != birth:
            raise ValueError('Années de naissance incompatibles dans une identité historique')
        entry['birthYear'] = entry['birthYear'] or birth
        entry['aliases'].update(alias.strip() for alias in (name, *aliases) if alias and alias.strip())
        return person_id

    def national_person(row, year, club):
        return person(national_identity(row, year, club), row.get('canonical') or row['n'], row.get('b'),
                      [row.get(field) for field in ('n', 'alias', 'sourceName')])

    def add_source(key, year, title, url, coverage=None):
        source_id = identity('source', *key)
        entry = dict(id=source_id, year=year, title=title, url=public_url(url), coverage=coverage)
        if source_id in sources and sources[source_id] != entry:
            raise ValueError('Sources historiques incompatibles pour le même document')
        sources[source_id] = entry
        return source_id

    documents = {}
    for doc in national['docs']:
        source_id = add_source(('FR', doc['id'], doc['year'], doc['disc']), doc['year'], doc['label'],
                               doc.get('url'), doc.get('stage'))
        documents.setdefault((doc['id'], doc['year']), []).append((doc['disc'], source_id))

    def add_award(key, **fields):
        award_id = identity('award', *key)
        entry = dict(id=award_id, **fields)
        if award_id in awards and awards[award_id] != entry:
            raise ValueError(f"Deux résultats se recouvrent pour {fields['year']} · {fields['event']}")
        awards[award_id] = entry

    for row, team in [(row, False) for row in national['rows']] + [(row, True) for row in national['teams']]:
        year, discipline, club = row['y'], row['d'], row['cl']
        club_key = row.get('club') or club
        if not club_key or club_key.strip() in ('-', '—', '–'):
            club_key = None
        members = row['members'] if team else [row]
        team_people = list(dict.fromkeys(national_person(member, year, club) for member in members))
        category = row.get('division') or row['c']
        entrants = [row.get('club') or club, row['n'], row['r']] if team else team_people
        found = documents.get((row['id'], year), [])
        source = next((key for water, key in found if water == discipline), found[0][1] if len(found) == 1 else None)
        add_award(('FR', row['id'], year, discipline, row['f'], row['e'], category, row['s'], *entrants),
                  circuit='FR', year=year, discipline=discipline, kind=row['f'] if team else 'Individuel',
                  event=row['e'], category=category, sex=row['s'], rank=row['r'], time=row.get('t') or None,
                  club=club_key, label=row['n'] if team else None,
                  source=source, page=row.get('p') or None, people=team_people)

    international_people = {}
    for key, row in international['people'].items():
        name = row['name']
        person_id = person(row.get('national') or key, name, row.get('birth'), row['aliases'])
        international_people[key] = person_id
        for edition_id in selection_editions[name]:
            edition = editions[edition_id]
            selections[person_id, edition_id] = dict(person=person_id, edition=edition_id,
                                                       year=edition['annee'], label=edition['titre'])

    for edition in international['editions']:
        edition_id = str(edition['id'])
        original = editions[edition_id]
        source = add_source(('EDF', edition_id), original['annee'], original['titre'], original.get('source'))
        for medal in edition['medals']:
            details = medals.get(str(medal['id']), {})
            medal_people = list(dict.fromkeys(international_people[key] for key in medal['athletes']))
            add_award(('EDF', edition_id, medal['id']), circuit='EDF', year=original['annee'],
                      discipline=medal['water'], kind='Individuel' if len(medal_people) == 1 else 'Collectif',
                      event=details.get('epreuveAffichee') or details.get('epreuve') or original['titre'],
                      category=details.get('categorie') or None, sex=None, rank=medal['rank'], time=details.get('temps') or None,
                      club=None, label=original['titre'], source=source, page=None, people=medal_people)

    bindings_by_id = {str(binding['id']): binding for binding in bindings}
    for nap_id, summary in figures.items():
        generated = identity('person', summary['athlete'])
        entry = people[identity_map.get(generated, generated)]
        entry['napId'] = int(nap_id)
        entry['aliases'].update(bindings_by_id[nap_id]['names'])
    for entry in people.values():
        entry['aliases'] = sorted(entry['aliases'])
    if identity_map.keys() - set(generated_ids.values()):
        raise ValueError('Correspondance devenue orpheline : vérifier l’identité dans le nouveau lot')

    clubs = sorted({award['club'] for award in awards.values() if award['club']})
    directory = [dict(id=club, name=national['clubs'].get(club, {}).get('name') or club) for club in clubs]
    return dict(format=1, people=sorted(people.values(), key=lambda x: x['id']), clubs=directory,
                awards=sorted(awards.values(), key=lambda x: x['id']),
                selections=[selections[key] for key in sorted(selections)],
                sources=sorted(sources.values(), key=lambda x: x['id']))
