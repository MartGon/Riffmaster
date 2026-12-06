import type { Routine } from '../library/types'
import { PLAN_MINUTES, type PlanStep, STEP_LABEL, stepDetail } from '../plan/plan'
import { routineMinutes } from '../routines/routine'
import { Icon } from './Icon'

interface Props {
  steps: PlanStep[]
  done: Set<string>
  skipped: Set<string>
  minutes: number
  disabled: boolean
  onMinutes: (minutes: number) => void
  onStart: (step: PlanStep) => void
  /** Routines that can be followed instead of today's plan. */
  routines: Routine[]
  /** The routine shown, or null for today's plan. */
  routine: Routine | null
  onPick: (id: string | null) => void
  onDeleteRoutine: (routine: Routine) => void
}

/** Today's practice plan, or a routine followed instead, at the top of the library. */
export function PlanCard({ steps, done, skipped, minutes, disabled, onMinutes, onStart, routines, routine, onPick, onDeleteRoutine }: Props) {
  const next = steps.find((step) => !done.has(step.id) && !skipped.has(step.id))
  const finished = steps.filter((step) => done.has(step.id)).length
  return (
    <section className="plan" aria-label={routine ? `Routine: ${routine.name}` : "Today's practice"}>
      <div className="plan-head">
        {routines.length > 0 ? (
          <select
            className="plan-pick"
            aria-label="What to practise"
            value={routine?.id ?? ''}
            onChange={(event) => onPick(event.target.value || null)}
          >
            <option value="">Today&apos;s practice</option>
            <optgroup label="Routines">
              {routines.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </optgroup>
          </select>
        ) : (
          <h2>Today&apos;s practice</h2>
        )}
        <span className="plan-progress">
          {finished} of {steps.length} done
        </span>
        {routine ? (
          <span className="plan-minutes">
            <span>{routineMinutes(routine)} min</span>
          </span>
        ) : (
          <label className="plan-minutes">
            <span>Time</span>
            <select value={minutes} onChange={(event) => onMinutes(Number(event.target.value))}>
              {PLAN_MINUTES.map((value) => (
                <option key={value} value={value}>
                  {value} min
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="button primary"
          disabled={disabled || !next}
          onClick={() => next && onStart(next)}
        >
          <Icon name="play" />
          {finished > 0 ? 'Continue' : 'Start'}
        </button>
      </div>
      {routine && (routine.description || routine.author) && (
        <p className="plan-about">
          {routine.description}
          {routine.author && <span className="plan-author"> Made by {routine.author}.</span>}
        </p>
      )}
      {steps.length === 0 && <p className="plan-reason">This routine has no steps.</p>}
      {steps.length > 0 && !next && finished === steps.length && (
        <p className="plan-finished">
          {routine ? 'That is this routine done for today.' : "That is today's plan done. Tomorrow's picks up from how it went."}
        </p>
      )}
      {!next && finished < steps.length && <p className="plan-reason">The rest is skipped for today. Pick a step to do it anyway.</p>}
      <ol className="plan-steps">
        {steps.map((step) => {
          const isDone = done.has(step.id)
          const isSkipped = !isDone && skipped.has(step.id)
          return (
            <li key={step.id} className={isDone ? 'plan-step done' : isSkipped ? 'plan-step skipped' : 'plan-step'}>
              <button type="button" disabled={disabled} onClick={() => onStart(step)}>
                <span className={`plan-kind ${step.kind}`}>{STEP_LABEL[step.kind]}</span>
                <span className="plan-text">
                  <span className="plan-title">
                    {step.title}
                    {stepDetail(step) && <span className="plan-detail"> · {stepDetail(step)}</span>}
                  </span>
                  <span className="plan-reason">{isDone ? 'Done today.' : isSkipped ? 'Skipped today.' : step.reason}</span>
                </span>
                <span className="plan-time">{step.minutes} min</span>
              </button>
            </li>
          )
        })}
      </ol>
      {routine && (
        <div className="plan-foot">
          <button type="button" className="link-button" disabled={disabled} onClick={() => onDeleteRoutine(routine)}>
            Delete routine
          </button>
        </div>
      )}
    </section>
  )
}
