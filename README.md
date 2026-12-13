# Invoice Reconciliation Workbench

Review synthetic electronic invoices before posting. Two fictional buyers in France
and Germany require different reference formats. The workbench records valid
batches, flags reference and amount exceptions, and reports differences by market.
No legal or tax rules are supplied. This is a local exercise with no ERP connection.

## Run

Use Node.js 22.18 or later in the 22.x line (tested on 22.24), with npm.
From the repository root:

    npm ci
    npm test
    npm start

The tests run the TypeScript build and a JavaScript syntax check first.
Open http://127.0.0.1:3080 and click **Reconcile and save**. The prefilled
batch has one matching invoice and one five-cent discrepancy. Repeat the import
to see two replays with unchanged totals. Stop with Ctrl+C. Set PORT to change
the listening port or DB_PATH to select a new ledger (default ledger.db).
Node may print an experimental SQLite warning.

## Contract

POST /import with Content-Type application/json and a JSON array, for example:

    [{"market":"FR","supplier":"A","number":"101","reference":"PO-12345",
      "lines":[{"net":1000,"rate":2000}],"total":1200}]

A new import returns HTTP 200 with a row containing expected 1200, declared
1200, delta 0, issues [] and replay false. GET /report on this fresh ledger returns:

    [{"market":"FR","invoices":1,"exceptions":0,"expected":1200,"declared":1200,"discrepancy":0}]

- EUR cents only. Each line supplies a positive net amount up to 100 million cents
  and a rate in basis points (0 to 10000). Calculate tax per line, rounding half
  up to a cent. The caller supplies the rate. Total is gross cents, 0 to 20 billion.
- FR expects PO- plus five digits. DE expects CC- plus three uppercase ASCII letters.
  A short string (up to 60 characters) with the wrong format is saved for review.
- Supplier and invoice number use 1 to 40 uppercase ASCII letters, digits or hyphens.
  Market, supplier and number identify an invoice. Repeated normalized content
  is a replay. Changed content under that key aborts the batch (409).
  Line order matters. Unknown fields are ignored.
- Invalid JSON (400), wrong media type (415), oversized body (413, over 512000 bytes)
  or invalid structure (422, including batches or line lists outside 1 to 100)
  reject the request. A flagged invoice counts once even with multiple issues.

## Design and checks

The JavaScript client renders server responses as text. The Node.js HTTP layer
in src/server.ts serves fixed assets and maps errors to status codes. TypeScript
in src/ledger.ts normalizes input, applies buyer rules and writes a single
SQLite transaction per batch. Integer bounds keep line arithmetic exact.
SQL sums absolute differences so a shortfall cannot mask an overcharge.
The report reads all stored rows. The review table shows the latest response.

Node's test runner exercises the ledger in memory and the HTTP layer on an
ephemeral loopback port. GitHub Actions runs the same install and test commands.
AI-assisted coding with Codex was used for implementation, tests and documentation.

## Limits

Use synthetic data only. Synchronous SQLite keeps setup small and serializes
writes. This single-user tool has no authentication, correction workflow, XML
parser, currency conversion or statutory validation. Keep it on loopback.
To experiment with revised invoices, use a fresh DB_PATH or change the invoice number.
