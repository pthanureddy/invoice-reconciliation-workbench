import { DatabaseSync } from 'node:sqlite';

// Fictional buyer contracts. Both profiles settle in EUR.
export const profiles = {
  FR: { reference: /^PO-[0-9]{5}$/, hint: 'PO-12345' },
  DE: { reference: /^CC-[A-Z]{3}$/, hint: 'CC-BER' }
};
export class Invalid extends Error {}
export class Conflict extends Error {}

function integer(value: unknown, max: number, min = 0): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    throw new Invalid('Expected integer from ' + min + ' to ' + max);
  return value;
}

function reconcile(value: unknown) {
  if (!value || typeof value !== 'object') throw new Invalid('Expected invoice object');
  const {market, supplier, number, reference, lines, total} = value as Record<string, unknown>;
  if (market !== 'FR' && market !== 'DE') throw new Invalid('Unknown market');
  for (const key of [supplier, number])
    if (typeof key !== 'string' || !/^[A-Z0-9-]{1,40}$/.test(key))
      throw new Invalid('Use uppercase letters, digits or hyphens for supplier and number');
  if (typeof reference !== 'string' || reference.length > 60)
    throw new Invalid('Expected a short reference string');
  if (!Array.isArray(lines) || !lines.length || lines.length > 100)
    throw new Invalid('Supply 1 to 100 lines');
  const items = lines.map(line => {
    const net = integer(line?.net, 100000000, 1);
    const rate = integer(line?.rate, 10000);
    // Round half up per line. Products stay within safe integer bounds.
    return {net, rate, tax: Math.floor((net * rate + 5000) / 10000)};
  });
  const expected = items.reduce((sum, line) => sum + line.net + line.tax, 0);
  const declared = integer(total, 20000000000);
  const issues = [];
  if (!profiles[market].reference.test(reference)) issues.push('Expected ' + profiles[market].hint + ' format');
  if (expected !== declared) issues.push('Gross total mismatch');
  return {market, supplier: String(supplier), number: String(number), reference, items,
    expected, declared, delta: declared - expected, issues};
}

export function ledger(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS invoices (
    market TEXT, supplier TEXT, number TEXT, payload TEXT NOT NULL,
    expected INTEGER NOT NULL, declared INTEGER NOT NULL,
    flagged INTEGER NOT NULL CHECK(flagged IN (0,1)),
    PRIMARY KEY(market,supplier,number)
  ) STRICT`);
  const insert = db.prepare('INSERT INTO invoices VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING');
  const lookup = db.prepare('SELECT payload FROM invoices WHERE market=? AND supplier=? AND number=?');
  return {
    close: () => db.close(),
    report: () => db.prepare(`SELECT market, count(*) AS invoices, sum(flagged) AS exceptions,
      sum(expected) AS expected, sum(declared) AS declared,
      sum(abs(declared-expected)) AS discrepancy
      FROM invoices GROUP BY market ORDER BY market`).all(),
    importBatch(input: unknown) {
      if (!Array.isArray(input) || input.length < 1 || input.length > 100)
        throw new Invalid('Send an array of 1 to 100 invoices');
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = input.map((entry, i) => {
          const row = reconcile(entry);
          const key = [row.market, row.supplier, row.number];
          const payload = JSON.stringify(row);
          const saved = insert.run(...key, payload, row.expected, row.declared, Number(!!row.issues.length));
          if (!saved.changes && lookup.get(...key)?.payload !== payload)
            throw new Conflict('Invoice ' + (i+1) + ' conflicts with an existing key');
          return {...row, replay: !saved.changes};
        });
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  };
}
