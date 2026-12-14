import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openPins(state) {
  const dir = join(state, 'private');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (
    let path = realpathSync(dir);
    path !== dirname(path);
    path = dirname(path)
  ) {
    if (existsSync(join(path, '.git')))
      throw new Error('Proposal state must be outside git');
  }
  const db = new DatabaseSync(join(dir, 'proposals.sqlite'));
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS renders (
      version TEXT PRIMARY KEY, frame TEXT, name TEXT, geometry TEXT, png BLOB
    );
    CREATE TABLE IF NOT EXISTS pins (
      id TEXT PRIMARY KEY, version TEXT, element TEXT, statement TEXT,
      lasting INTEGER, created TEXT, resolved TEXT
    );`);
  const config = join(dir, 'review.json');
  const origin = existsSync(config)
    ? JSON.parse(readFileSync(config, 'utf8')).origin
    : null;
  function latest(frame) {
    return db
      .prepare(
        'SELECT version,name,geometry FROM renders WHERE frame=? ORDER BY rowid DESC LIMIT 1'
      )
      .get(frame);
  }
  function list(frame) {
    return db
      .prepare(`SELECT pins.*, pins.rowid AS seq, geometry FROM pins JOIN renders USING(version)
      WHERE frame=? ORDER BY pins.rowid`)
      .all(frame)
      .map(({ geometry, ...pin }) => {
        const { w, h, nodes } = JSON.parse(String(geometry));
        return {
          ...pin,
          resolved: pin.resolved,
          bounds: nodes.find(n => n.id === pin.element),
          frameWidth: w,
          frameHeight: h,
        };
      });
  }
  function exportRules() {
    const canon = join(dir, 'canon');
    mkdirSync(canon, { recursive: true });
    const path = join(canon, 'design-rule-candidates.jsonl');
    const rows = db
      .prepare('SELECT * FROM pins WHERE lasting=1 ORDER BY rowid')
      .all();
    const content = rows
      .map(p =>
        JSON.stringify({
          id: `DRC-${p.id}`,
          statement: p.statement,
          proposedClass: 'strong-default',
          sources: [{ class: 'founder', title: `Pen pin ${p.id}` }],
          proposedAt: p.created,
        })
      )
      .join('\n');
    writeFileSync(`${path}.tmp`, content ? `${content}\n` : '');
    renameSync(`${path}.tmp`, path);
  }
  return {
    close: () => db.close(),
    sequence(frame) {
      return Number(
        db
          .prepare(
            'SELECT max(pins.rowid) AS seq FROM pins JOIN renders USING(version) WHERE frame=?'
          )
          .get(frame).seq
      );
    },
    atLimit() {
      return (
        Number(
          db
            .prepare(
              "SELECT count(*) AS total FROM pins WHERE created >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')"
            )
            .get().total
        ) >= 30
      );
    },
    latest,
    list,
    exportRules,
    image(version) {
      const png = db
        .prepare('SELECT png FROM renders WHERE version=?')
        .get(version)?.png;
      return png instanceof Uint8Array ? Buffer.from(png) : null;
    },
    publish(frame, name, facts, png, closed) {
      const version = randomUUID();
      const geometry = JSON.stringify({
        w: facts.w,
        h: facts.h,
        nodes: facts.nodes
          .filter(n => n.d > 0 && n.w > 0 && n.h > 0)
          .map(({ id, nm, t, x, y, w, h, d }) => ({
            id,
            label: nm || t,
            x,
            y,
            w,
            h,
            d,
          })),
      });
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('INSERT INTO renders VALUES(?,?,?,?,?)').run(
          version,
          frame,
          name,
          geometry,
          png
        );
        for (const id of closed)
          db.prepare(
            'UPDATE pins SET resolved=? WHERE id=? AND resolved IS NULL'
          ).run(version, id);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return `${origin ?? ''}/proposal/${encodeURIComponent(frame)}`;
    },
    add(frame, { id, version, element, statement, lasting }) {
      const current = latest(frame);
      if (
        !current ||
        current.version !== version ||
        !JSON.parse(String(current.geometry)).nodes.some(
          n => n.id === element
        ) ||
        typeof statement !== 'string' ||
        !statement.trim() ||
        statement.length > 2000 ||
        typeof id !== 'string' ||
        !/^[a-f0-9-]{36}$/.test(id) ||
        typeof lasting !== 'boolean'
      )
        return false;
      db.prepare(`INSERT OR IGNORE INTO pins VALUES(?,?,?,?,?,?,NULL)`).run(
        id,
        version,
        element,
        statement,
        Number(lasting),
        new Date().toISOString()
      );
      if (lasting) exportRules();
      writeFileSync(join(dir, 'pin-event'), id);
      return true;
    },
  };
}
