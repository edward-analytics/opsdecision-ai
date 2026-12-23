# OpsDecision AI — manual acceptance tests

Run the application with `npm install` and `npm start`, then open `http://localhost:3000`.

## Test file
Upload `sample-monthly-demand.csv` from this folder. It contains 18 monthly observations with `Date` and `Demand` columns.

## Data workflow
1. Upload the sample CSV. Confirm Date and Demand mapping, preview it, and activate with Replace.
2. Confirm 18 observations appear in the active dataset.
3. Upload it again with Replace. Confirm the earlier version appears in Dataset history.
4. Upload a file containing a repeated date within the same file. Activation should be rejected with a validation message.
5. Change the demand value for one existing period using Override. Confirm the old/new values appear in the override log. Use Undo latest override and confirm the original value returns.
6. Append a CSV with a new date and one date already present. Confirm the new date is added and the matching date is replaced by the uploaded value.

## Forecasting checks
Use this small independent example to check a three-period moving average:

| Period | Demand |
|---|---:|
| P1 | 100 |
| P2 | 110 |
| P3 | 120 |

With a 3-period moving-average window, the next forecast should be `(100 + 110 + 120) / 3 = 110`. A naive forecast should be 120. The app requires at least three observations; validation accuracy is more meaningful with at least five and preferably more observations.

Check that the application displays model comparison metrics, future periods, and low/high approximate error estimates. Export the forecast as CSV and Excel. The Excel file should contain Forecast, Method comparison and Run metadata worksheets.

## Capacity checks
Use the following independent example:
- Year 1 demand baseline: 75,000 units
- Annual growth from Year 2: 10%
- Design capacity: 90,000 units/year
- Effective factor: 88%
- Planning horizon: 2 years

Effective capacity = `90,000 × 0.88 = 79,200` units/year.

Year 1 demand = 75,000; gap = `75,000 − 79,200 = −4,200` (spare capacity).

Year 2 demand = `75,000 × 1.10 = 82,500`; gap = `82,500 − 79,200 = 3,300` (shortage).

Confirm low/base/high scenarios, utilization, first shortage year, alternative lead times and capacity additions. Leave contribution margin blank and confirm NPV/payback are not calculated. Enter a verified positive contribution margin and confirm financial values are recalculated; inspect the annual alternative schedule before interpreting the result.

## Exports and AI
- Export capacity results to CSV and Excel. The Excel workbook should have separate worksheets for scenarios, alternatives, annual alternative plan and assumptions.
- Without `GEMINI_API_KEY`, the AI explanation should show a clear configuration message while numerical calculations continue to work.
- With a valid key and currently supported model ID, verify Gemini explains supplied results without changing their numbers or inventing missing inputs.

## Before showing the app as a completed academic deliverable
- Run these tests with at least one independently checked dataset.
- Verify calculations independently in Excel or another trusted analytical package.
- Record screenshots, sample inputs, expected outputs and test outcomes.
- Do not use the starter's demonstration assumptions as real company data.
