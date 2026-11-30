'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useApp } from '@/components/AppProvider';
import { Meta, Pill } from '@/components/ui';
import { PHASE_NAMES, PHASES } from '@/lib/data';
import { dur, hasPhases, hours, istToday, isRetainer, logged, monthOf, needsYou } from '@/lib/retainer';
import { amountIn, dayMonth, dueIn, fmtIn, greeting, invoiceIn, invoiceOwn, money, weekday, weekLabel } from '@/lib/format';

/** Eased count-up to a number, replayed when it changes. */
function useCountUp(to: number, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setV(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return v;
}

/* A row of thin bars with one value each. Pointing at a bar (or tabbing to
   it) names it in the line above; otherwise that line carries the summary. */
function Bars({ data, summary, first, last }: { data: { tip: string; value: number }[]; summary: string; first: string; last: string }) {
  const [on, setOn] = useState<number | null>(null);
  const max = Math.max(1, ...data.map(x => x.value));
  return (
    <div className="chart" onMouseLeave={() => setOn(null)}>
      <p className="chart-tip">{on == null ? summary : data[on].tip}</p>
      <div className="chart-bars">
        {data.map((x, i) => (
          <button key={i} type="button" className={'chart-col' + (on === i ? ' on' : '') + (x.value ? '' : ' zero')} aria-label={x.tip} onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)}>
            <i style={{ height: x.value ? Math.max(6, (x.value / max) * 100) + '%' : undefined, animationDelay: i * 14 + 'ms' }} />
          </button>
        ))}
      </div>
      <div className="chart-axis"><span>{first}</span><span>{last}</span></div>
    </div>
  );
}
const DAY_MS = 864e5;
const longDay = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);

export default function Overview() {
  const { detail, profile, cur } = useApp();
  const d = detail!;
  const p = d.project;
  const proposal = p.status === 'proposal';
  const pct = useCountUp(proposal ? 0 : p.progress);
  const curIdx = PHASES.indexOf(p.currentPhase);
  const curPhase = d.phases.find(x => x.key === p.currentPhase);
  const first = profile?.fullName.split(' ')[0];

  const pending = d.approvals.filter(a => a.status === 'pending');
  const quoted = d.requests.filter(r => r.status === 'quoted');
  const due = d.invoices.filter(i => i.status === 'due');
  const retainer = isRetainer(d), phased = hasPhases(d);
  const toCheck = d.todos.filter(needsYou);
  const ym = monthOf(istToday()), used = logged(d.time, ym), cap = p.retainerHours ? p.retainerHours * 60 : 0;
  const openTodos = d.todos.filter(t => t.status === 'open' || t.status === 'progress');
  const doneThisMonth = d.todos.filter(t => t.status === 'done' && t.doneAt && monthOf(t.doneAt) === ym).length;
  const needs = [
    ...toCheck.map(t => ({ key: t.id, href: '/todos/?id=' + t.id, title: 'Check: ' + t.title, sub: <Meta parts={[t.ref, 'ready for you']} />, right: '', urgent: t.priority === 'urgent', label: 'Review' })),
    ...pending.map(a => ({ key: a.id, href: '/approvals/?id=' + a.id, title: a.title, sub: <Meta parts={[a.kind, a.meta]} />, right: dueIn(a.dueOn), urgent: !!a.dueOn && Date.parse(a.dueOn) - Date.now() < 3 * 864e5, label: 'Approve' })),
    ...quoted.map(r => ({ key: r.id, href: '/scope/?id=' + r.id, title: 'Quote ready: ' + r.title, sub: <Meta parts={[money(r.priceInr || 0, cur), r.timeline]} />, right: r.validUntil ? 'valid to ' + dayMonth(r.validUntil) : '', urgent: false, label: 'Review' })),
    ...due.map(i => ({ key: i.id, href: '/billing/', title: i.title, sub: <Meta parts={[i.ref, fmtIn(invoiceOwn(i).amount, invoiceOwn(i).currency)]} />, right: i.dueOn ? 'due ' + dayMonth(i.dueOn) : '', urgent: !!i.dueOn && i.dueOn < new Date().toISOString().slice(0, 10), label: 'Pay' })),
  ];
  const paidIn = d.invoices.filter(i => i.status === 'paid').map(i => invoiceIn(i, cur));
  const paid = { value: paidIn.reduce((n, v) => n + v.value, 0), exact: paidIn.every(v => v.exact) };
  const done = d.deliverables.filter(x => x.status === 'done').length;
  const doneTodos = d.todos.filter(t => t.status === 'done').length;
  /* Billable time a day for the last 30 days, and to-dos finished a week for the last 8. */
  const today = istToday();
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.parse(today + 'T00:00:00Z') - (29 - i) * DAY_MS).toISOString().slice(0, 10));
  const byDay: Record<string, number> = {};
  for (const e of d.time) if (e.billable && !e.running) byDay[e.workOn] = (byDay[e.workOn] || 0) + e.minutes;
  const dayBars = days.map(k => ({ value: byDay[k] || 0, tip: longDay(k) + ': ' + (byDay[k] ? dur(byDay[k]) : 'nothing logged') }));
  const last30 = dayBars.reduce((n, x) => n + x.value, 0);
  const monday = (iso: string) => { const t = Date.parse(iso.slice(0, 10) + 'T00:00:00Z'); return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10); };
  const weeks = Array.from({ length: 8 }, (_, i) => new Date(Date.parse(monday(today) + 'T00:00:00Z') - (7 - i) * 7 * DAY_MS).toISOString().slice(0, 10));
  const byWeek: Record<string, number> = {};
  for (const t of d.todos) if (t.status === 'done' && t.doneAt) { const k = monday(t.doneAt); byWeek[k] = (byWeek[k] || 0) + 1; }
  const weekBars = weeks.map(k => ({ value: byWeek[k] || 0, tip: 'Week of ' + dayMonth(k) + ': ' + plural(byWeek[k] || 0, 'to-do') + ' done' }));
  const last8 = weekBars.reduce((n, x) => n + x.value, 0);
  /* The contract in the currency on show; converted (and marked ≈) only when it is priced in another. */
  const contractIn = p.contractAmount ? amountIn(p.contractAmount, p.contractCurrency, cur) : null;
  const contract = contractIn ? contractIn.value : 0;
  /* One plain sentence on where things stand. */
  const lede = [
    needs.length ? plural(needs.length, 'thing') + (needs.length === 1 ? ' needs' : ' need') + ' you.' : 'Nothing is waiting on you.',
    retainer ? (openTodos.length ? plural(openTodos.length, 'to-do') + (openTodos.length === 1 ? ' is' : ' are') + ' in progress' : 'No to-dos are open') + (used ? ', and ' + dur(used) + (used >= 120 ? ' are' : ' is') + ' logged this month.' : '.') : '',
    phased && !proposal ? 'You are in ' + PHASE_NAMES[p.currentPhase] + ', phase ' + (curIdx + 1) + ' of 5.' : '',
  ].filter(Boolean).join(' ');
  /* Updates don't say which side made them, so anyone on the Embed team (or the
     lead) reads as "Embed", like everywhere else a client sees the studio. */
  const studio = new Set([p.leadName, ...d.team.map(t => t.name), 'Embed'].filter(Boolean).flatMap(n => [n.trim().toLowerCase(), n.trim().toLowerCase().split(/\s+/)[0]]));
  const dateLine = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  /* Latest updates: one line per to-do saying where it stands and its real
     dates (added, done), not every step it went through, plus the updates
     that aren't about a to-do's status (a note Embed posted, an approval, a
     quote). The to-do steps in the activity log are for the studio. */
  const stepLog = /^(TD-\d+ (reopened|started|ready for your review|done|signed off|sent back|withdrawn)|To-do added):/;
  const updates = [
    ...d.todos.map(t => {
      const at = t.status === 'done' ? t.doneAt || t.updatedAt : t.status === 'open' ? t.createdAt : t.updatedAt || t.createdAt;
      const said = { open: 'added', progress: 'in progress', review: 'ready for you to check', done: 'done' }[t.status];
      const sameDay = t.doneAt && dayMonth(t.doneAt) === dayMonth(t.createdAt);
      return {
        key: 't' + t.id, at, href: '/todos/?id=' + t.id, title: t.ref + ' ' + said + ': “' + t.title + '”',
        parts: t.status === 'done' && t.doneAt ? (sameDay ? ['Started and done ' + dayMonth(t.doneAt)] : ['Started ' + dayMonth(t.createdAt), 'Done ' + dayMonth(t.doneAt)])
          : t.status === 'open' ? ['Added ' + dayMonth(t.createdAt)] : ['Started ' + dayMonth(t.createdAt)],
      };
    }),
    ...d.activity.filter(e => !stepLog.test(e.body)).map(e => ({
      key: 'a' + e.id, at: e.createdAt, href: '', title: e.body,
      parts: [e.actorName === profile?.fullName ? 'You' : studio.has(e.actorName.trim().toLowerCase()) ? 'Embed' : e.actorName, weekday(e.createdAt) + ' ' + dayMonth(e.createdAt)],
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 8);
  const recent = [
    ...d.uploads.slice(0, 4).map(u => ({ key: u.id, name: u.name, sub: 'Added by ' + (!u.fromClient ? 'Embed' : u.authorId === profile?.id ? 'you' : u.authorName || 'your team'), ext: (u.name.match(/\.([a-z0-9]{1,5})$/i)?.[1] || 'file').toUpperCase() })),
    ...d.files.slice(-3).reverse().map(f => ({ key: f.id, name: f.name, sub: f.meta || 'Shared by Embed', ext: f.ext || 'LINK' })),
  ].slice(0, 4);

  return (
    <div className="page">
      <header className="dash-hero">
        <div className="dash-hello">
          <span className="eyebrow"><Meta parts={[dateLine, p.subtitle || p.name, p.leadName && 'lead ' + p.leadName]} /></span>
          <h1>{greeting()}{first ? ', ' + first : ''}</h1>
          <p>{lede}</p>
        </div>
        <nav className="dash-actions" aria-label="Quick actions">
          {retainer ? <Link href="/todos/?new=1" className="btn">Add a to-do</Link> : <Link href="/scope/?new=1" className="btn">Add a new scope</Link>}
          <Link href="/files/" className="btn btn-quiet">Add files</Link>
          <Link href="/messages/" className="btn btn-quiet">Message the team</Link>
        </nav>
      </header>

      {!phased ? null : proposal ? (
        <div className="card stack">
          <span className="eyebrow">Before Phase 1</span>
          <h3>Brief received — we’re preparing your proposal</h3>
          <div className="stack" style={{ gap: 10 }}>
            <div className="actions"><span className="tick done">✓</span><Meta parts={['Brief sent', p.budgetLabel, p.timing]} /></div>
            <div className="actions"><span className="tick progress" />Embed books a 30-min discovery call</div>
            <div className="actions muted"><span className="tick" />Fixed-price proposal here within 3 working days</div>
          </div>
          <p className="hint">Then: Discover → Define → Design → Develop → Handoff</p>
        </div>
      ) : (
        <div className="card stack" style={{ gap: 18 }}>
          <div className="section-head">
            <span className="eyebrow"><Meta parts={['Phase ' + (curIdx + 1) + ' of 5', p.status === 'complete' && 'complete']} /></span>
            <span className="pct">{Math.round(pct)}<small>%</small></span>
          </div>
          <div className="rail" role="list">
            {PHASES.map((k, i) => {
              const fill = i < curIdx ? 100 : i === curIdx ? Math.min(100, Math.max(8, Math.round(((p.progress / 100) * 5 - curIdx) * 100))) : 0;
              return (
                <Link key={k} href={'/phases/?phase=' + k} role="listitem" aria-label={PHASE_NAMES[k] + (i < curIdx ? ', complete' : i === curIdx ? ', current' : ', upcoming')}>
                  <span className="bar"><i className={i < curIdx ? 'past' : i === curIdx ? 'now' : ''} style={{ width: fill + '%', animationDelay: 120 + i * 90 + 'ms' }} /></span>
                  <span className={i > curIdx ? 'later' : ''}>{PHASE_NAMES[k]}</span>
                </Link>
              );
            })}
          </div>
          <Link href={'/phases/?phase=' + p.currentPhase} className="row" style={{ padding: '14px 0 0', borderTop: '1px solid var(--ln2)' }}>
            <span className="grow"><strong>Now: {PHASE_NAMES[p.currentPhase]}{curPhase?.nowLabel ? ' — ' + curPhase.nowLabel : ''}</strong><small>{p.phaseSummary}</small></span>
            <span className="link">See deliverables</span>
          </Link>
        </div>
      )}

      <div className="tiles">
        <a href="#needs" className={'tile' + (needs.length ? ' tile-hot' : '')}>
          <span className="eyebrow">Waiting on you</span>
          <strong>{needs.length}</strong>
          <small>{needs.length ? <Meta parts={[toCheck.length > 0 && plural(toCheck.length, 'to-do'), pending.length > 0 && plural(pending.length, 'approval'), quoted.length > 0 && plural(quoted.length, 'quote'), due.length > 0 && plural(due.length, 'invoice')]} /> : 'You are all caught up'}</small>
          <span className="tile-go" aria-hidden="true">→</span>
        </a>
        {retainer ? (
          <Link href="/todos/" className="tile">
            <span className="eyebrow">To-dos</span>
            <strong>{d.todos.length}</strong>
            {d.todos.length > 0 ? <>
              <span className="split-bar" role="img" aria-label={toCheck.length + ' ready for you, ' + openTodos.length + ' active, ' + doneTodos + ' done'}>
                {toCheck.length > 0 && <i className="s-review" style={{ flexGrow: toCheck.length }} />}
                {openTodos.length > 0 && <i className="s-active" style={{ flexGrow: openTodos.length }} />}
                {doneTodos > 0 && <i className="s-done" style={{ flexGrow: doneTodos }} />}
              </span>
              <span className="legend"><span><i className="s-review" />{toCheck.length} ready for you</span><span><i className="s-active" />{openTodos.length} active</span><span><i className="s-done" />{doneTodos} done</span></span>
            </> : <small>Add the first one any time</small>}
            <span className="tile-go" aria-hidden="true">→</span>
          </Link>
        ) : (
          <Link href={'/phases/?phase=' + p.currentPhase} className="tile">
            <span className="eyebrow">Deliverables</span>
            <strong>{done}<small> / {d.deliverables.length}</small></strong>
            <span className="bar"><i style={{ width: (d.deliverables.length ? (done / d.deliverables.length) * 100 : 0) + '%' }} /></span>
            <small>signed off or delivered</small>
            <span className="tile-go" aria-hidden="true">→</span>
          </Link>
        )}
        {retainer && (
          <Link href="/timesheet/" className="tile">
            <span className="eyebrow">Hours in {new Date(ym + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'long' })}</span>
            <strong>{hours(used).replace(' h', '')}<small>{cap ? ' / ' + hours(cap) : ' h'}</small></strong>
            {cap > 0 && <span className="bar"><i style={{ width: Math.min(100, (used / cap) * 100) + '%', background: used > cap ? 'var(--bad)' : undefined }} /></span>}
            <small>{cap ? (used > cap ? dur(used - cap) + ' over the monthly hours' : dur(cap - used) + ' left this month') : plural(doneThisMonth, 'to-do') + ' done this month'}</small>
            <span className="tile-go" aria-hidden="true">→</span>
          </Link>
        )}
        <Link href="/billing/" className="tile">
          <span className="eyebrow">Paid to date</span>
          <strong>{(paid.exact ? '' : '≈ ') + fmtIn(paid.value, cur)}</strong>
          {contract > 0 && <span className="bar"><i style={{ width: Math.min(100, (paid.value / contract) * 100) + '%' }} /></span>}
          <small>{contractIn && contract ? 'of ' + (contractIn.exact ? '' : '≈ ') + fmtIn(contract, cur) + ' contract' : due.length ? plural(due.length, 'invoice') + ' due' : 'No invoices due'}</small>
          <span className="tile-go" aria-hidden="true">→</span>
        </Link>
      </div>

      {retainer && (
        <div className="charts">
          <section className="card stack" style={{ gap: 6 }}>
            <div className="section-head"><span className="eyebrow">Time logged, last 30 days</span><Link className="link" href="/timesheet/">Timesheet</Link></div>
            <Bars data={dayBars} summary={last30 ? dur(last30) + ' in the last 30 days' : 'Nothing logged in the last 30 days'} first={dayMonth(days[0])} last="Today" />
          </section>
          <section className="card stack" style={{ gap: 6 }}>
            <div className="section-head"><span className="eyebrow">To-dos finished, last 8 weeks</span><Link className="link" href="/todos/">All to-dos</Link></div>
            <Bars data={weekBars} summary={last8 ? plural(last8, 'to-do') + ' finished in the last 8 weeks' : 'None finished in the last 8 weeks'} first={'Week of ' + dayMonth(weeks[0])} last="This week" />
          </section>
        </div>
      )}

      <div className="cols">
        <div className="stack" style={{ gap: 28 }}>
          <section className="section" id="needs">
            <div className="section-head">
              <span className="eyebrow">Needs you</span>
              {pending.length > 0 && <Link className="link" href="/approvals/">All approvals</Link>}
            </div>
            {needs.length ? (
              <div className="card card-flush">
                {needs.map((n, i) => (
                  <Link key={n.key} href={n.href} className="row" style={{ animation: `up .45s var(--ease) ${i * 60}ms both` }}>
                    <span className="dot" />
                    <span className="grow"><strong>{n.title}</strong><small>{n.sub}</small></span>
                    {n.right && <span className="mono" style={{ fontSize: 12, color: n.urgent ? 'var(--warn)' : 'var(--mu)' }}>{n.right}</span>}
                    <Pill tone="mint">{n.label}</Pill>
                  </Link>
                ))}
              </div>
            ) : <div className="empty calm"><span className="calm-tick" aria-hidden="true">✓</span><strong>Nothing waiting on you</strong><p>To-dos to check, approvals, quotes and invoices show up here first.</p></div>}
          </section>

          <section className="section">
            <span className="eyebrow">Latest updates</span>
            <ol className="timeline card">
              {updates.map((u, i) => {
                const row = <span className="grow"><strong>{u.title}</strong><small><Meta parts={u.parts} /></small></span>;
                return (
                  <li key={u.key} style={{ animation: `up .45s var(--ease) ${200 + i * 50}ms both` }}>
                    {u.href ? <Link href={u.href} className="timeline-link">{row}</Link> : row}
                  </li>
                );
              })}
              {!updates.length && <li className="muted">No updates yet. What the team does shows up here.</li>}
            </ol>
          </section>
        </div>

        <aside className="stack" style={{ gap: 16 }}>
          <div className="card stack" style={{ gap: 12 }}>
            <span className="eyebrow">Your Embed team</span>
            {d.team.map(t => (
              <div key={t.id} className="actions">
                <span className="side-initial" style={{ width: 32, height: 32, fontSize: 13, background: 'var(--sf2)', color: 'var(--tx)' }}>{t.name[0]}</span>
                <span><strong style={{ fontWeight: 500 }}>{t.name}</strong><br /><small className="muted">{t.role}</small></span>
              </div>
            ))}
            <Link href="/messages/" className="btn btn-quiet btn-sm">Message the team</Link>
          </div>
          <div className="card stack" style={{ gap: 10 }}>
            <span className="eyebrow">Need something new?</span>
            <p className="hint">{phased ? 'Add a new scope and get a fixed-price quote here within one working day.' : 'Day-to-day work goes in To-dos. For a bigger piece of work, add a scope and get a fixed-price quote.'}</p>
            {!phased && <Link href="/todos/?new=1" className="btn btn-sm">Add a to-do</Link>}
            <Link href="/scope/?new=1" className={'btn btn-sm' + (phased ? '' : ' btn-quiet')}>Add a new scope</Link>
          </div>
          {recent.length > 0 && (
            <div className="card stack" style={{ gap: 10 }}>
              <div className="section-head"><span className="eyebrow">Latest files</span><Link className="link" href="/files/">All files</Link></div>
              {recent.map(f => (
                <Link key={f.key} href="/files/" className="actions" style={{ textDecoration: 'none' }}>
                  <span className="attach-ext">{f.ext}</span><span className="grow" style={{ minWidth: 0 }}><span className="clip">{f.name}</span><small className="muted">{f.sub}</small></span>
                </Link>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
