# JPM AI Quotation Library — Frontend

React 18 + TypeScript + Tailwind CSS (Vite).

```
npm install
npm run dev      # http://localhost:5173  (proxies /api -> http://localhost:8080)
npm run build
```

## Status
- UI runs on **sample data** (`src/data/demo.ts`, fictional suppliers/prices).
- **No AI runs in the browser.** Uploads are listed as "Not analysed" until the backend exists.
- Search is a local keyword/fuzzy matcher (`src/lib/search.ts`), not AI.

## Backend integration
- `src/services/api.ts` — `QuotationApi` interface + `httpApi` for the Spring Boot REST endpoints. Set `VITE_API_BASE_URL` to enable.
- `src/services/extraction.ts` — the JSON contract Claude extraction must return (null for unreadable fields, `uncertain[]` for flagged ones).
- Claude API key stays on the server only.

## Suggested PostgreSQL tables
`category(id, name unique)`, `quotation_book(id, category_id, number unique, name unique, total_pages)`,
`source_document(id, book_id, file_path, mime)`, `document_page(id, document_id, page_number, image_path)`,
`quotation(id, book_id, page_id, supplier, quote_no, date, item, specs, quantity, unit, basic_amount, gst, total_amount, warranty, delivery, payment, uncertain_fields text[], status, tsv tsvector)`,
`upload_job(id, status, error, created_at)`. Index `item`/`specs` with `pg_trgm` for similar-name search.
