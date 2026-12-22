import React, { useState } from 'react';
import { Mic, MicOff, Send, Sparkles } from 'lucide-react';
import { api } from '../api.ts';

const SUGGESTIONS = [
  'What is the current score and run rate?',
  'How many fours and sixes?',
  'Who is the top scorer?',
  'What is the weather tomorrow?',
];

interface AskHistoryItem {
  id: number;
  q: string;
  answer: string;
  source: string;
}

export default function AskMatchPanel({ matchId }: { matchId: string }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<AskHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);

  const SpeechRecognition =
    typeof window !== 'undefined'
      ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      : null;

  const ask = async (rawQ?: string) => {
    const q = String(rawQ ?? question).trim();
    if (!q) return;
    setQuestion('');
    setLoading(true);
    try {
      const data = await api.askMatch(matchId, q);
      setHistory((prev) => [
        { id: Date.now(), q, answer: data.answer, source: data.source || 'grounded' },
        ...prev,
      ]);
    } catch (err: any) {
      setHistory((prev) => [
        { id: Date.now(), q, answer: `Error: ${err?.message || 'Unknown error'}`, source: 'error' },
        ...prev,
      ]);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    if (!SpeechRecognition) return;
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setQuestion(transcript);
        ask(transcript);
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    try {
      recognition.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 flex flex-col h-[460px]">
      <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between rounded-t-xl">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-brand-600" aria-hidden="true" />
          Ask the Match
        </h3>
        <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
          Grounded only
        </span>
      </div>

      <div className="p-3 border-b border-slate-100 flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => ask(s)}
            className="text-[11px] px-2 py-1 rounded-full bg-slate-100 hover:bg-brand-50 hover:text-brand-700 text-slate-700 font-medium transition"
          >
            {s}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3" aria-live="polite">
        {history.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-6 px-4">
            Ask anything about the stored match data — score, run rate, wickets, boundaries, target, or top performers. Unsupported questions are explicitly refused.
          </p>
        ) : (
          history.map((item) => (
            <div key={item.id} className="space-y-1.5 text-xs">
              <div className="bg-slate-100 text-slate-900 rounded-lg px-3 py-2 font-semibold">{item.q}</div>
              <div className="bg-brand-50 border border-brand-100 text-slate-800 rounded-lg px-3 py-2 leading-relaxed">
                <p>{item.answer}</p>
                <span className="inline-block mt-1 text-[10px] uppercase font-bold text-brand-700/80">
                  Source: {item.source}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        className="p-3 border-t border-slate-100 flex gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about score, wickets, RR..."
          aria-label="Ask the match a question"
          className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
        {SpeechRecognition && (
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={listening ? 'Listening...' : 'Ask by voice'}
            title="Voice input (Web Speech API)"
            className={`px-2.5 py-2 rounded-lg border text-xs transition ${
              listening
                ? 'bg-rose-600 text-white border-rose-700 animate-pulse'
                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>
        )}
        <button
          type="submit"
          disabled={loading}
          aria-label="Submit question"
          className="px-3 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1"
        >
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
