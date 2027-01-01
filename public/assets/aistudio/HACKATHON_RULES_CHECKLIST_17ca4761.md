# Hackathon Rules & Submission Checklist

Distilled from `docs/hackaton.pdf` and `docs/Build_the_future_with_the_Gemini_API_Submission_Guide.pdf` for **Build the future with the Gemini API** (New Year Virtual Hackathon), hosted by Google DeepMind and Cerebral Valley.

## Build window & originality
- **Window:** December 31, 2026 (9:00 AM PT) – January 10, 2027 (11:59 PM PT / January 11, 07:59 UTC).
- **New work only:** Core project must be built newly during the hackathon window. Pre-existing studies or code must **not** be presented as new work.
- **Disclosures:** Explicitly disclose any starter templates, open-source packages (e.g., CometBFT), third-party APIs, and public datasets (e.g., NASA/MAST Kepler-10 b FITS).

## Runtime Gemini API requirement
- Must call the **Gemini API at runtime** on current models (e.g., `gemini-3.5-flash-lite` or current official Google GenAI SDK model). No mocks, no deprecated models.
- **API key security:** Keep all keys server-side (never hardcoded in the repository or exposed in the client bundle).
- Failing Gemini API verification results in disqualification regardless of score.

## Public access & hosting
- **Live working app URL:** Public, anonymous access with **zero paywall** and **zero blocking login**, kept live through judging (January 15, 2027; fallback January 18, 2027).
- **Public code:** Public GitHub repository with README and/or remixable Google AI Studio link (accessible in an incognito browser).
- **Cost ceiling (project rule):** Maximum **US$40 gross spend** before credits.

## Judging criteria (1–5 scale, averaged)
| Criterion | Weight | What judges evaluate |
|---|---:|---|
| Technical execution | 40% | Reliable working app, solid code, meaningful runtime Gemini API use |
| Potential impact | 25% | Real-world usefulness (optional focus area: *Science and discovery*) |
| Innovation and wow factor | 20% | Original idea or creative interaction model past a basic chatbox |
| Presentation and demo | 15% | Clear problem, live 60–120s demo, write-up, and remixability |

*Tie-breakers follow the order above.*

## Patterns to avoid (disqualification / poor fit)
- **NOT** a dashboard where the dashboard is the main feature.
- **NOT** a basic RAG application or generic AI chatbot.
- **NOT** a Streamlit application.
- **NO** medical, clinical, or mental-health advice; no unauthorized third-party logos; no rights-violating data or assets.

## Required submission fields (all in English)
- [ ] **Project title & one-line pitch** (keep **<= 150 characters** to satisfy both guides: Participant Guide says 150 max, Submission Guide says 160 max)
- [ ] **Project description** (problem solved, who it helps, how it works)
- [ ] **Live working app URL** (tested in incognito)
- [ ] **Public GitHub repo(s) or remixable AI Studio link** (tested in incognito)
- [ ] **Public demo video link** (60–120 seconds, in English or English subtitles, YouTube/Vimeo/Loom; no slide-only decks; show working app within 20 seconds; judges watch only the first 2 minutes)
- [ ] **Gemini API write-up** (150–300 words covering runtime Gemini API integration + full third-party/starter/dataset disclosures)
- [ ] **Team members** (solo or up to 4) + optional focus area (*Science and discovery*)
- [ ] **Eligibility & Official Rules confirmation** (age of majority, excluded territories/roles check, event waiver)

## Pre-submission checks
- [ ] Scan both repositories and client bundle for hardcoded API keys or credentials.
- [ ] Confirm Apache-2.0 `LICENSE`, `NOTICE` (including CometBFT attribution), and third-party inventory are present.
- [ ] Confirm the live app, repositories, and video open cleanly in an incognito window.
- [ ] Confirm the live app remains online through January 15–18, 2027.
- [ ] Publish early — do not wait until the final hour before January 10, 2027, 11:59 PM PT.
