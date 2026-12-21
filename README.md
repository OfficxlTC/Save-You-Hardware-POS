# Save You Well Hardware POS / Till

An offline-first, installable point-of-sale app for a Zimbabwe hardware shop. It uses short product codes typed at the till; no barcode reader is used.

## Run the local app

Install Node.js once, then open a terminal in this folder and run:

```sh
node server.js
```

Open `http://localhost:4173`. The server uses only Node's built-in modules. No package installation or internet is needed. Use Chrome or Edge to install the PWA from the browser's install icon. Visit the local app once before going offline so its service worker can cache the app shell.

## Demo accounts

- Admin: `admin` / `admin123`
- Cashier: `cashier` / `1234`

Demo credentials are for local evaluation only. Change them in User Management before real shop use. The local browser profile and device must be protected; this prototype does not provide server-grade identity or device encryption.

## Included workflows

- Admin/cashier role views, login, password/PIN hashing, and cashier-only till access.
- 24 seeded hardware products with unique short codes, cost/sell prices, stock units and low-stock thresholds.
- Fast till search by short code or name, category filters, quantities, discounts, four payment methods, cash change, held sales, receipts and print.
- Product management, receiving stock, printable short-code shelf labels, physical stock counts, approved adjustments, movement history and low-stock alerts.
- Sales history filters, daily/monthly and best-seller/profit/cashier summaries, CSV export and print-to-PDF.
- USD and ZiG display/sales with an editable exchange rate and configurable tax rate.
- Opening float, cash reconciliation, JSON backup/restore, local IndexedDB and installable offline app shell.

## Offline and sync behavior

Sales, products, users, stock adjustments, held sales, settings and reports are stored in IndexedDB. A sale and its inventory deductions commit together in one local transaction; the app does not wait for a network call. Changes are queued locally for later sync.

When a sync endpoint is configured, the POS sends queued changes after updates, on reconnect, and retries once per hour while the POS is open. It retries when the app returns to the foreground. Browsers may suspend timers when the app is backgrounded or closed, so the queue is sent on the next open/reconnect; reliable hourly sync while the device is closed requires a server or native background service.

Cloud sync is intentionally not pointed at a provider yet. Set `window.POS_SYNC_URL` in `config.js` to a deployed HTTPS endpoint that accepts `{ deviceId, operations }` and returns `{ acknowledged: [operationIds] }`. The server endpoint must perform authentication, conflict handling, idempotency and secure backup storage. Until that endpoint is configured, pending changes remain on this device and are not uploaded anywhere.

The POS makes no font or script CDN requests. It prefers installed Poppins and Inter fonts, then uses local system sans-serif fonts, so the app shell and functions remain available offline.

## Notes before real use

Seed prices, ZiG exchange rate and credentials are demo values. Review tax and receipt requirements, restrict physical access to the device, change demo passwords, and set up a tested sync/backup service before relying on the system for live business records.
