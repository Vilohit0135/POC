# SOP Analyzer

The proof of concept for the "Statement of Proposal Analyzer" idea in Idea Factory.

Upload a client's Statement of Proposal (the document with a project's initial requirements) and get:

- the requirements, each sized in person-days: best case, likely and worst case
- an Estimated Time of Completion with its range and the sums behind it
- a suggested tech stack, each choice tied to the requirements that call for it
- the gaps (vague, missing or conflicting requirements), each with a question for the client
- the assumptions made where the document is silent

The AI reads the document and sizes the work. The dates are worked out by code (`lib/estimate.ts`), so they always add up, and changing the team settings on the page recalculates them without another AI call:

- effort per requirement = (best + 4 × likely + worst) ÷ 6
- weeks = total effort ÷ (people × days a week each) + testing and release weeks
- completion date = start date + weeks; the best-case and worst-case totals give the range

## Run it

1. `npm install`
2. Copy `.env.example` to `.env.local` and set `AI_GATEWAY_API_KEY` (a Vercel AI Gateway key). `AI_MODEL` is optional; it defaults to `anthropic/claude-opus-5.5`.
3. `npm run dev` and open http://localhost:3000.

Accepted files: PDF, Word (.docx) and text (.txt, .md), up to 4 MB. PDFs go to the model as they are; Word and text files are sent as their text. Nothing is stored. The document is sent to the AI model through the gateway, so don't upload anything that must not leave the company.

## Host it

Deploy it to Vercel like any Next.js app and set `AI_GATEWAY_API_KEY` in the project's environment variables. The analysis route allows up to 5 minutes (`maxDuration` in `app/api/analyze/route.ts`).

Anyone who can open the hosted address can run an analysis, and each one is a paid AI call. Put it behind Vercel's deployment protection if it shouldn't be open to everyone.

Then paste the hosted address into the App link field of the idea in Idea Factory's admin form. The idea's Launch buttons will open it.

## Where things are

- `app/page.tsx`: the page.
- `components/analyzer.tsx`: the upload form and the results.
- `app/api/analyze/route.ts`: receives the upload, reads Word and text files, and calls the analysis.
- `lib/analyze.ts`: the one AI call, with its instructions and the shape of its answer.
- `lib/estimate.ts`: the estimate maths.
