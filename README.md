# DocTest

Minimal Express + vanilla JS app that reuses the portfolio-ui Gmail credentials to list recent inbox emails and convert any message body to a DocRaptor test PDF.

## Setup

1) Install deps:

```bash
cd ~/Desktop/DocTest
npm install
```

2) Start the server (loads Gmail creds from `~/Desktop/Projects/portfolio-ui/.env.local` and uses the same `data/gmail` token path):

```bash
npm start
```

3) If port `4000` is already bound, override the listener port before running instead of killing the other process:

```bash
PORT=5000 npm start
```

4) Open `http://localhost:<PORT>` (default `4000`, or the value you set via `PORT`) and click **Refresh**. You should see ~20 recent inbox emails and a **Convert to PDF** button per row.

Notes:
- DocRaptor runs in test mode with API key `YOUR_API_KEY_HERE` (set a real key in `server.js` if needed).
- If Gmail creds/tokens are missing, the server will error at startup—ensure `~/Desktop/Projects/portfolio-ui/.env.local` exists and contains the `GMAIL_*` values from your portfolio-ui project (or the `data/gmail` folder is present).
- Messages with too little meaningful text are labeled `SKIPPED` in the UI and will not hit DocRaptor (they still show up in the list for context).
- A deterministic filter skips forwards that consist only of forwarded headers + short notes like "FYI" (see `tests/skipCheck.js`).

### Dry-run filter

```bash
cd ~/Desktop/DocTest
node tests/skipCheck.js
```
