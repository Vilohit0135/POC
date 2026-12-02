import { Analyzer } from "@/components/analyzer";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-16 sm:px-10">
      <header className="flex items-center gap-3 border-b border-slate-200 py-5">
        <span aria-hidden="true" className="grid size-9 place-items-center rounded-lg bg-indigo-700 text-white">
          <span className="brand-mark" />
        </span>
        <h1 className="text-base font-semibold tracking-tight">SOP Analyzer</h1>
      </header>
      <Analyzer />
    </main>
  );
}
