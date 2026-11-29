'use client';

/**
 * R7 (owner 2026-11-29): the compact /try demo in the home hero (desktop, 1024 px and wider; hidden below).
 * Rendered on the server with the starting state, then hydrated. All data and scene states come from the /try
 * simulator through `heroDemo` (lib/simulator/hero.ts); this component only keeps the visitor's toggles in memory.
 * Nothing plays on its own, nothing is stored and nothing is sent.
 */
import { useEffect, useRef, useState } from 'react';
import type { Locale } from '@/lib/i18n.ts';
import type { HeroControl, HeroDemoData } from '@/lib/simulator/hero.ts';
import type { OnMap } from '@/lib/simulator/rules.ts';
import { Bidi } from './bidi.tsx';
import { DICON, SimIcon, type SimIconName } from './simulator/icons.tsx';

/** Same pace as a routine step on /try. */
const STEP_MS = 1100;
const icon = (kind: HeroControl['kind']): SimIconName => (kind === 'light' ? 'bulb' : kind === 'ac' ? 'snow' : DICON[kind]);

export function HomeTryDemo({ locale, data }: { locale: Locale; data: HeroDemoData }) {
  const [on, setOn] = useState<OnMap>(data.start.on);
  const [night, setNight] = useState(data.start.night);
  const [scene, setScene] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  useEffect(() => () => clearInterval(timer.current), []);

  const stop = () => { clearInterval(timer.current); timer.current = undefined; setPlaying(false); };
  const show = (i: number) => { const s = data.scenes[i]!; setScene(i); setOn(s.on); setNight(s.night); };
  const play = () => {
    if (playing) { stop(); return; }
    let i = 0;
    show(i);
    setPlaying(true);
    timer.current = setInterval(() => { i += 1; show(i); if (i >= data.scenes.length - 1) stop(); }, STEP_MS);
  };
  const toggle = (key: string) => { stop(); setScene(null); setOn((o) => ({ ...o, [key]: !o[key] })); };
  const mode = (n: boolean) => { stop(); setScene(null); setNight(n); };
  const lit = data.rooms.filter((r) => on[`${r.id}:l`]).length;
  const B = (text: string) => <Bidi text={text} locale={locale} />;

  return (
    <div className="home-try" data-testid="home-try" data-night={night ? 'true' : 'false'}>
      <div className="home-try-head">
        <div className="home-try-titles">
          <span className="home-try-kicker">{B(data.kicker)}</span>
          <span className="home-try-status" aria-live="polite" data-testid="home-try-status">{B(data.status[lit] ?? '')}</span>
        </div>
        <div className="home-try-daynight" role="group" aria-label={data.copy.dayNight}>
          <button type="button" aria-pressed={!night} onClick={() => mode(false)} data-testid="home-try-day">{data.copy.day}</button>
          <button type="button" aria-pressed={night} onClick={() => mode(true)} data-testid="home-try-night">{data.copy.night}</button>
        </div>
      </div>
      <ul className="home-try-plan" aria-label={data.copy.plan}>
        {data.rooms.map((r) => (
          <li key={r.id} className="home-try-room" data-layout={r.layout} data-lit={on[`${r.id}:l`] ? 'true' : 'false'}>
            <span className="home-try-room-head">
              <span className="home-try-room-name">{B(r.name)}</span>
              <span className="home-try-room-lines">{B(r.lines)}</span>
            </span>
            <span className="home-try-ctls">
              {r.controls.map((c) => (
                <button type="button" key={c.key} className="home-try-ctl" aria-pressed={!!on[c.key]} aria-label={c.label} onClick={() => toggle(c.key)} data-key={c.key}>
                  <SimIcon name={icon(c.kind)} stroke="currentColor" size={20} />
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <div className="home-try-day">
        <button type="button" className="btn home-try-play" aria-pressed={playing} onClick={play} data-testid="home-try-play">
          <SimIcon name={playing ? 'pause' : 'play'} stroke="currentColor" fill={playing ? 'none' : 'currentColor'} size={16} />
          {data.copy.play}
        </button>
        <ul className="home-try-scenes" aria-label={data.copy.scenes}>
          {data.scenes.map((s, i) => (
            <li key={s.id}>
              <button type="button" className="v2-chip home-try-scene" aria-pressed={scene === i} onClick={() => { stop(); show(i); }} data-scene={s.id}>
                <span className="home-try-time" dir="ltr">{s.time}</span>
                <span>{B(s.title)}</span>
                {s.premium ? <span className="home-try-badge">{B(s.premium)}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
