/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useRef } from "react";
import { Glow } from "@/components/design/Glow";

export interface Question {
  id: string;
  title: string;
  hint: string;
  options: { value: string; label: string }[];
  /** The option already chosen, if any (from an earlier answer or the shopper's own words). */
  selected: string | null;
}

const STARS = ["/brand/star-orange-violet.webp", "/brand/star-violet-blue.webp", "/brand/star-lemon-orange.webp"];
const SPOTS: [string, string, string][] = [
  ["58%", "120px", "-8deg"],
  ["-12%", "220px", "14deg"],
  ["46%", "420px", "-20deg"],
  ["4%", "40px", "8deg"],
  ["60%", "360px", "22deg"],
];

/** One question at a time, as large tappable answers. Back, and Skip on every question. */
export function StepsScreen({
  contextLabel,
  contextValue,
  questions,
  step,
  onAnswer,
  onBack,
  onSkip,
}: {
  contextLabel: string;
  contextValue: string;
  questions: Question[];
  step: number;
  onAnswer: (questionId: string, value: string) => void;
  onBack: () => void;
  onSkip: () => void;
}) {
  const q = questions[Math.min(step, questions.length - 1)];
  const spot = SPOTS[step % SPOTS.length];
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Each new question takes focus, so keyboard and screen reader users hear it.
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  return (
    <div className="relative">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[1400px] overflow-hidden">
        <img
          src={STARS[step % STARS.length]}
          alt=""
          className="absolute w-[720px] h-[720px] opacity-50 motion-safe:transition-[left,top,transform] motion-safe:duration-[900ms] ease-[cubic-bezier(.2,.8,.2,1)]"
          style={{ left: spot[0], top: spot[1], transform: `rotate(${spot[2]})` }}
        />
        <Glow color="violet" className="-left-[120px] top-[520px] w-[320px] h-[320px]" />
      </div>
      <div className="relative z-[2] max-w-[800px] mx-auto px-4 sm:px-8 pt-6 sm:pt-8 pb-16 sm:pb-20 flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="mono">{contextLabel}</span>
          <span className="glass rounded-full px-4 py-2 text-sm">{contextValue}</span>
        </div>
        <div className="flex gap-1.5" role="img" aria-label={`Question ${step + 1} of ${questions.length}`}>
          {questions.map((item, i) => (
            <span key={item.id} className="flex-1 h-1 rounded-full" style={{ background: i <= step ? "#1E1A22" : "rgba(30,26,34,.12)" }} />
          ))}
        </div>
        <div className="flex gap-4 items-start">
          <img src="/brand/star-orange-violet.webp" alt="" className="w-11 h-11 shrink-0 mt-1" />
          <div className="flex flex-col gap-2.5">
            <span className="mono">
              Question {step + 1} of {questions.length}
            </span>
            <h1 ref={headingRef} tabIndex={-1} className="m-0 text-[clamp(28px,3vw,38px)] font-light leading-[1.12] tracking-[-0.015em] focus:outline-none">
              {q.title}
            </h1>
            <p className="m-0 text-[15px] leading-[1.6] text-[var(--color-text-muted)]">{q.hint}</p>
          </div>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(220px,100%),1fr))] gap-3" role="group" aria-label={q.title}>
          {q.options.map((o) => (
            <button key={o.value} type="button" className="opt" aria-pressed={q.selected === o.value} onClick={() => onAnswer(q.id, o.value)}>
              {o.label}
            </button>
          ))}
        </div>
        <div className="flex justify-between items-center gap-4">
          <button type="button" onClick={onBack} className="btn-ghost h-12 px-5 text-sm font-normal">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5M11 6l-6 6 6 6" />
            </svg>
            Back
          </button>
          <button type="button" onClick={onSkip} className="min-h-11 px-2 text-sm text-[var(--color-text-muted)] underline underline-offset-[3px]">
            {step + 1 >= questions.length ? "Skip and show results" : "Skip this one"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function LoadingScreen() {
  return (
    <div className="relative">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[1200px] overflow-hidden">
        <img
          src="/brand/star-orange-violet.webp"
          alt=""
          className="absolute left-1/2 top-[60px] w-[820px] h-[820px] opacity-40"
          style={{ transform: "translateX(-50%) rotate(-6deg)" }}
        />
        <Glow color="violet" className="left-[14%] top-[120px] w-[240px] h-[240px]" />
        <Glow color="lemon" className="right-[14%] top-[520px] w-[260px] h-[260px]" />
      </div>
      <div className="relative z-[2] max-w-[800px] mx-auto px-4 sm:px-8 pt-6 pb-16 sm:pb-20 flex flex-col items-center gap-4 text-center" role="status">
        <img className="breathe w-[180px] h-[240px] sm:w-[210px] sm:h-[280px] object-contain" src="/brand/persona.webp" alt="" />
        <h1 className="m-0 text-[clamp(28px,3vw,38px)] font-extralight leading-[1.1]">Reading reviews about what you care about…</h1>
        <div className="flex flex-col gap-2">
          <span className="mono rise-1">Matching your answers</span>
          <span className="mono rise-2">Reading reviews that mention your priorities</span>
          <span className="mono rise-3">Ranking what worked for reviewers</span>
        </div>
      </div>
    </div>
  );
}
