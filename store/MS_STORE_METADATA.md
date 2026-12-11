# FinSage — Microsoft Store Metadata (EN)

> All user-visible store copy is English. Product name: **FinSage**. Publisher: **LxStudio**.

## Identity

| Field | Value |
|---|---|
| Product name | FinSage — Local-first budget and spending review |
| Publisher | LxStudio |
| Category | Finance |
| Age rating | Everyone (E) — no adult content, no data collection beyond local processing |
| Primary language | English (United States) |
| Price tier | Free with optional one-time Pro upgrade ($24.99 one-time) via Paddle (out-of-band) |

## PWABuilder inputs

| Field | Value |
|---|---|
| App URL | https://lm203688.github.io/finsage-lx/ |
| Web manifest URL | https://lm203688.github.io/finsage-lx/manifest.webmanifest |
| Package name | com.lxstudio.finsage |
| Publisher display name | LxStudio |
| Support URL | https://lm203688.github.io/finsage-lx/ |

## Short description (38 chars, limit 100)

> Local-first budget and spending review

## Long description

Track every transaction locally, set monthly budgets, get anomaly flags and a monthly spending review. Import statements as CSV or PDF and let your own AI key read the line items. Nothing leaves your device except the AI requests you send with your own key.

**Everything is stored on your device.** No servers, no accounts, no telemetry. AI features use your own key (Google Gemini); requests go directly from your app to that provider — we are not in the middle.

**Free** — no account, no sign-up:
- 10 transactions per month
- up to 10 AI extractions per month

**Pro (one-time, via Paddle)**: Everything in Free, no monthly limits ($24.99 once).

**FAQ**

- **Does it connect to my bank?** No. v1 imports statements you already have (CSV or PDF) and lets you add transactions by hand. It never asks for a bank login or a bank connection.
- **Is it a receipt scanning app?** No. FinSage is a budget and spending review tool: budgets, categorisation, anomaly flags and a monthly review. It is not a receipt-ledger or OCR archive.
- **Does it give investment, tax or financial advice?** No. It flags spending patterns and budget variance. It is not investment, tax or financial-planning advice.
- **Where is my data stored?** On your device in IndexedDB. Nothing is uploaded to us; AI reads only the page you choose, directly from your browser to your provider.
- **How does PDF import work?** The PDF is rendered locally in your browser, and the page image is sent with your own key to the provider you configure. We never see it.
- **What does Pro cost?** $24.99 one-time, no subscription.

## Keywords (8)

budget, personal finance, spending review, budget tracking, statement import, pdf statement, anomaly, categorisation

## Screenshots (1920×1080, English captions — CAPTURE ON A REAL DEVICE BEFORE SUBMITTING)

| File | Caption |
|---|---|
| `screenshots/01-shot1.png` | Local-first transaction log: add by hand, import a CSV statement, or read a PDF page |
| `screenshots/02-shot2.png` | Monthly budgets per category with a clear spent-vs-budget view |
| `screenshots/03-shot3.png` | Local rule engine flags unusual spending against your own history |
| `screenshots/04-shot4.png` | A monthly spending review with totals, category share and quick notes |
| `screenshots/05-shot5.png` | Export your transactions as CSV and the review as Markdown |

## Icons

- 44×44 (store), 50×50, 120×120, 192×192, 512×512 (repo `icons/`, all generated at assembly).
- Design: product icon glyph, no text.

## Legal / privacy URLs (live)

- Privacy policy: https://lm203688.github.io/finsage-lx/pages/privacy.html
- Terms of service: https://lm203688.github.io/finsage-lx/pages/terms.html
- Refund policy: https://lm203688.github.io/finsage-lx/pages/refund.html

## Release notes

v1.0.0 initial release.

## Open item — out-of-band Paddle (O3)

The Pro upgrade is purchased through **Paddle** (out-of-band checkout), not Microsoft IAP. This path is validated live on PicPress Pro and TextLoom (both MSIX + out-of-band Paddle). If certification flags in-app payments, submit the free-tier store build and keep the PWA (with Paddle Pro) as the full version.
