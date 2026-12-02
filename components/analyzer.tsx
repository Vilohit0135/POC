"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Analysis } from "@/lib/analyze";
import { ANALYSIS_STREAM, type AnalysisEvent, type AnalysisStage } from "@/lib/analysis-progress";
import { estimate, expectedEffort, showDate, type Team } from "@/lib/estimate";

type State =
  | { step: "choose"; error: string | null }
  | { step: "working"; stage: AnalysisStage }
  | { step: "done"; analysis: Analysis; fileName: string };

const ACCEPT = ".pdf,.docx,.txt,.md";
const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-3 rounded-lg bg-indigo-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50";
const QUIET =
  "inline-flex h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-indigo-700 transition-colors hover:bg-indigo-50";

/** Today's date in the visitor's own time zone, as YYYY-MM-DD. */
function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

const fmt = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

const STAGES = [
  { id: "uploading", label: "Upload", title: "Uploading your proposal", detail: "Sending the document to the analyzer." },
  { id: "reading", label: "Read", title: "Reading your document", detail: "Checking the file and preparing its contents for analysis." },
  { id: "analysing", label: "Analyse", title: "Analysing your proposal", detail: "The AI is identifying requirements, sizing the work, and looking for gaps." },
] as const;

async function readAnalysis(response: Response, onStage: (stage: AnalysisStage) => void): Promise<Analysis> {
  if (!response.ok || !response.headers.get("content-type")?.startsWith(ANALYSIS_STREAM)) {
    const answer = (await response.json().catch(() => null)) as { analysis?: Analysis; error?: string } | null;
    if (response.ok && answer?.analysis) return answer.analysis;
    throw new Error(answer?.error ?? "The analysis didn't work. Try again.");
  }

  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) throw new Error("The analysis response was empty. Try again.");

  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("The analysis was interrupted. Try again.");
      const lines = (pending + value).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const event = JSON.parse(line) as AnalysisEvent;
        if ("stage" in event) onStage(event.stage);
        else if ("analysis" in event) return event.analysis;
        else throw new Error(event.error);
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function Analyzer() {
  const [state, setState] = useState<State>({ step: "choose", error: null });
  const [file, setFile] = useState<File | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [team, setTeam] = useState<Team>({ people: 3, daysPerWeek: 4, releaseWeeks: 2, start: "" });
  const request = useRef<AbortController | null>(null);

  // A request still running when the page is left is called off.
  useEffect(() => () => request.current?.abort(), []);

  // Counts the seconds while the document is being read, so the wait never looks stuck.
  useEffect(() => {
    if (state.step !== "working") return;
    const timer = setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [state.step]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setElapsed(0);
    setState({ step: "working", stage: "uploading" });
    if (!team.start) setTeam((current) => ({ ...current, start: today() }));

    const body = new FormData();
    body.set("document", file);
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { Accept: ANALYSIS_STREAM },
        body,
        signal: controller.signal,
      });
      const analysis = await readAnalysis(response, (stage) => {
        if (!controller.signal.aborted) setState({ step: "working", stage });
      });
      if (!controller.signal.aborted) setState({ step: "done", analysis, fileName: file.name });
    } catch (problem) {
      if (controller.signal.aborted) return;
      setState({ step: "choose", error: problem instanceof Error ? problem.message : "The analysis didn't work." });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  if (state.step === "done") {
    return (
      <Results
        analysis={state.analysis}
        fileName={state.fileName}
        team={team}
        onTeam={setTeam}
        onReset={() => {
          setFile(null);
          setState({ step: "choose", error: null });
        }}
      />
    );
  }

  return (
    <div className="grid items-start gap-9 pt-10 sm:pt-16 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14 lg:pt-24">
      <section className="lg:pt-6">
        <h2 className="max-w-md text-4xl leading-[1.05] font-semibold tracking-[-0.06em] sm:text-6xl">
          From proposal to <span className="text-indigo-700">project plan.</span>
        </h2>
        <p className="mt-5 max-w-sm text-base leading-relaxed text-slate-600">
          Turn a client&apos;s Statement of Proposal into a first estimate, a suggested tech stack, and questions for the client.
        </p>
      </section>

      {state.step === "working" ? (
        <Processing stage={state.stage} elapsed={elapsed} fileName={file?.name ?? ""} onCancel={() => {
          request.current?.abort();
          request.current = null;
          setState({ step: "choose", error: null });
        }} />
      ) : (
        <form onSubmit={submit} className="panel p-5 sm:p-7">
          <h2 className="text-xl font-semibold tracking-tight">Upload a proposal</h2>
          <p id="document-formats" className="mt-1 text-sm text-slate-600">PDF, DOCX, TXT or Markdown · Up to 4 MB</p>
          <input
            id="document"
            type="file"
            accept={ACCEPT}
            aria-describedby="document-formats"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setState({ step: "choose", error: null });
            }}
            className="peer sr-only"
          />
          <label htmlFor="document" className="mt-5 flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/60 p-5 text-center transition-colors hover:bg-indigo-100/70 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-indigo-700">
            <span aria-hidden="true" className="grid size-10 place-items-center rounded-lg bg-white text-xl text-indigo-700 shadow-sm">{file ? "✓" : "↑"}</span>
            <span className="max-w-full font-semibold break-all text-indigo-800">{file?.name ?? "Choose a document"}</span>
            {file && <span className="text-xs text-slate-600">Click to change document</span>}
          </label>
          {state.error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{state.error}</p>}
          <button type="submit" disabled={!file} className={`${BUTTON} mt-5 w-full`}>
            Analyse proposal <span aria-hidden="true">→</span>
          </button>
          <p className="mt-4 text-xs leading-relaxed text-slate-600">The app sends your document to an AI model for analysis and does not store it.</p>
        </form>
      )}
    </div>
  );
}

function Processing({ stage, elapsed, fileName, onCancel }: { stage: AnalysisStage; elapsed: number; fileName: string; onCancel: () => void }) {
  const index = STAGES.findIndex((item) => item.id === stage);
  const current = STAGES[index];

  return (
    <section className="panel overflow-hidden">
      <div className="scan-area" aria-hidden="true">
        <div className="scan-document"><span /><span /><span /></div>
        <div className="scan-line" />
      </div>
      <div className="p-5 sm:p-7">
        <div role="status" aria-atomic="true">
          <h2 className="text-xl font-semibold tracking-tight">{current.title}</h2>
          <p className="mt-1 min-h-10 text-sm leading-relaxed text-slate-600">{current.detail}</p>
        </div>
        <ol aria-label="Analysis progress" className="mt-4 grid grid-cols-3 gap-2">
          {STAGES.map((item, position) => (
            <li key={item.id} aria-current={position === index ? "step" : undefined} className="min-w-0">
              <span aria-hidden="true" className={`progress-track ${position < index ? "is-complete" : ""} ${position === index ? "is-active" : ""}`} />
              <span className={`mt-2 block text-xs ${position <= index ? "font-semibold text-indigo-800" : "text-slate-600"}`}>
                {position < index && <><span aria-hidden="true">✓ </span><span className="sr-only">Completed: </span></>}{item.label}
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-6 flex items-center gap-3 border-t border-slate-200 pt-4">
          <p className="min-w-0 flex-1 truncate text-xs text-slate-600" title={fileName}>{fileName}</p>
          <span className="text-xs text-slate-600 tabular-nums">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</span>
          <button type="button" onClick={onCancel} className={QUIET}>Cancel</button>
        </div>
      </div>
    </section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel min-w-0 p-5 sm:p-6">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="text-xs font-medium text-slate-600">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
        }}
        className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
      />
    </label>
  );
}

const GAP_LABEL = { vague: "Vague", missing: "Missing", conflict: "Conflict" } as const;

function Results({
  analysis,
  fileName,
  team,
  onTeam,
  onReset,
}: {
  analysis: Analysis;
  fileName: string;
  team: Team;
  onTeam: (team: Team) => void;
  onReset: () => void;
}) {
  const result = estimate(analysis.requirements, team);
  const flagged = new Set(analysis.gaps.flatMap((gap) => gap.requirementIds));
  const workWeeks = result.effort.likely / result.perWeek;

  return (
    <div className="space-y-5 pt-8 sm:pt-12">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-3">
        <div className="min-w-0">
          <h2 className="text-3xl font-semibold tracking-tight sm:text-5xl">{analysis.title}</h2>
          <p className="mt-3 max-w-2xl text-slate-600">{analysis.summary}</p>
          <p className="mt-2 text-xs break-all text-slate-500">From {fileName}</p>
        </div>
        <button type="button" onClick={onReset} className={QUIET}>
          Analyse another document
        </button>
      </div>

      <Section title="Estimated time of completion">
        <p className="mt-3 text-3xl font-semibold tracking-tight text-indigo-800 sm:text-4xl">{showDate(result.dates.likely)}</p>
        <p className="mt-1 text-slate-700">
          Between {showDate(result.dates.best)} and {showDate(result.dates.worst)}
        </p>
        <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
          <p>
            {fmt(result.effort.likely)} person-days of work ÷ {fmt(result.perWeek)} person-days a week ={" "}
            {fmt(Math.round(workWeeks * 10) / 10)} weeks, plus {fmt(team.releaseWeeks)} weeks of testing and release ={" "}
            <strong>{fmt(result.weeks.likely)} weeks</strong> from {showDate(team.start)}.
          </p>
          <p className="mt-1.5 text-slate-500">
            Each requirement&apos;s effort is (best + 4 × likely + worst) ÷ 6. The range uses the best-case total (
            {fmt(result.effort.best)} person-days) and the worst-case total ({fmt(result.effort.worst)}).
          </p>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <NumberField label="People" value={team.people} min={1} max={50} step={1} onChange={(people) => onTeam({ ...team, people })} />
          <NumberField
            label="Days a week each"
            value={team.daysPerWeek}
            min={0.5}
            max={7}
            step={0.5}
            onChange={(daysPerWeek) => onTeam({ ...team, daysPerWeek })}
          />
          <NumberField
            label="Testing and release, weeks"
            value={team.releaseWeeks}
            min={0}
            max={26}
            step={0.5}
            onChange={(releaseWeeks) => onTeam({ ...team, releaseWeeks })}
          />
          <label className="text-xs font-medium text-slate-600">
            Start date
            <input
              type="date"
              value={team.start}
              onChange={(event) => event.target.value && onTeam({ ...team, start: event.target.value })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
            />
          </label>
        </div>
      </Section>

      <Section title={`Requirements (${analysis.requirements.length})`}>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="py-2 pr-3 font-medium">Requirement</th>
                <th className="px-2 py-2 text-right font-medium">Best</th>
                <th className="px-2 py-2 text-right font-medium">Likely</th>
                <th className="px-2 py-2 text-right font-medium">Worst</th>
                <th className="py-2 pl-2 text-right font-medium">Effort</th>
              </tr>
            </thead>
            <tbody>
              {analysis.requirements.map((requirement) => (
                <tr key={requirement.id} className="border-b border-slate-100 align-top">
                  <td className="py-2.5 pr-3">
                    <p className="font-medium">
                      <span className="text-slate-400">{requirement.id}</span> {requirement.title}
                      {flagged.has(requirement.id) && (
                        <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                          See gaps
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-slate-600">{requirement.detail}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{requirement.basis}</p>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{fmt(requirement.best)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{fmt(requirement.likely)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{fmt(requirement.worst)}</td>
                  <td className="py-2.5 pl-2 text-right font-medium tabular-nums">
                    {fmt(Math.round(expectedEffort(requirement) * 10) / 10)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td className="py-2.5 pr-3">Total, person-days</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{fmt(result.effort.best)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">
                  {fmt(analysis.requirements.reduce((total, requirement) => total + requirement.likely, 0))}
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums">{fmt(result.effort.worst)}</td>
                <td className="py-2.5 pl-2 text-right tabular-nums">{fmt(result.effort.likely)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Section>

      <Section title="Tech stack">
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {analysis.techStack.map((item, index) => (
            <li key={index} className="rounded-xl border border-slate-200 p-4 text-sm">
              <p className="text-xs font-medium text-slate-500">{item.area}</p>
              <p className="mt-0.5 font-semibold">{item.choice}</p>
              <p className="mt-1 text-slate-600">{item.why}</p>
              {item.requirementIds.length > 0 && (
                <p className="mt-1 text-xs text-slate-500">For {item.requirementIds.join(", ")}</p>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={`Gaps and questions for the client (${analysis.gaps.length})`}>
        {analysis.gaps.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">Nothing vague, missing or contradictory was found.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {analysis.gaps.map((gap, index) => (
              <li key={index} className="rounded-xl bg-slate-50 p-4 text-sm">
                <p>
                  <span className="mr-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                    {GAP_LABEL[gap.kind]}
                  </span>
                  {gap.issue}
                  {gap.requirementIds.length > 0 && (
                    <span className="text-xs text-slate-500"> ({gap.requirementIds.join(", ")})</span>
                  )}
                </p>
                <p className="mt-1.5 font-medium text-slate-800">Ask: {gap.question}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {analysis.assumptions.length > 0 && (
        <Section title="Assumptions">
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {analysis.assumptions.map((assumption, index) => (
              <li key={index}>{assumption}</li>
            ))}
          </ul>
        </Section>
      )}

      <p className="text-xs text-slate-500">
        A first estimate written by AI from the document. Check the sizes and the gaps before you promise a date.
      </p>
    </div>
  );
}
