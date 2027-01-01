"""Generate Nexus schema docs from a private, disposable PostgreSQL 17 cluster."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
MIGRATIONS = sorted((ROOT / 'backend/migrations').glob('[0-9]*.sql'))


def catalog():
    # Ignore all inherited PG connection settings. Do not open a TCP listener.
    with tempfile.TemporaryDirectory(prefix='erd-', dir='/tmp') as tmp:
        def run(*cmd, sql=None):
            return subprocess.run(cmd, check=True, text=True, input=sql,
                                  env={'PATH': os.environ['PATH'], 'HOME': tmp, 'LC_ALL': 'C'},
                                  stdout=subprocess.PIPE).stdout

        data = tmp + '/pg'
        if not run('initdb', '--version').startswith('initdb (PostgreSQL) 17.'):
            raise SystemExit('Put PostgreSQL 17 binaries first on PATH.')
        run('initdb', '-D', data, '-A', 'trust', '-E', 'UTF8', '--no-locale', '--no-sync')
        run('pg_ctl', '-D', data, '-l', tmp + '/log', '-o',
            f"-F -k {tmp} -c listen_addresses='' -c timezone=UTC", '-w', 'start')
        try:
            psql = ['psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', tmp, '-d', 'postgres']
            run(*psql, '-1', '-f', '-', sql='\n'.join(p.read_text().split('-- Down Migration')[0] for p in MIGRATIONS))
            return json.loads(run(*psql, sql=(HERE / 'catalog.sql').read_text()))
        finally:
            run('pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop')


GROUPS = {
    'Identity and topics': 'users user_profiles user_settings topics user_topic_progress share_links',
    'Rooms': 'study_rooms room_members room_topics room_invites',
    'Sessions and focus': 'room_sessions session_participants session_goals pomodoro_cycles pomodoro_segments',
    'Media calls': 'media_epochs media_provider_rooms media_provider_participants',
    'Messages and questions': 'room_messages message_reactions message_mentions questions question_votes board_questions board_answers',
    'Groups and social': 'study_groups group_members group_invitations user_follows buddy_lists buddy_suggestions activity_feed activity_sharing',
    'Study materials': 'study_plans notes posts post_marks',
    'Progress and challenges': 'achievements user_achievements user_daily_metrics group_weeks group_focus group_challenges friend_ranking desks surprise_draws',
    'Events and moderation': 'domain_events notifications reports admin_actions',
}
GROUPS = {label: names.split() for label, names in GROUPS.items()}
ACTIONS = {'a': 'no action', 'r': 'restrict', 'c': 'cascade', 'n': 'set null', 'd': 'set default'}


def keys(table, kinds):
    return [c['keys'] for c in table['constraints'] if c['kind'] in kinds]


def links(schema):
    for name, table in schema.items():
        required = {a['name'] for a in table['columns'] if a['required']}
        for c in table['constraints']:
            if c['kind'] == 'f':
                if len(c['keys']) != 1:
                    raise ValueError(f"Extend diagram labels for composite FK {c['name']}")
                yield (name, c, c['keys'] in keys(table, 'pu'), c['keys'][0] in required)


def diagram(schema, tables):
    lines = ['erDiagram']
    for name in tables:
        table = schema[name]
        lines.append('    ' + name + ' {')
        for col in table['columns']:
            field = col['name']
            tags = [label for kind, label in [('p', 'PK'), ('f', 'FK'), ('u', 'UK')]
                    if [field] in keys(table, kind) or
                    (kind == 'p' and any(field in key for key in keys(table, 'p')))]
            if tags:
                kind = col['type'].split('(')[0].replace('character varying', 'varchar').replace('timestamp with time zone', 'timestamptz')
                lines.append(f"        {kind} {field} {', '.join(tags)}")
        lines.append('    }')
    for name, c, unique, required in links(schema):
        if name in tables:
            parent = '||' if required else '|o'
            child = 'o|' if unique else 'o{'
            identifying = any(c['keys'][0] in pk for pk in keys(schema[name], 'p'))
            line = '--' if identifying else '..'
            lines.append(f'    {c["parent"]} {parent}{line}{child} {name} : "{c["keys"][0]}"')
    return '\n'.join(lines)


def dbml(schema):
    out = ['// Generated from PostgreSQL. See dictionary.md for exact DDL constraints and indexes.']
    for group, names in GROUPS.items():
        for name in names:
            table = schema[name]
            out.append(f'\nTable {name} {{')
            for col in table['columns']:
                field = col['name']
                opts = []
                if [field] in keys(table, 'p'):
                    opts.append('pk')
                if col['required']:
                    opts.append('not null')
                if [field] in keys(table, 'u'):
                    opts.append('unique')
                if col['identity']:
                    opts.append('increment')
                if col['default']:
                    opts.append(f"default: `{col['default']}`")
                settings = ' [' + ', '.join(opts) + ']' if opts else ''
                out.append(f'  {field} "{col["type"]}"{settings}')
            composite = [c for c in table['constraints'] if c['kind'] in 'pu' and len(c['keys']) > 1]
            if composite:
                out.append('  indexes {')
                for c in composite:
                    tag = 'pk' if c['kind'] == 'p' else 'unique'
                    out.append(f"    ({', '.join(c['keys'])}) [{tag}]")
                out.append('  }')
            out.append('}')
        out.extend(['\nTableGroup ' + group.replace(' ', '_') + ' {', *['  ' + n for n in names], '}'])
    out.append('')
    for name, c, unique, _ in links(schema):
        rel = '-' if unique else '<'
        out.append(f"Ref: {c['parent']}.{c['refs'][0]} {rel} {name}.{c['keys'][0]} "
                   f"[delete: {ACTIONS[c['delete']]}, update: {ACTIONS[c['update']]}]")
    return '\n'.join(out)


def dictionary(schema):
    out = ['# PostgreSQL data dictionary', '[Schema overview](../database-design.md)',
           'Types and defaults come from PostgreSQL 17. A dash means no declared default. '
           'Constraint definitions include composite keys. Additional indexes and application triggers follow each table.']
    for name, table in schema.items():
        fields = ['| Column | Type | Nullable | Default or identity |', '|---|---|---|---|']
        for col in table['columns']:
            value = col['default']
            if col['identity']:
                value = 'GENERATED ' + ('ALWAYS' if col['identity'] == 'a' else 'BY DEFAULT') + ' AS IDENTITY'
            default = f'`{value}`' if value else '—'
            fields.append(f"| `{col['name']}` | `{col['type']}` | {'No' if col['required'] else 'Yes'} | {default} |")
        definitions = [c['name'] + '  ' + c['sql'] for c in table['constraints']]
        definitions += (table['indexes'] or []) + (table['triggers'] or [])
        out.extend(['## ' + name, '\n'.join(fields), '```text\n' + '\n'.join(definitions) + '\n```'])
    return '\n\n'.join(out)


def documents(schema):
    names = sum(GROUPS.values(), [])
    if set(names) != set(schema) or len(names) != len(schema):
        raise SystemExit(f'Assign each table to one group. Check {set(names) ^ set(schema)} and duplicates.')
    count = len(list(links(schema)))
    fields = sum(len(t['columns']) for t in schema.values())
    version = MIGRATIONS[-1].stem
    overview = f"""# Nexus database design

PostgreSQL 17 · **{len(schema)} tables** · **{fields} columns** · **{count} foreign keys** · through [`{version}`](../backend/migrations/{version}.sql)

This describes a fresh installation of the [SQL migrations](../backend/migrations/) on this branch.
The deployed database may differ. The migration log, Redis state and Supabase system schemas are outside this model.

- [Interactive table explorer](erd/explorer.html) — download and open locally to inspect incoming and outgoing references.
- [Complete Mermaid ERD](erd/nexus.mmd) — all tables and foreign keys in one diagram.
- [DBML for dbdiagram.io](erd/nexus.dbml) — tables, types, defaults, primary and unique keys and FK actions.
- [Data dictionary](erd/dictionary.md) — exact types, nullability, identity, checks, additional indexes and triggers.

## Reading the diagrams

Each section shows the keys of its own tables and every outgoing foreign key. A name without fields refers to a table in another section.
A circle means optional, a bar means one and a fork means many. Solid lines mark foreign keys in a primary key.
Labels name the referencing column. UK marks a single-column unique constraint. See the dictionary for composite and conditional uniqueness.

For example, one user may have zero or one study plan. Each plan requires one user. Deleting the user cascades to the plan.
The plan stores items in JSON. Its `current_id` has no database foreign key.
Similarly, `domain_events` stores identifiers without foreign keys. Only declared relationships appear here.
A group can have many rooms over time. A partial unique index limits each group to one active room.

## Browse by area

| Area | Tables | Foreign keys |
|---|---|---:|"""
    sections = []
    for group, tables in GROUPS.items():
        refs = sum(n in tables for n, *_ in links(schema))
        links_md = ', '.join(f'[`{n}`](erd/dictionary.md#{n})' for n in tables)
        overview += f"\n| [{group}](#{group.lower().replace(' ', '-')}) | {links_md} | {refs} |"
        sections.append(f"## {group}\n\n```mermaid\n{diagram(schema, tables)}\n```")
    sections.append("""## Regenerate and verify

Run from the repository root with Python 3 and PostgreSQL 17 utilities on PATH, including the citext and uuid-ossp extensions.
Use a non-root account. The script starts a disposable cluster on a private Unix socket, applies the SQL files in order,
reads PostgreSQL catalogs and shuts down the cluster. It uses no application credentials.

```sh
python3 scripts/erd/generate.py
python3 scripts/erd/generate.py --check
```

When a migration adds or removes a table, update GROUPS in [the generator](../scripts/erd/generate.py).
Commit the generated files with the migration. The check exits nonzero for stale output.""")
    return {'database-design.md': '\n\n'.join([overview, *sections]),
            'erd/nexus.mmd': diagram(schema, names),
            'erd/nexus.dbml': dbml(schema),
            'erd/dictionary.md': dictionary(schema),
            'erd/explorer.html': (HERE / 'explorer.html').read_text()
            .replace('__VERSION__', version).replace('__GROUPS__', json.dumps(GROUPS))
            .replace('__SCHEMA__', json.dumps(schema, ensure_ascii=False).replace('<', r'\u003c'))}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    stale = []
    for filename, contents in documents(catalog()).items():
        path = ROOT / 'docs' / filename
        text = contents.rstrip() + '\n'
        if args.check:
            if not path.exists() or path.read_text() != text:
                stale.append(filename)
        else:
            path.parent.mkdir(exist_ok=True)
            path.write_text(text)
    if stale:
        raise SystemExit('Outdated schema docs: ' + ', '.join(stale))
