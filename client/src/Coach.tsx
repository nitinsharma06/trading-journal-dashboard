import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, Send, ShieldAlert, Sparkles, X } from "lucide-react";
import { api } from "./api";

import {
  QUICK_PROMPTS,
  answerQuestion,
  buildCoach,
  coachContext,
  fallbackAnswer,
  type CoachItem,
} from "./coachEngine";
import { money, type Settings, type Trade } from "./lib";

export type CoachMessage = { role: "user" | "assistant"; text: string };

/** Renders Duke's text: line breaks, • bullets and **bold** only. */
function RichText({ text }: { text: string }) {
  const renderBold = (line: string): ReactNode[] =>
    line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : (
        <span key={i}>{part}</span>
      ),
    );
  return (
    <div className="flex flex-col gap-1">
      {text.split("\n").map((line, i) =>
        line.trim() === "" ? (
          <div key={i} className="h-1" />
        ) : (
          <p key={i} className="leading-6">
            {renderBold(line)}
          </p>
        ),
      )}
    </div>
  );
}

function DoDontList(props: { title: string; items: CoachItem[]; kind: "do" | "dont" }) {
  const isDo = props.kind === "do";
  return (
    <section
      aria-label={props.title}
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]"
    >
      <h3
        className={`flex items-center gap-1.5 text-sm font-bold uppercase tracking-wide ${
          isDo ? "text-[var(--win)]" : "text-[var(--loss)]"
        }`}
      >
        {isDo ? <Check size={16} /> : <X size={16} />} {props.title}
      </h3>
      {props.items.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          Not enough trades yet to judge. Keep journaling and this fills in from your numbers.
        </p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2.5">
          {props.items.map((item) => (
            <li key={item.title} className="text-sm">
              <p className="font-bold">{item.title}</p>
              <p className="mt-0.5 leading-6 text-[var(--dim)]">{item.detail}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Compact Duke today-verdict strip for the top of Overview — the same
 * verdict (same buildCoach computation) as the Duke tab, so "should I
 * trade today?" is answered before any other section.
 */
export function TodayVerdictStrip(props: { trades: Trade[]; settings: Settings }) {
  const analysis = useMemo(
    () => buildCoach(props.trades, props.settings),
    [props.trades, props.settings],
  );
  if (props.trades.length === 0) return null;
  const verdict = analysis.verdict;
  const verdictStyle =
    verdict.level === "red"
      ? "border-[var(--loss)]/60 bg-[var(--loss)]/10"
      : verdict.level === "amber"
        ? "border-[var(--highlight)]/60 bg-[var(--highlight)]/10"
        : "border-[var(--win)]/50 bg-[var(--win)]/10";
  const verdictDot =
    verdict.level === "red"
      ? "bg-[var(--loss)]"
      : verdict.level === "amber"
        ? "bg-[var(--highlight)]"
        : "bg-[var(--win)]";
  return (
    <section
      aria-label="Duke today verdict"
      className={`rounded-xl border p-4 shadow-[var(--shadow-card)] ${verdictStyle}`}
    >
      <h3 className="flex items-center gap-2 text-base font-extrabold">
        <span className={`h-3 w-3 shrink-0 rounded-full ${verdictDot}`} aria-hidden />
        <Sparkles size={17} className="shrink-0 text-[var(--highlight)]" />
        Duke today ({analysis.today.weekday}): {verdict.title}
      </h3>
      <ul className="mt-1.5 flex flex-col gap-1">
        {verdict.reasons.map((reason) => (
          <li key={reason} className="flex items-start gap-2 text-sm leading-6">
            <ShieldAlert size={15} className="mt-1 shrink-0 text-[var(--dim)]" />
            <span>{reason}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CoachView(props: {
  trades: Trade[];
  settings: Settings;
  messages: CoachMessage[];
  onMessages: (messages: CoachMessage[]) => void;
}) {
  const { trades, settings, messages, onMessages } = props;
  const analysis = useMemo(() => buildCoach(trades, settings), [trades, settings]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, thinking]);

  const ask = async (raw: string) => {
    const question = raw.trim();
    if (!question || thinking) return;
    setInput("");
    const withUser: CoachMessage[] = [...messages, { role: "user", text: question }];
    onMessages(withUser);

    // Known topics: instant answer with exact journal numbers.
    const direct = answerQuestion(question, analysis);
    if (direct !== null) {
      onMessages([...withUser, { role: "assistant", text: direct }]);
      return;
    }
    // Free text: real AI model, grounded in the computed journal summary.
    setThinking(true);
    try {
      const { answer } = await api.askCoach({
        question,
        context: coachContext(analysis),
        history: messages.slice(-6),
      });
      onMessages([
        ...withUser,
        { role: "assistant", text: answer || fallbackAnswer(analysis) },
      ]);
    } catch {
      onMessages([...withUser, { role: "assistant", text: fallbackAnswer(analysis) }]);
    } finally {
      setThinking(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(input);
  };

  const verdict = analysis.verdict;
  const verdictStyle =
    verdict.level === "red"
      ? "border-[var(--loss)]/60 bg-[var(--loss)]/10"
      : verdict.level === "amber"
        ? "border-[var(--highlight)]/60 bg-[var(--highlight)]/10"
        : "border-[var(--win)]/50 bg-[var(--win)]/10";
  const verdictDot =
    verdict.level === "red"
      ? "bg-[var(--loss)]"
      : verdict.level === "amber"
        ? "bg-[var(--highlight)]"
        : "bg-[var(--win)]";

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]">
        <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
          <Sparkles size={20} className="text-[var(--highlight)]" /> Duke
          <span className="text-sm font-semibold text-[var(--dim)]">your AI trading coach</span>
        </h2>
        <p className="mt-1.5 text-sm leading-6 text-[var(--dim)]">{analysis.brief}</p>
        <p className="num mt-2 text-xs text-[var(--dim)]">
          Reading all {analysis.total.count} trades live · net{" "}
          {money(analysis.total.net, analysis.currency, true)} · updates automatically when
          you add trades or change guardrails. Discipline coaching only — never buy/sell
          signals.
        </p>
      </section>

      <section
        aria-label="Today verdict"
        className={`rounded-xl border p-4 shadow-[var(--shadow-card)] ${verdictStyle}`}
      >
        <h3 className="flex items-center gap-2 text-base font-extrabold">
          <span className={`h-3 w-3 shrink-0 rounded-full ${verdictDot}`} aria-hidden />
          Today ({analysis.today.weekday}): {verdict.title}
        </h3>
        <ul className="mt-2 flex flex-col gap-1">
          {verdict.reasons.map((reason) => (
            <li key={reason} className="flex items-start gap-2 text-sm leading-6">
              <ShieldAlert size={15} className="mt-1 shrink-0 text-[var(--dim)]" />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <DoDontList title="Do this" items={analysis.doList} kind="do" />
        <DoDontList title="Don't do this" items={analysis.dontList} kind="dont" />
      </div>

      <section
        aria-label="Ask Duke"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]"
      >
        <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
          Ask Duke
        </h3>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => void ask(prompt)}
              disabled={thinking}
              className="min-h-9 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>

        <div
          ref={scrollRef}
          className="mt-4 flex max-h-[520px] flex-col gap-3 overflow-y-auto pr-1"
          aria-live="polite"
        >
          {messages.length === 0 && (
            <div className="max-w-[92%] self-start rounded-2xl rounded-bl-md bg-[var(--surface-2)] px-3.5 py-2.5 text-sm">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--highlight)]">Duke</p>
              <RichText
                text={`Namaste Nitin, I'm Duke — your trading coach. I know your whole journal — every trade, session, mistake note and guardrail. Tap a question above, or ask me anything about your trading: Friday, London, lot size, checklist, feel, setups…`}
              />
            </div>
          )}
          {messages.map((message, i) =>
            message.role === "user" ? (
              <div
                key={i}
                className="max-w-[88%] self-end rounded-2xl rounded-br-md bg-[var(--accent)] px-3.5 py-2.5 text-sm font-medium text-[var(--on-accent)]"
              >
                {message.text}
              </div>
            ) : (
              <div
                key={i}
                className="max-w-[92%] self-start rounded-2xl rounded-bl-md bg-[var(--surface-2)] px-3.5 py-2.5 text-sm"
              >
                <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--highlight)]">Duke</p>
                <RichText text={message.text} />
              </div>
            ),
          )}
          {thinking && (
            <div className="self-start rounded-2xl rounded-bl-md bg-[var(--surface-2)] px-3.5 py-2.5 text-sm text-[var(--dim)]">
              Duke is reading your journal…
            </div>
          )}
        </div>

        <form onSubmit={onSubmit} className="mt-4 flex items-end gap-2">
          <label className="sr-only" htmlFor="coach-question">
            Ask Duke
          </label>
          <input
            id="coach-question"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Duke about your trading… e.g. Why do I lose on Fridays?"
            name="question"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm text-[var(--text)]"
          />
          <button
            type="submit"
            disabled={thinking || input.trim() === ""}
            aria-label="Send question to Duke"
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50"
          >
            <Send size={16} /> Ask
          </button>
        </form>
      </section>
    </div>
  );
}
