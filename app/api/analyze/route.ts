import mammoth from "mammoth";
import { analyze, type DocumentInput } from "@/lib/analyze";
import { ANALYSIS_STREAM, type AnalysisEvent } from "@/lib/analysis-progress";

/*
 * Analyses one uploaded Statement of Proposal. Clients can opt in to progress
 * events. The document is read, sent to the AI model, and dropped.
 */

// Reading a long document carefully can take a few minutes.
export const maxDuration = 300;

/** Kept under the 4.5 MB a Vercel function accepts in one request. */
const MAX_BYTES = 4 * 1024 * 1024;
/** About 50,000 words; longer documents are turned down rather than cut short. */
const MAX_TEXT = 300_000;

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

async function readDocument(file: File): Promise<DocumentInput | string> {
  const name = file.name || "document";
  const extension = name.toLowerCase().split(".").pop();
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (extension === "pdf") {
    // A real PDF starts with "%PDF"; the browser's file type is not trusted.
    if (new TextDecoder().decode(bytes.slice(0, 4)) !== "%PDF") return "That file isn't a readable PDF.";
    return { kind: "pdf", name, bytes };
  }

  let text: string;
  if (extension === "docx") {
    try {
      text = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
    } catch {
      return "That Word file couldn't be read. Save it again as .docx or PDF and try once more.";
    }
  } else if (extension === "txt" || extension === "md") {
    text = new TextDecoder().decode(bytes);
  } else {
    return "Upload a PDF, a Word file (.docx) or a text file (.txt or .md).";
  }

  text = text.trim();
  if (text.length < 200) return "There is too little text in that file to analyse.";
  if (text.length > MAX_TEXT) return "That document is too long. Upload the part with the requirements.";
  return { kind: "text", name, text };
}

export async function POST(request: Request): Promise<Response> {
  // Only this site's own page may use it.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== host)) return fail(403, "Not allowed.");
  if (!process.env.AI_GATEWAY_API_KEY) return fail(503, "The AI isn't set up: AI_GATEWAY_API_KEY is missing.");

  const form = await request.formData().catch(() => null);
  const file = form?.get("document");
  if (!(file instanceof File) || file.size === 0) return fail(400, "Choose a document to analyse.");
  if (file.size > MAX_BYTES) return fail(413, "That file is over 4 MB. Upload a smaller one.");

  if (request.headers.get("accept") === ANALYSIS_STREAM) {
    const encoder = new TextEncoder();
    const cancelled = new AbortController();
    const signal = AbortSignal.any([request.signal, cancelled.signal]);
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        function send(event: AnalysisEvent) {
          if (!signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        }

        try {
          send({ stage: "reading" });
          const document = await readDocument(file);
          signal.throwIfAborted();
          if (typeof document === "string") {
            send({ error: document });
            return;
          }
          send({ stage: "analysing" });
          send({ analysis: await analyze(document, signal) });
        } catch (error) {
          if (!signal.aborted) send({ error: analysisError(error) });
        } finally {
          if (!cancelled.signal.aborted) controller.close();
        }
      },
      cancel() {
        cancelled.abort();
      },
    });

    return new Response(stream, {
      headers: { "Content-Type": ANALYSIS_STREAM, "Cache-Control": "no-store, no-transform" },
    });
  }

  const document = await readDocument(file);
  if (typeof document === "string") return fail(400, document);

  try {
    return Response.json({ analysis: await analyze(document, request.signal) });
  } catch (error) {
    // The page was closed or the request called off; nobody is waiting.
    if (request.signal.aborted) return new Response(null, { status: 499 });
    return fail(502, analysisError(error));
  }
}

function analysisError(error: unknown): string {
  console.error("[analyze] The document could not be analysed.", error);
  return "The analysis didn't work this time. Try again in a moment.";
}
