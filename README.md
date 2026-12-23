# OpsDecision AI

**Better Forecasts. Smarter Capacity Decisions.**

A Node.js/Express web application for operational demand forecasting and strategic capacity planning. Excel/CSV uploads are shared by the modules. Numerical forecasts and capacity calculations run in the application; Gemini is an optional explanation layer.

## Requirements
- Node.js 20 or newer
- npm
- Optional Google Gemini API key (the application works without it)

## One-click setup with GitHub Codespaces

This repository includes a Codespaces development container. After you push these files to a GitHub repository, choose **Code → Codespaces → Create codespace on main**. Codespaces automatically installs dependencies, creates `.env` from `.env.example`, starts the server, forwards port 3000 and opens the app in your browser. Gemini is optional; add your API key to `.env` to enable AI explanations.

If the browser does not open automatically, open the **Ports** tab and visit port **3000**.

## Run locally

```bash
npm install
cp .env.example .env
# Optional: edit .env and add GEMINI_API_KEY
npm start
```

Open http://localhost:3000.

## Upload format
The first worksheet of an Excel workbook or the CSV file should have a header row and at least:
- a date/period column (e.g. `Date`, `Month`, `Period`)
- a non-negative numeric demand column (e.g. `Demand`, `Sales`, `Units`, `Quantity`, `Output`)

The app suggests likely columns; confirm them before activating the dataset. Periods should be unique and consistently formatted. For monthly data, use consistent month values such as `2025-01` or actual Excel dates. The initial version treats one row as one sequential observation and forecasts monthly future dates; adapt the date-generation logic for weekly/daily/quarterly datasets before relying on those future labels.

## Main features
- XLSX, XLS and CSV upload with preview, mapping and server-side validation.
- Explicit replace or append workflow. Replacements archive the prior active dataset; append uses uploaded rows to update matching periods and add new periods.
- Persistent local JSON dataset/version store (`data/db.json`) and manual override log with undo.
- Naive, moving average, weighted moving average, simple exponential smoothing and linear trend methods.
- Holdout validation with MAE, RMSE, MAPE and sMAPE; automatic selection by MAE when method is set to Auto.
- Forecast charts and low/high approximate error bands.
- Multi-year low/base/high demand scenarios, effective capacity and capacity-gap analysis.
- Shift, equipment and outsourcing comparisons; NPV illustration where user-entered cost inputs exist.
- Excel and CSV exports.
- Optional Gemini explanations using backend-held API key.

## Gemini setup
Create an API key in Google AI Studio. Put it in `.env`:

```env
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
```

Verify the model ID is currently available to your API key. Never put the API key in browser code or commit `.env` to GitHub. The app does not send the uploaded workbook itself to Gemini; it sends calculated summaries/context for explanation.

## Deploy to Render
1. Create a separate GitHub repository named `opsdecision-ai` and push this project.
2. Create a new Render **Web Service** connected to that repository.
3. Build command: `npm install`
4. Start command: `npm start`
5. Add `GEMINI_API_KEY` and `GEMINI_MODEL` as Render environment variables if Gemini explanations are desired.
6. Attach a persistent disk and set up persistent storage before using the service for ongoing datasets. The starter uses `data/db.json`; on Render, configure the disk and ensure the data directory is on the persistent mount (or migrate to a managed database).
7. Test uploads, replacement, append, overrides, forecasts, capacity calculations and exports on the deployed service.

## Important prototype limitations
- This is a working single-workspace prototype, not a multi-user production system. It has no authentication, tenant isolation, encrypted business-file storage, role-based access or database migration layer. Do not upload sensitive/confidential production data to a public deployment until access control and persistent storage are implemented.
- The starter reads the first worksheet only. It requires users to select a date/period and numeric demand column. It does not infer multiple product/location series or model explanatory variables such as price, promotions or seasonality.
- Forecasting uses basic transparent methods. Seasonal forecasting, rolling-origin validation, prediction intervals with statistical coverage guarantees, and automated model diagnostics are not implemented.
- The capacity engine is a simplified single-product aggregate model. It does not yet model process routings, multiple bottlenecks, workforce constraints, maintenance calendars, inventory, service levels, weighted decision matrices, a structured risk register or detailed project cash flows.
- NPV/payback are withheld unless a positive user-entered contribution margin per additional unit is supplied. When enabled, the model estimates contribution from shortage units that added capacity could cover, less entered annual costs; it assumes the extra units can be sold. This is a simplified illustrative cash-flow model, not a full ROI/NPV business case. A defensible business case may also require taxes, depreciation, working capital, inflation, ramp-up, salvage value and detailed period cash flows.
- Capacity defaults in the interface are demonstration assumptions. Replace them with actual case data before interpreting results.
- Excel processing uses the SheetJS Community Edition package; review its licensing and security status for the intended deployment.

## Suggested acceptance tests
1. Upload a clean CSV and XLSX with Date and Demand columns.
2. Confirm invalid dates, negative demand, blank demand and duplicate dates are rejected.
3. Replace a dataset and verify the former version is archived.
4. Append a new period and verify matching dates are updated without duplicate rows.
5. Override a historical value, verify it appears in the audit log, and undo it.
6. Independently verify naive, moving-average and linear-trend calculations on a small hand-calculated dataset.
7. Verify holdout metrics and forecast horizon.
8. Change capacity/growth inputs and verify scenario gaps change as expected.
9. Export forecast and capacity tables to Excel and CSV and reopen them.
10. Test Gemini with a valid key and with no key; numerical calculations must work in both cases.

See `TESTING.md` for hand-calculated examples and a manual acceptance-test checklist.

## Project structure

```text
opsdecision-ai/
├── .devcontainer/
│   ├── devcontainer.json
│   └── start.sh
├── public/
│   ├── index.html
│   └── app.js
├── data/
├── server.js
├── package.json
├── .env.example
├── .gitignore
└── README.md
```
