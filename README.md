# Nebraska General Fund receipts

Is Nebraska collecting the taxes it expected? A single-page app for newsrooms that charts the state's General Fund net receipts each month against the forecast for that month.

**Use it:** https://nebraska-journalism-ai.github.io/nebraska-general-fund/

## What it shows

- The newest month's receipts, its forecast and the difference, plus the fiscal year so far
- A line chart of actual receipts and the forecast, for the last three years, five years or every month since July 2016, with a tooltip for each month (arrow keys work too)
- Marks where the state's forecasting board revised its forecast
- A table of every month, and downloads of the months on the chart or the whole file

## How it works

Plain HTML, CSS and JavaScript with no build step. The app reads `data/monthly_chart.csv`, a copy of the chart file from [nebraska-general-fund-receipts](https://github.com/nebraska-journalism-ai/nebraska-general-fund-receipts), which builds it from the Nebraska Department of Revenue's monthly news releases. A workflow (`.github/workflows/refresh-data.yml`) copies the file each day from the 13th to the 26th, an hour after the data repo checks for a new release, and commits only when it changed. You can also run it by hand from the Actions tab.

## Notes on the data

- Net receipts are gross collections minus refunds: sales and use, individual income, corporate income and miscellaneous taxes.
- When the board revises its forecast, the state's release for that month shows the new forecast, so the month reads 0%. The data repo keeps the forecast from before the revision for those months (`forecast_source` = `pre_revision`), and the app marks them.
- Some months have no forecast the data repo could recover (`unavailable`). The forecast line breaks there rather than guessing.

Part of the [Nebraska Journalism AI Workshop](https://nebraska-journalism-ai.github.io/).
