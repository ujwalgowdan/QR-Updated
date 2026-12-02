import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';

/**
 * BuLLM Assistant, same look as the AOI app: bull-head title on top, a
 * bordered chat area (smart tags show there until the first question) and the
 * ask bar pinned to the bottom with a "+" attach/tools menu, mic and send.
 * QR-Updated has no chat backend yet, so answers are a local placeholder;
 * the UI is ready to wire to the service when it exists.
 */

type Turn = { id: number; role: 'user' | 'assistant' | 'error'; text: string };

const MAX_CHARS = 4000;
const UNAVAILABLE = 'The assistant is unavailable right now. Try again in a moment.';

// Locked (2 Dec 2026, per user): the assistant stays off until its chat backend exists,
// matching the "Coming soon" tag. Every control below renders disabled and the chat
// area shows the lock notice instead of smart tags and conversation.
const LOCKED = true;

// Lucide-style inline icons (stroke 2, 24x24) so no icon dependency is added.
function Svg({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}
const PlusIcon = (p: { className?: string }) => (
  <Svg {...p}><path d="M5 12h14" /><path d="M12 5v14" /></Svg>
);
const PaperclipIcon = (p: { className?: string }) => (
  <Svg {...p}><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" /></Svg>
);
const ChevronRightIcon = (p: { className?: string }) => (
  <Svg {...p}><path d="m9 18 6-6-6-6" /></Svg>
);
const MicIcon = (p: { className?: string }) => (
  <Svg {...p}><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" x2="12" y1="19" y2="22" /></Svg>
);
const SendIcon = (p: { className?: string }) => (
  <Svg {...p}><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></Svg>
);
const LoaderIcon = (p: { className?: string }) => (
  <Svg {...p}><path d="M21 12a9 9 0 1 1-6.219-8.56" /></Svg>
);
const LockIcon = (p: { className?: string }) => (
  <Svg {...p}><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></Svg>
);
const GlobeIcon = (p: { className?: string }) => (
  <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" /><path d="M2 12h20" /></Svg>
);
const BuildingIcon = (p: { className?: string }) => (
  <Svg {...p}><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" /><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" /><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" /><path d="M10 6h4" /><path d="M10 10h4" /><path d="M10 14h4" /><path d="M10 18h4" /></Svg>
);
const SquareTerminalIcon = (p: { className?: string }) => (
  <Svg {...p}><path d="m7 11 2-2-2-2" /><path d="M11 13h4" /><rect width="18" height="18" x="3" y="3" rx="2" /></Svg>
);
const MaximizeIcon = (p: { className?: string }) => (
  <Svg {...p}><path d="M15 3h6v6" /><path d="m21 3-7 7" /><path d="m3 21 7-7" /><path d="M9 21H3v-6" /></Svg>
);
const MinimizeIcon = (p: { className?: string }) => (
  <Svg {...p}><path d="M4 14h6v6" /><path d="M20 10h-6V4" /><path d="m14 10 7-7" /><path d="m3 21 7-7" /></Svg>
);

interface Recog {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: () => void;
  start: () => void;
  stop: () => void;
}

const TOOLS = [
  { label: 'BuLLM Search', Icon: GlobeIcon },
  { label: 'In-House', Icon: BuildingIcon },
] as const;

/** Smart tags, AOI style: short blue chips in the chat area until the first
 *  question; hover lifts. Prompts are worded for this app's scanning flow. */
const SMART_TAGS: { label: string; prompt: string }[] = [
  { label: "Today's scans", prompt: 'How many products have I scanned today?' },
  { label: 'OK vs NOT OK', prompt: 'How many OK vs NOT OK in this session?' },
  { label: 'Last failed scan', prompt: 'Show me the last NOT OK scan.' },
  { label: 'Session summary', prompt: 'Summarize this scanning session.' },
  { label: 'Export report', prompt: "Export today's report." },
];

function SmartTags({ onPick, disabled }: { onPick: (q: string) => void; disabled: boolean }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2" aria-label="Smart tags">
      {SMART_TAGS.map((t) => (
        <button
          key={t.label}
          type="button"
          onClick={() => onPick(t.prompt)}
          disabled={disabled}
          className="rounded-full border border-primary bg-primary/10 px-3 py-1 text-xs font-semibold text-primary transition hover:-translate-y-0.5 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export default function AssistantPanel() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [big, setBig] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recogRef = useRef<Recog | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [turns.length, busy]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const add = (t: Omit<Turn, 'id'>) => setTurns((prev) => [...prev, { ...t, id: nextId.current++ }]);

  const ask = (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    setDraft('');
    add({ role: 'user', text: q });
    setBusy(true);
    // No chat backend in this app yet: show the same "thinking" state as AOI,
    // then the availability notice in place of an answer.
    timerRef.current = setTimeout(() => {
      add({ role: 'assistant', text: UNAVAILABLE });
      setBusy(false);
      inputRef.current?.focus();
    }, 500);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(draft);
  };

  // + button: attach text documents; their content joins the draft so the
  // question can refer to them.
  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    for (const f of files) {
      if (f.size > 51200) {
        add({ role: 'error', text: `${f.name} is too large to attach (50 KB max)` });
        continue;
      }
      const text = (await f.text()).trim();
      if (!text) continue;
      setDraft((d) => `${d ? `${d.trimEnd()}\n\n` : ''}[${f.name}]\n${text}`.slice(0, MAX_CHARS));
    }
    inputRef.current?.focus();
  };

  // Mic button: dictate into the draft through the browser speech recognizer
  // (shown only where the API exists).
  const SpeechRec =
    typeof window !== 'undefined'
      ? (((window as unknown as Record<string, unknown>).SpeechRecognition ??
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as
          | (new () => Recog)
          | undefined)
      : undefined;
  const toggleDictation = () => {
    if (!SpeechRec) return;
    if (recogRef.current) {
      recogRef.current.stop();
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = Array.from({ length: e.results.length }, (_, i) => e.results[i]?.[0]?.transcript)
        .filter(Boolean)
        .join(' ');
      if (said) setDraft((d) => (d ? `${d.trimEnd()} ${said}` : said));
    };
    const done = () => {
      recogRef.current = null;
      setListening(false);
      inputRef.current?.focus();
    };
    rec.onend = done;
    rec.onerror = done;
    recogRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <section
      aria-label="BuLLM Assistant"
      data-tour="assistant"
      className="assistant flex min-h-0 flex-col rounded-lg border border-gray-200 bg-gray-50 px-3 pb-2 dark:border-gray-700 dark:bg-gray-900/40"
    >
      <div className="relative flex shrink-0 items-center justify-center gap-1.5 pt-2.5">
        <h3>
          <img src="/bull-head.png" alt="" className="bull" aria-hidden="true" />
          <b>BuLLM</b> <i>Assistant</i>
          <span className="ml-1 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-px align-middle text-[9px] font-bold uppercase tracking-wider text-amber-700 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-300">Coming soon</span>
        </h3>
        <button
          type="button"
          onClick={() => setBig((b) => !b)}
          aria-expanded={big}
          aria-label={big ? 'Shrink assistant' : 'Enlarge assistant'}
          title={big ? 'Shrink assistant' : 'Enlarge assistant'}
          className="absolute right-0 top-2.5 grid h-[22px] w-[22px] place-items-center rounded-md border border-gray-300 bg-white text-gray-500 transition hover:bg-gray-100 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
        >
          {big ? <MinimizeIcon className="h-3 w-3" /> : <MaximizeIcon className="h-3 w-3" />}
        </button>
      </div>

      {!LOCKED && (
      <div
        role="log"
        aria-label="Conversation"
        aria-live="polite"
        className="my-2 flex min-h-[72px] flex-1 flex-col space-y-3 overflow-y-auto rounded-lg border border-gray-200 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800"
        style={big ? undefined : { maxHeight: 220 }}
      >
        {turns.length === 0 && !busy && <SmartTags onPick={ask} disabled={busy} />}
        {turns.map((t) =>
          t.role === 'user' ? (
            <p
              key={t.id}
              className="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm text-white"
            >
              {t.text}
            </p>
          ) : t.role === 'error' ? (
            <p
              key={t.id}
              role="alert"
              className="max-w-[90%] rounded-2xl rounded-bl-sm border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {t.text}
            </p>
          ) : (
            <p
              key={t.id}
              className="max-w-[90%] rounded-2xl rounded-bl-sm bg-primary/10 px-3 py-2 text-sm text-gray-800 dark:bg-primary/20 dark:text-gray-100"
            >
              {t.text}
            </p>
          ),
        )}
        {busy && (
          <p className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
            <LoaderIcon className="h-4 w-4 animate-spin" aria-hidden="true" /> Thinking…
          </p>
        )}
        <div ref={endRef} />
      </div>
      )}

      {LOCKED ? (
        <div
          className="my-2 flex min-h-[72px] flex-1 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-amber-300 bg-amber-50/60 p-2.5 text-center dark:border-amber-700 dark:bg-amber-900/20"
          style={big ? undefined : { maxHeight: 220 }}
          aria-label="Assistant locked"
        >
          <LockIcon className="h-6 w-6 text-amber-500 dark:text-amber-400" />
          <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">Assistant locked</p>
          <p className="max-w-[260px] text-xs text-amber-600/90 dark:text-amber-400/80">
            Coming soon: ask questions about your scans, sessions and reports here.
          </p>
        </div>
      ) : (
      <form
        onSubmit={submit}
        className="mb-0.5 mt-auto flex shrink-0 items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 dark:border-gray-700 dark:bg-gray-800"
      >
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".txt,.md,.csv,.json,.log,text/plain,text/markdown,text/csv,application/json"
          className="hidden"
          aria-label="Document files"
          onChange={(e) => void onFiles(e)}
        />
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            disabled={busy}
            aria-label="Add documents or tools"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="Attach or choose a tool"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-gray-500 transition hover:bg-gray-100 disabled:opacity-50 dark:text-gray-400 dark:hover:bg-gray-700"
          >
            <PlusIcon className="h-4 w-4" />
          </button>
          {menuOpen && (
            <>
              <div
                role="presentation"
                className="fixed inset-0 z-40"
                onClick={() => {
                  setMenuOpen(false);
                  setToolsOpen(false);
                }}
              />
              <div
                role="menu"
                aria-label="Attach and tools"
                className="absolute bottom-9 left-0 z-50 w-64 rounded-xl border border-gray-200 bg-white p-1.5 shadow-xl dark:border-gray-700 dark:bg-gray-800"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] font-semibold text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-700"
                  onClick={() => {
                    setMenuOpen(false);
                    fileRef.current?.click();
                  }}
                >
                  <PaperclipIcon className="h-4 w-4" /> Add files
                </button>
                <button
                  type="button"
                  role="menuitem"
                  aria-expanded={toolsOpen}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] font-semibold text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-700"
                  onClick={() => setToolsOpen((o) => !o)}
                >
                  <SquareTerminalIcon className="h-4 w-4" /> Tools
                  <span className="ml-auto whitespace-nowrap rounded-full border border-warning px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-warning">
                    Coming soon
                  </span>
                  <ChevronRightIcon className={`h-4 w-4 transition ${toolsOpen ? 'rotate-90' : ''}`} />
                </button>
                {toolsOpen &&
                  TOOLS.map(({ label, Icon }) => (
                    <button
                      key={label}
                      type="button"
                      role="menuitem"
                      disabled
                      aria-disabled="true"
                      className="flex w-full cursor-not-allowed items-center gap-2 whitespace-nowrap rounded-md py-2 pl-7 pr-2.5 text-left text-[13px] text-gray-800 opacity-60 dark:text-gray-100"
                    >
                      <Icon className="h-4 w-4 shrink-0" /> {label}
                      <span className="ml-auto whitespace-nowrap rounded-full border border-warning px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-warning">
                        Coming soon
                      </span>
                    </button>
                  ))}
              </div>
            </>
          )}
        </div>
        <input
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={MAX_CHARS}
          placeholder="Ask BuLLM"
          aria-label="Question"
          className="h-8 min-w-0 flex-1 bg-transparent text-sm text-gray-800 outline-none placeholder:text-gray-400 dark:text-gray-100 dark:placeholder:text-gray-500"
        />
        {SpeechRec && (
          <button
            type="button"
            onClick={toggleDictation}
            disabled={busy}
            aria-label={listening ? 'Stop dictation' : 'Dictate'}
            aria-pressed={listening}
            title={listening ? 'Stop dictation' : 'Dictate'}
            className={`grid h-7 w-7 shrink-0 place-items-center rounded-full transition hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-gray-700 ${listening ? 'text-primary' : 'text-gray-500 dark:text-gray-400'}`}
          >
            <MicIcon className="h-4 w-4" />
          </button>
        )}
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          aria-label="Send"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-white transition hover:bg-primary-dark disabled:opacity-40"
        >
          <SendIcon className="h-3.5 w-3.5" />
        </button>
      </form>
      )}
    </section>
  );
}
