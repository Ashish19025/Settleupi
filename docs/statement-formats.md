# Bank statement formats

`parseStatementCsv()` in `@settleupi/core` reads CSV exports from most Indian banks
without a per-bank parser. It looks through the first 30 rows for a **header
row** that has a description column and a money column, then reads every row
below it.

## How columns are recognised

Header cells are compared case-insensitively, with extra spaces and trailing dots
ignored (`Withdrawal Amt.` = `withdrawal amt` = `WITHDRAWAL  AMT`).

| Field     | Header names it accepts                                                                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------- |
| date      | Date, Txn Date, Transaction Date, Value Date, Tran Date, Posting Date                                                   |
| narration | Narration, Description, Particulars, Remarks, Details, Transaction Details, Transaction Remarks                         |
| credit    | Credit, Credit Amount, Deposit, Deposits, Deposit Amt, Deposit Amount, Cr, Cr Amount, Amount Credited                   |
| debit     | Debit, Debit Amount, Withdrawal, Withdrawals, Withdrawal Amt, Withdrawal Amount, Dr, Dr Amount, Amount Debited          |
| amount    | Amount, Txn Amount, Transaction Amount, Amount (INR)                                                                    |
| type      | Type, Cr/Dr, Dr/Cr, Txn Type, Transaction Type, Debit/Credit                                                            |
| utr       | UTR, UTR No, UTR Number, RRN, Ref No, Reference No, Chq/Ref No, Chq./Ref.No., Ref No./Cheque No., UPI Ref No, Reference |

A header row needs **narration** plus either **credit** or **amount**.

## Two layouts are supported

**Separate credit and debit columns** (most banks):

```csv
Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
01/12/26,UPI-ASHA K-asha@okaxis-412345678901-STL7F3K2Q9MA,0000412345678901,01/12/26,,499.00,"10,499.00"
```

**One amount column** with a Cr/Dr marker, a `Cr`/`Dr` suffix, or a minus sign
for debits:

```csv
Txn Date;Description;Amount;Cr/Dr;Balance
2026-12-01;UPI/612345678901/Payment from Meera;799.00;CR;5,000.00
```

The delimiter (`,` `;` tab or `|`) is detected automatically. Amounts may use
Indian digit grouping (`1,25,000.00`), a leading `₹`, and a trailing `Cr`/`Dr`.

## Where the UTR comes from

A UPI credit's UTR is a 12-digit number. SettleUPI collects candidates from the UTR
column, if there is one, and from any 12-digit run in the narration
(`UPI-NAME-vpa@bank-412345678901-NOTE`). Longer reference columns that end in the
UTR (`0000412345678901`) are handled too.

Only **credit** rows are used for matching. A UTR that appears on a debit row is
never treated as proof of payment.

## Rows that are skipped

- Preamble lines above the header (account number, address, period).
- Blank rows and rows of empty cells.
- Footer rows with no narration and no amount (`*** End of statement ***`).
- Rows with an unreadable amount are **reported** in `skipped` with their line
  number in the file, so the dashboard can show them.

## Excel and PDF exports

Export or save as **CSV**. For `.xlsx`, open it in any spreadsheet app and use
"Save as CSV". PDF statements are not supported — most banks offer CSV or XLS
from net banking.

## Adding a bank

If a bank's export is not recognised, add its header names to `ALIASES` in
`packages/core/src/statement.ts` and a test with a **made-up** sample. Never
commit a real statement.
