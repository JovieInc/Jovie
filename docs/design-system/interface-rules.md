# Interface rules

## Data display

Use the shared `formatDataNumber` formatter and `DataValue` for scalar
values in grid cells and metric displays.

- Counts display as integers. Decimal metrics default to two fractional
  digits. Pick precision per metric and reuse it across surfaces. Percentages
  take ratios and display up to one decimal. Currency takes major units and
  follows the locale and ISO currency. Put a thin space before a custom unit.
- Abbreviate large values on cards and chart axes. Use full, locale-grouped
  values in tables and tooltips. Use tabular numerals for changing values.
- Show a signed delta and a small grayscale direction glyph. Use “0” for a
  change that rounds to zero. Reserve series color for data marks.
- Show a muted dash where an individual value is missing. Treat zero as a
  measured value. Hide an all-missing optional column using the data set's
  availability metadata so paging and live refresh preserve column geometry.
- Keep text on one line in a token-width column and expose the full value on
  hover. In multiline detail surfaces, allow IDs and URLs to break anywhere.
- Reserve the loaded line height and column width for skeletons. In-place
  updates reuse the slot. Stale values retain the last reading and show its
  age. Failed refreshes retain that reading and expose a retry.
- Add rejected outputs to the data display eval with explicit expected values.
  The shrink-only formatting baseline can be tightened after calls migrate.
