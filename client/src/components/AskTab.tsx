import React, { useState } from 'react';
import { Bot, Send, ShieldCheck } from 'lucide-react';
import { ApiError, api } from '../api';

interface QaItem {
  id: number;
  question: string;
  answer: string;
  source: string;
  refused: boolean;
}

const STARTER_QUESTIONS = [
  'Who is the top scorer?',
  'Who has the most wickets?',
  'What is the current run rate?',
  'How many sixes have been hit?',
  'What happened in the last over?',
  'What is the weather forecast?',
];

export function AskTab({ matchId }: { matchId: string }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<QaItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [
        {
          id: Date.now(),
          question: trimmed,
          answer: res.answer,
          source: res.source,
          refused: res.refused,
        },
        ...prev,
      ]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach AI assistant');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  return (
    <section
      aria-label="Ask the match AI assistant"
      className="space-y-3 rounded-2xl border border-slate-800 bg-arena-900 p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
            <Bot className="h-4 w-4 text-emerald-400" />
            Ask the match
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Strictly grounded in stored ball-by-ball data. Never invents stats.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
          <ShieldCheck className="h-3 w-3" /> Verified
        </span>
      </div>

      {/* Starter chips */}
      <div className="flex flex-wrap gap-1.5">
        {STARTER_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => void submitQuestion(q)}
            className="rounded-full border border-slate-700 bg-arena-950 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-pitch-500 hover:text-white disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Question input */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about this match
        </label>
        <input
          id="ask-input"
          type="text"
          maxLength={300}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="e.g. Who is the top scorer?"
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-arena-950 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Submit question"
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-pitch-500 px-3.5 text-xs font-semibold text-white transition hover:bg-pitch-600 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{loading ? '...' : 'Ask'}</span>
        </button>
      </form>

      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}

      {/* Answers */}
      <div className="space-y-2.5 pt-1">
        {history.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-500">
            Try asking about the top scorer, wickets, extras, run rate, or a player. Out-of-scope
            questions like weather are safely refused.
          </p>
        ) : (
          history.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-800 bg-arena-950/70 p-3 text-xs"
            >
              <p className="font-semibold text-slate-200">{item.question}</p>
              <p
                className={`mt-1.5 leading-relaxed ${
                  item.refused ? 'text-amber-300' : 'text-emerald-200'
                }`}
              >
                {item.answer}
              </p>
              <div className="mt-1.5 flex items-center gap-2 text-[10px] text-slate-500">
                <span>Source: {item.source}</span>
                {item.refused && <span>• Guardrail refused ungrounded query</span>}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
